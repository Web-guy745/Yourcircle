// Encrypted sync client for the Cloudflare Worker + D1 backend.
// Everything circle-shaped is AES-GCM encrypted on this device with the
// per-circle key before upload. The backend stores ciphertext only.
import { encryptJson, decryptJson } from './crypto.js';

const SESSION_KEY = 'your-circle-cloudflare-session';

async function api(base, path, { method = 'GET', token = '', body } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `sync failed (${response.status})`);
  return data;
}

export async function ensureSession(base) {
  try {
    const saved = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
    if (saved?.token && saved.base === base) return saved;
  } catch { /* create a fresh anonymous session */ }
  const session = await api(base, '/api/session', { method: 'POST', body: {} });
  const saved = { base, accountId: session.accountId, token: session.token };
  localStorage.setItem(SESSION_KEY, JSON.stringify(saved));
  return saved;
}

// Push the whole circle as one encrypted snapshot event, then pull the
// newest snapshot. Simple, conflict-light, and the server sees ciphertext.
export async function syncCircleCloudflare({ base, circle, circleKey, identityName, payAddress }) {
  const session = await ensureSession(base);
  let remoteId = circle.remoteId || null;
  if (!remoteId) {
    const profile = await encryptJson(circleKey, { name: circle.name, emoji: circle.emoji, template: circle.template });
    const member = await encryptJson(circleKey, { name: identityName || 'You', payAddress: payAddress || '' });
    const created = await api(base, '/api/circles', {
      method: 'POST', token: session.token,
      body: {
        profileCiphertext: profile.ciphertext, profileNonce: profile.nonce,
        memberCiphertext: member.ciphertext, memberNonce: member.nonce,
      },
    });
    remoteId = created.circleId;
  }
  const snapshot = await encryptJson(circleKey, {
    name: circle.name, emoji: circle.emoji, template: circle.template,
    members: circle.members, events: circle.events, syncedAt: new Date().toISOString(),
  });
  await api(base, `/api/circles/${remoteId}/events`, {
    method: 'POST', token: session.token,
    body: { ciphertext: snapshot.ciphertext, nonce: snapshot.nonce },
  });
  const { events } = await api(base, `/api/circles/${remoteId}/events`, { token: session.token });
  let newest = null;
  for (const event of events) {
    try {
      const plain = await decryptJson(circleKey, event.ciphertext, event.nonce);
      if (!newest || plain.syncedAt > newest.syncedAt) newest = plain;
    } catch { /* skip events encrypted with another key */ }
  }
  return { remoteId, circle: newest };
}

export async function createCloudflareInvite({ base, remoteCircleId, maxUses = 5, daysValid = 7 }) {
  const session = await ensureSession(base);
  return api(base, `/api/circles/${remoteCircleId}/invites`, {
    method: 'POST', token: session.token, body: { maxUses, daysValid },
  });
}

export async function redeemCloudflareInvite({ base, token, circleKey, identityName, payAddress }) {
  const session = await ensureSession(base);
  const member = await encryptJson(circleKey, { name: identityName || 'You', payAddress: payAddress || '' });
  return api(base, '/api/invites/redeem', {
    method: 'POST', token: session.token,
    body: { token, memberCiphertext: member.ciphertext, memberNonce: member.nonce },
  });
}
