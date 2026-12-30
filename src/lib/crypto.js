// Client-side crypto helpers: AES-GCM circle encryption and SHA-256
// commitment receipts. Keys never leave the device except inside
// invite-link fragments, which browsers do not send to servers.

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function base64UrlEncode(bytes) {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function base64UrlDecode(text) {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

export function randomToken(bytes = 32) {
  return base64UrlEncode(crypto.getRandomValues(new Uint8Array(bytes)));
}

export function randomId() {
  return crypto.randomUUID ? crypto.randomUUID() : randomToken(16);
}

export async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
}

// A commitment receipt proves revealed fields match what was committed.
// It is not a zero-knowledge proof and does not prove settlement happened.
export async function makeCommitment(fields) {
  const salt = randomToken(16);
  const commitment = await sha256Hex(`${salt}|${canonicalJson(fields)}`);
  return { salt, commitment };
}

export async function verifyCommitment(fields, salt, commitment) {
  return (await sha256Hex(`${salt}|${canonicalJson(fields)}`)) === commitment;
}

export async function generateCircleKey() {
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const raw = await crypto.subtle.exportKey('raw', key);
  return base64UrlEncode(new Uint8Array(raw));
}

async function importCircleKey(keyBase64Url) {
  return crypto.subtle.importKey('raw', base64UrlDecode(keyBase64Url), { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ]);
}

export async function encryptJson(keyBase64Url, value) {
  const key = await importCircleKey(keyBase64Url);
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: nonce },
    key,
    encoder.encode(JSON.stringify(value)),
  );
  return {
    ciphertext: base64UrlEncode(new Uint8Array(ciphertext)),
    nonce: base64UrlEncode(nonce),
  };
}

export async function decryptJson(keyBase64Url, ciphertext, nonce) {
  const key = await importCircleKey(keyBase64Url);
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: base64UrlDecode(nonce) },
    key,
    base64UrlDecode(ciphertext),
  );
  return JSON.parse(decoder.decode(plaintext));
}
