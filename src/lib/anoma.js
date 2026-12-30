// Real AnomaPay identity layer via @anomaorg/anoma-app-sdk.
// Keyring creation and Pay Address encode/validate/decode run locally in
// the browser. Shielded settlement needs Heliax backend credentials and
// is simulated (labelled) in this hackathon build. Private keyring
// material is never uploaded or persisted in plaintext storage.

let sdkPromise = null;

export function loadAnomaSdk() {
  if (!sdkPromise) sdkPromise = import('@anomaorg/anoma-app-sdk');
  return sdkPromise;
}

export async function createIdentity() {
  const sdk = await loadAnomaSdk();
  const keyring = sdk.createUserKeyring();
  const payAddress = sdk.getPayAddressFromKeyring(keyring);
  return { payAddress, method: 'device keyring', keyring };
}

export async function validatePayAddress(payAddress) {
  const sdk = await loadAnomaSdk();
  const valid = sdk.isValidPayAddress(payAddress.trim());
  return { valid, length: payAddress.trim().length };
}

// Passkey-first where the browser supports WebAuthn PRF. Falls back to a
// device keyring with a clear message; never blocks onboarding.
export async function createPasskeyIdentity(displayName) {
  if (!window.PublicKeyCredential || !navigator.credentials?.create) {
    throw new Error('Passkeys are not available in this browser. Use a device keyring instead.');
  }
  const sdk = await loadAnomaSdk();
  const salt = 'your-circle-anomapay-v1';
  const credential = await navigator.credentials.create({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rp: { name: 'Your Circle' },
      user: {
        id: crypto.getRandomValues(new Uint8Array(16)),
        name: displayName || 'Your Circle member',
        displayName: displayName || 'Your Circle member',
      },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      authenticatorSelection: { residentKey: 'preferred', userVerification: 'preferred' },
      extensions: { prf: { eval: { first: new TextEncoder().encode(salt) } } },
    },
  });
  const keyring = sdk.createUserKeyringFromPasskey(credential, salt);
  const payAddress = sdk.getPayAddressFromKeyring(keyring);
  return { payAddress, method: 'passkey', keyring };
}
