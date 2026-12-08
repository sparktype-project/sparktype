/**
 * SHA-256 over raw bytes, as lowercase hex.
 *
 * Uses Web Crypto so the same code runs in the browser, in the desktop webview and
 * under vitest's jsdom environment (Node's Web Crypto implementation).
 */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  // Copy the exact view into a standalone ArrayBuffer: `crypto.subtle.digest` accepts a
  // BufferSource, and a subarray must not include bytes outside its view.
  const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const digest = await crypto.subtle.digest('SHA-256', data);

  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}
