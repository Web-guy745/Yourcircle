// YOURCIRCLE encrypted-sync API on Cloudflare Workers + D1.
// Circle content arrives already encrypted on the member's device.
// This worker stores ciphertext, anonymous account IDs, membership,
// invite hashes and timestamps. It cannot read names, amounts or messages.

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'content-type, authorization',
};
const json = (value, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json', ...CORS } });
const fail = (message, status = 400) => json({ error: message }, status);

function randomToken(bytes = 32) {
  const raw = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...raw)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const isCipher = (v) => typeof v === 'string' && v.length >= 8 && v.length <= 200000;

async function requireAccount(request, env) {
  const header = request.headers.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) return null;
  const row = await env.DB.prepare(
    "SELECT account_id FROM sessions WHERE token_hash = ? AND expires_at > datetime('now')",
  ).bind(await sha256Hex(token)).first();
  return row?.account_id || null;
}
async function isMember(env, circleId, accountId) {
  const row = await env.DB.prepare(
    'SELECT 1 AS ok FROM circle_members WHERE circle_id = ? AND account_id = ?',
  ).bind(circleId, accountId).first();
  return Boolean(row);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (!path.startsWith('/api/')) {
      return env.ASSETS ? env.ASSETS.fetch(request) : fail('not found', 404);
    }
    let body = {};
    if (request.method === 'POST') {
      try { body = await request.json(); } catch { return fail('invalid JSON'); }
    }

    if (path === '/api/health') return json({ ok: true, service: 'yourcircle-sync' });

    if (path === '/api/session' && request.method === 'POST') {
      const accountId = crypto.randomUUID();
      const token = randomToken();
      const expires = new Date(Date.now() + 90 * 86400000).toISOString();
      await env.DB.batch([
        env.DB.prepare('INSERT INTO accounts (id) VALUES (?)').bind(accountId),
        env.DB.prepare('INSERT INTO sessions (token_hash, account_id, expires_at) VALUES (?, ?, ?)')
          .bind(await sha256Hex(token), accountId, expires),
      ]);
      return json({ accountId, token, expiresAt: expires });
    }


    // Payment pots: ciphertext only. Title, target and every contribution
    // amount are encrypted on-device with a key that travels in the link.
    if (path === '/api/payments' && request.method === 'POST') {
      if (!isCipher(body.ciphertext) || !isCipher(body.nonce)) return fail('encrypted payment required');
      const id = crypto.randomUUID();
      const code = typeof body.code === 'string' && /^[A-Za-z0-9]{6,10}$/.test(body.code) ? body.code : null;
      if (code) {
        const taken = await env.DB.prepare('SELECT code FROM payment_links WHERE code = ?').bind(code).first();
        if (taken) return fail('code taken', 409);
      }
      await env.DB.prepare('INSERT INTO payments (id, ciphertext, nonce, owner_hash) VALUES (?, ?, ?, ?)')
        .bind(id, body.ciphertext, body.nonce, typeof body.ownerHash === 'string' ? body.ownerHash : null).run();
      if (code) await env.DB.prepare('INSERT INTO payment_links (code, payment_id) VALUES (?, ?)').bind(code, id).run();
      return json({ id, code });
    }
    const linkMatch = path.match(/^\/api\/links\/([A-Za-z0-9]{6,10})$/);
    if (linkMatch && request.method === 'GET') {
      const row = await env.DB.prepare('SELECT payment_id FROM payment_links WHERE code = ?').bind(linkMatch[1]).first();
      if (!row) return fail('link not found', 404);
      return json({ id: row.payment_id });
    }
    const payMatch = path.match(/^\/api\/payments\/([0-9a-f-]{36})(\/contributions)?$/);
    if (payMatch && request.method === 'GET' && !payMatch[2]) {
      const row = await env.DB.prepare('SELECT ciphertext, nonce, created_at, closed_at FROM payments WHERE id = ?').bind(payMatch[1]).first();
      if (!row) return fail('payment not found', 404);
      const contribs = await env.DB.prepare('SELECT ciphertext, nonce, created_at FROM payment_contributions WHERE payment_id = ? ORDER BY created_at').bind(payMatch[1]).all();
      return json({ payment: row, closed: Boolean(row.closed_at), contributions: contribs.results || [] });
    }
    if (payMatch && request.method === 'POST' && payMatch[2]) {
      if (!isCipher(body.ciphertext) || !isCipher(body.nonce)) return fail('encrypted contribution required');
      const row = await env.DB.prepare('SELECT id, closed_at FROM payments WHERE id = ?').bind(payMatch[1]).first();
      if (!row) return fail('payment not found', 404);
      if (row.closed_at) return fail('payment closed', 410);
      await env.DB.prepare('INSERT INTO payment_contributions (id, payment_id, ciphertext, nonce) VALUES (?, ?, ?, ?)')
        .bind(crypto.randomUUID(), payMatch[1], body.ciphertext, body.nonce).run();
      return json({ ok: true });
    }

    const closeMatch = path.match(/^\/api\/payments\/([0-9a-f-]{36})\/(close|reopen)$/);
    if (closeMatch && request.method === 'POST') {
      const row = await env.DB.prepare('SELECT owner_hash FROM payments WHERE id = ?').bind(closeMatch[1]).first();
      if (!row) return fail('payment not found', 404);
      if (row.owner_hash && body.ownerHash !== row.owner_hash) return fail('only the creator can close this payment', 403);
      if (closeMatch[2] === 'close') await env.DB.prepare("UPDATE payments SET closed_at = datetime('now') WHERE id = ?").bind(closeMatch[1]).run();
      else await env.DB.prepare('UPDATE payments SET closed_at = NULL WHERE id = ?').bind(closeMatch[1]).run();
      return json({ ok: true, closed: closeMatch[2] === 'close' });
    }
    const accountId = await requireAccount(request, env);
    if (!accountId) return fail('unauthorized', 401);

    if (path === '/api/circles' && request.method === 'POST') {
      if (!isCipher(body.profileCiphertext) || !isCipher(body.profileNonce)) return fail('encrypted circle profile required');
      if (!isCipher(body.memberCiphertext) || !isCipher(body.memberNonce)) return fail('encrypted member profile required');
      const circleId = crypto.randomUUID();
      await env.DB.batch([
        env.DB.prepare('INSERT INTO circles (id, owner_id, profile_ciphertext, profile_nonce) VALUES (?, ?, ?, ?)')
          .bind(circleId, accountId, body.profileCiphertext, body.profileNonce),
        env.DB.prepare('INSERT INTO circle_members (circle_id, account_id, profile_ciphertext, profile_nonce) VALUES (?, ?, ?, ?)')
          .bind(circleId, accountId, body.memberCiphertext, body.memberNonce),
      ]);
      return json({ circleId });
    }

    const circleMatch = path.match(/^\/api\/circles\/([0-9a-f-]{36})\/(events|invites|members)$/);
    if (circleMatch) {
      const [, circleId, resource] = circleMatch;
      if (!(await isMember(env, circleId, accountId))) return fail('not a circle member', 403);
      if (resource === 'events' && request.method === 'GET') {
        const since = url.searchParams.get('since') || '1970-01-01';
        const { results } = await env.DB.prepare(
          'SELECT id, author_id, ciphertext, nonce, created_at FROM encrypted_events WHERE circle_id = ? AND created_at > ? ORDER BY created_at ASC LIMIT 500',
        ).bind(circleId, since).all();
        return json({ events: results });
      }
      if (resource === 'events' && request.method === 'POST') {
        if (!isCipher(body.ciphertext) || !isCipher(body.nonce)) return fail('encrypted event required');
        const id = typeof body.id === 'string' && body.id.length <= 80 ? body.id : crypto.randomUUID();
        await env.DB.prepare(
          'INSERT OR IGNORE INTO encrypted_events (id, circle_id, author_id, ciphertext, nonce) VALUES (?, ?, ?, ?, ?)',
        ).bind(id, circleId, accountId, body.ciphertext, body.nonce).run();
        return json({ id });
      }
      if (resource === 'members' && request.method === 'GET') {
        const { results } = await env.DB.prepare(
          'SELECT account_id, profile_ciphertext, profile_nonce, joined_at FROM circle_members WHERE circle_id = ?',
        ).bind(circleId).all();
        const circle = await env.DB.prepare(
          'SELECT profile_ciphertext, profile_nonce FROM circles WHERE id = ?',
        ).bind(circleId).first();
        return json({ circle, members: results });
      }
      if (resource === 'invites' && request.method === 'POST') {
        const token = randomToken();
        const maxUses = Math.min(20, Math.max(1, Number(body.maxUses) || 5));
        const days = Math.min(30, Math.max(1, Number(body.daysValid) || 7));
        const expires = new Date(Date.now() + days * 86400000).toISOString();
        await env.DB.prepare(
          'INSERT INTO invites (token_hash, circle_id, created_by, max_uses, expires_at) VALUES (?, ?, ?, ?, ?)',
        ).bind(await sha256Hex(token), circleId, accountId, maxUses, expires).run();
        return json({ token, expiresAt: expires, maxUses });
      }
    }

    if (path === '/api/invites/redeem' && request.method === 'POST') {
      if (!body.token || !isCipher(body.memberCiphertext) || !isCipher(body.memberNonce)) {
        return fail('invite token and encrypted member profile required');
      }
      const tokenHash = await sha256Hex(String(body.token));
      const invite = await env.DB.prepare(
        "SELECT circle_id, max_uses, uses FROM invites WHERE token_hash = ? AND revoked = 0 AND expires_at > datetime('now')",
      ).bind(tokenHash).first();
      if (!invite) return fail('invite invalid or expired', 404);
      const already = await isMember(env, invite.circle_id, accountId);
      if (!already && invite.uses >= invite.max_uses) return fail('invite fully used', 410);
      if (!already) {
        await env.DB.batch([
          env.DB.prepare('INSERT INTO circle_members (circle_id, account_id, profile_ciphertext, profile_nonce) VALUES (?, ?, ?, ?)')
            .bind(invite.circle_id, accountId, body.memberCiphertext, body.memberNonce),
          env.DB.prepare('UPDATE invites SET uses = uses + 1 WHERE token_hash = ?').bind(tokenHash),
        ]);
      }
      return json({ circleId: invite.circle_id });
    }

    return fail('not found', 404);
  },
};
