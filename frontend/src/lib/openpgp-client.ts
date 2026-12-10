/**
 * Browser-only key pair for the Privacy add-on key hook.
 *
 * This is an RSA-OAEP key pair (SPKI public key, PKCS#8 private key), not an
 * OpenPGP key. The private key is encrypted with AES-GCM under a key derived
 * from the user's passphrase (PBKDF2-SHA-256). The passphrase and the derived
 * key never leave the browser, so the stored blob cannot be opened by the
 * server or by anyone who copies it without the passphrase.
 */

const PBKDF2_ITERATIONS = 600_000;
export const MIN_PASSPHRASE_LENGTH = 12;

function bytesToBase64(bytes: ArrayBuffer | Uint8Array): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = '';
  for (const byte of view) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64ToBytes(text: string): Uint8Array {
  return Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
}

async function fingerprintOf(spki: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', spki);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 40)
    .toUpperCase();
}

async function passphraseKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function generateClientPgpHook(
  address: string,
  passphrase: string,
): Promise<{
  publicKeyArmored: string;
  wrappedPrivateKey: string;
  fingerprint: string;
}> {
  if (passphrase.length < MIN_PASSPHRASE_LENGTH) {
    throw new Error(`Use a passphrase of at least ${MIN_PASSPHRASE_LENGTH} characters.`);
  }
  const pair = await crypto.subtle.generateKey(
    {
      name: 'RSA-OAEP',
      modulusLength: 3072,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['encrypt', 'decrypt'],
  );
  const spki = await crypto.subtle.exportKey('spki', pair.publicKey);
  const pkcs8 = await crypto.subtle.exportKey('pkcs8', pair.privateKey);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const wrapKey = await passphraseKey(passphrase, salt);
  const wrapped = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, wrapKey, pkcs8);
  const publicKeyArmored = [
    '-----BEGIN PUBLIC KEY-----',
    bytesToBase64(spki)
      .match(/.{1,64}/g)
      ?.join('\n') ?? bytesToBase64(spki),
    '-----END PUBLIC KEY-----',
    `# mailbox:${address}`,
  ].join('\n');
  const wrappedPrivateKey = [
    'mrrokesh-wrapped-v2',
    `pbkdf2-sha256-${PBKDF2_ITERATIONS}`,
    bytesToBase64(salt),
    bytesToBase64(iv),
    bytesToBase64(wrapped),
  ].join('.');
  return {
    publicKeyArmored,
    wrappedPrivateKey,
    fingerprint: await fingerprintOf(spki),
  };
}

/** Opens a v2 blob with the passphrase. Throws when the passphrase is wrong. */
export async function unwrapClientPrivateKey(
  wrappedPrivateKey: string,
  passphrase: string,
): Promise<CryptoKey> {
  const [version, kdf, salt, iv, data] = wrappedPrivateKey.split('.');
  if (version !== 'mrrokesh-wrapped-v2' || !kdf || !salt || !iv || !data) {
    throw new Error('Unsupported key format.');
  }
  const iterations = Number(kdf.replace('pbkdf2-sha256-', ''));
  if (iterations !== PBKDF2_ITERATIONS) throw new Error('Unsupported key format.');
  const key = await passphraseKey(passphrase, base64ToBytes(salt));
  const pkcs8 = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: base64ToBytes(iv) },
    key,
    base64ToBytes(data),
  );
  return crypto.subtle.importKey('pkcs8', pkcs8, { name: 'RSA-OAEP', hash: 'SHA-256' }, false, [
    'decrypt',
  ]);
}
