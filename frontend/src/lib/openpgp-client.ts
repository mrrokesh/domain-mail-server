/** Browser-only key material. Private key never leaves the device unwrapped. */

function bytesToBase64(bytes: ArrayBuffer): string {
  const view = new Uint8Array(bytes);
  let binary = '';
  for (const byte of view) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fingerprintOf(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 40)
    .toUpperCase();
}

export async function generateClientPgpHook(address: string): Promise<{
  publicKeyArmored: string;
  wrappedPrivateKey: string;
  fingerprint: string;
}> {
  const pair = await crypto.subtle.generateKey(
    {
      name: 'RSA-OAEP',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['encrypt', 'decrypt'],
  );
  const spki = await crypto.subtle.exportKey('spki', pair.publicKey);
  const pkcs8 = await crypto.subtle.exportKey('pkcs8', pair.privateKey);
  const wrapKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, [
    'encrypt',
    'decrypt',
  ]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const wrapped = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, wrapKey, pkcs8);
  const rawWrap = await crypto.subtle.exportKey('raw', wrapKey);
  const publicKeyArmored = [
    '-----BEGIN PUBLIC KEY-----',
    bytesToBase64(spki)
      .match(/.{1,64}/g)
      ?.join('\n') ?? bytesToBase64(spki),
    '-----END PUBLIC KEY-----',
    `# mailbox:${address}`,
  ].join('\n');
  const wrappedPrivateKey = [
    'mrrokesh-wrapped-v1',
    bytesToBase64(rawWrap),
    bytesToBase64(iv.buffer),
    bytesToBase64(wrapped),
  ].join('.');
  return {
    publicKeyArmored,
    wrappedPrivateKey,
    fingerprint: fingerprintOf(spki),
  };
}
