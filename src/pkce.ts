import { createHash, randomBytes } from 'node:crypto';

function base64UrlEncode(buffer: Buffer): string {
  return buffer
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

/**
 * Generates a cryptographically random PKCE code_verifier (43-128 chars).
 */
export function generateCodeVerifier(byteLength = 32): string {
  return base64UrlEncode(randomBytes(byteLength));
}

/**
 * Computes the S256 PKCE code_challenge for a given code_verifier.
 */
export function generateCodeChallenge(verifier: string): string {
  const hash = createHash('sha256').update(verifier).digest();
  return base64UrlEncode(hash);
}

/**
 * Generates a random URL-safe state/nonce token.
 */
export function generateRandomToken(byteLength = 16): string {
  return base64UrlEncode(randomBytes(byteLength));
}
