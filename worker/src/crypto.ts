import type { SpotifyTokenBundle } from '../../shared/spotifyCore.ts';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

async function importAesKey(secret: string): Promise<CryptoKey> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(secret));
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ]);
}

export interface SignedStatePayload {
  exp: number;
  nonce: string;
  frontendOrigin: string;
}

export async function signOAuthState(
  secret: string,
  frontendOrigin: string,
): Promise<string> {
  const nonceBytes = crypto.getRandomValues(new Uint8Array(16));
  const payload: SignedStatePayload = {
    exp: Date.now() + 10 * 60 * 1000,
    nonce: toBase64Url(nonceBytes),
    frontendOrigin,
  };
  const encodedPayload = toBase64Url(encoder.encode(JSON.stringify(payload)));
  const key = await importHmacKey(secret);
  const signature = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, encoder.encode(encodedPayload)),
  );
  return `${encodedPayload}.${toBase64Url(signature)}`;
}

export async function verifyOAuthState(
  secret: string,
  token: string,
): Promise<SignedStatePayload | null> {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, encodedSig] = parts;

  try {
    const key = await importHmacKey(secret);
    const sigBytes = fromBase64Url(encodedSig);
    const valid = await crypto.subtle.verify(
      'HMAC',
      key,
      toArrayBuffer(sigBytes),
      encoder.encode(encodedPayload),
    );
    if (!valid) return null;

    const payload = JSON.parse(
      decoder.decode(fromBase64Url(encodedPayload)),
    ) as SignedStatePayload;
    if (!payload?.exp || Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

interface SealedSessionPayload extends SpotifyTokenBundle {
  issuedAt: number;
}

const MAX_SESSION_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export async function sealSessionToken(
  secret: string,
  bundle: SpotifyTokenBundle,
): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await importAesKey(secret);
  const payload: SealedSessionPayload = {
    ...bundle,
    issuedAt: Date.now(),
  };
  const plaintext = encoder.encode(JSON.stringify(payload));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      key,
      toArrayBuffer(plaintext),
    ),
  );
  return `${toBase64Url(iv)}.${toBase64Url(ciphertext)}`;
}

export async function unsealSessionToken(
  secret: string,
  sealed: string,
): Promise<SpotifyTokenBundle | null> {
  const parts = sealed.split('.');
  if (parts.length !== 2) return null;
  const [encodedIv, encodedCiphertext] = parts;

  try {
    const iv = fromBase64Url(encodedIv);
    const ciphertext = fromBase64Url(encodedCiphertext);
    const key = await importAesKey(secret);
    const plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      key,
      toArrayBuffer(ciphertext),
    );
    const parsed = JSON.parse(decoder.decode(plaintext)) as SealedSessionPayload;
    if (!parsed?.accessToken || !parsed?.issuedAt) return null;
    if (Date.now() - parsed.issuedAt > MAX_SESSION_AGE_MS) return null;
    return {
      accessToken: parsed.accessToken,
      refreshToken: parsed.refreshToken,
      expiresAt: parsed.expiresAt,
    };
  } catch {
    return null;
  }
}
