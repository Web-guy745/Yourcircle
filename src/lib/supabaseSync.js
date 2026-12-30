// Optional Supabase encrypted sync. Until a project URL + publishable key
// are supplied in Settings, the app runs fully in local mode. When
// configured, circle content is AES-GCM encrypted on this device before
// upload; the server stores ciphertext plus membership/timing metadata.
// Schema: ../../supabase/schema.sql

import { encryptJson, decryptJson, sha256Hex, randomToken } from './crypto.js';

let clientPromise = null;
let clientKey = '';

export function loadSupabase(url, publishableKey) {
  const key = `${url}|${publishableKey}`;
  if (!clientPromise || clientKey !== key) {
    clientKey = key;
    clientPromise = import('@supabase/supabase-js').then(({ createClient }) =>
      createClient(url, publishableKey),
    );
  }
  return clientPromise;
}

export async function ensureAnonymousSession(supabase) {
  const { data } = await supabase.auth.getSession();
  if (data.session) return data.session;
  const { data: signedIn, error } = await supabase.auth.signInAnonymously();
  if (error) throw new Error(`Anonymous sign-in failed: ${error.message}`);
  return signedIn.session;
}

// Creates the remote circle (first sync) and pushes any events the server
// does not have yet, then pulls and decrypts remote events.
// Returns { remoteCircleId, mergedEvents, pushed, pulled }.
export async function syncCircle({ url, publishableKey, circle, circleKey, identityName, payAddress }) {
  const supabase = await loadSupabase(url, publishableKey);
  const session = await ensureAnonymousSession(supabase);
  const userId = session.user.id;

  let remoteCircleId = circle.remoteId || null;
  if (!remoteCircleId) {
    const settings = await encryptJson(circleKey, {
      name: circle.name,
      emoji: circle.emoji,
      template: circle.template,
    });
    const { data, error } = await supabase
      .from('circles')
      .insert({
        created_by: userId,
        settings_ciphertext: settings.ciphertext,
        settings_nonce: settings.nonce,
      })
      .select('id')
      .single();
    if (error) throw new Error(`Could not create remote circle: ${error.message}`);
    remoteCircleId = data.id;

    const profile = await encryptJson(circleKey, { name: identityName, payAddress });
    const { error: memberError } = await supabase.from('circle_members').insert({
      circle_id: remoteCircleId,
      user_id: userId,
      role: 'owner',
      profile_ciphertext: profile.ciphertext,
      profile_nonce: profile.nonce,
    });
    if (memberError) throw new Error(`Could not add owner membership: ${memberError.message}`);
  }

  const { data: remoteRows, error: pullError } = await supabase
    .from('encrypted_events')
    .select('client_event_id, ciphertext, nonce, commitment, created_at')
    .eq('circle_id', remoteCircleId)
    .order('created_at', { ascending: true });
  if (pullError) throw new Error(`Could not pull circle events: ${pullError.message}`);

  const remoteIds = new Set((remoteRows || []).map((row) => row.client_event_id));
  let pushed = 0;
  for (const event of circle.events) {
    if (remoteIds.has(event.id)) continue;
    const sealed = await encryptJson(circleKey, event);
    const { error } = await supabase.from('encrypted_events').insert({
      circle_id: remoteCircleId,
      author_id: userId,
      client_event_id: event.id,
      ciphertext: sealed.ciphertext,
      nonce: sealed.nonce,
      commitment: event.commitment || null,
    });
    if (error) throw new Error(`Could not push an event: ${error.message}`);
    pushed += 1;
  }

  const localIds = new Set(circle.events.map((event) => event.id));
  const mergedEvents = [...circle.events];
  let pulled = 0;
  for (const row of remoteRows || []) {
    if (localIds.has(row.client_event_id)) continue;
    try {
      const event = await decryptJson(circleKey, row.ciphertext, row.nonce);
      mergedEvents.push(event);
      pulled += 1;
    } catch {
      // A row we cannot decrypt (wrong key version) is skipped, never shown raw.
    }
  }
  mergedEvents.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  return { remoteCircleId, mergedEvents, pushed, pulled };
}

// Creates an invite row (hash only on the server) and returns the raw
// token for the invite-link fragment.
export async function createRemoteInvite({ url, publishableKey, remoteCircleId, maxUses = 5, daysValid = 7 }) {
  const supabase = await loadSupabase(url, publishableKey);
  const session = await ensureAnonymousSession(supabase);
  const rawToken = randomToken(32);
  const tokenHash = await sha256Hex(rawToken);
  const { error } = await supabase.from('invites').insert({
    circle_id: remoteCircleId,
    token_hash: tokenHash,
    expires_at: new Date(Date.now() + daysValid * 86400000).toISOString(),
    max_uses: maxUses,
    created_by: session.user.id,
  });
  if (error) throw new Error(`Could not create invite: ${error.message}`);
  return rawToken;
}

export async function redeemRemoteInvite({ url, publishableKey, rawToken, circleKey, identityName, payAddress }) {
  const supabase = await loadSupabase(url, publishableKey);
  await ensureAnonymousSession(supabase);
  const profile = await encryptJson(circleKey, { name: identityName, payAddress });
  const { data, error } = await supabase.rpc('redeem_invite', {
    raw_token: rawToken,
    member_profile_ciphertext: profile.ciphertext,
    member_profile_nonce: profile.nonce,
  });
  if (error) throw new Error(`Invite could not be redeemed: ${error.message}`);
  return data; // remote circle id
}
