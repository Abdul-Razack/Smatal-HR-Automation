/**
 * Browser-safe UTF-8 string to Base64 encoder.
 */
export function utf8ToBase64(value: string): string {
  if (!value) return '';
  if (typeof TextEncoder !== 'undefined' && typeof btoa === 'function') {
    const bytes = new TextEncoder().encode(value);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }
  return Buffer.from(value, 'utf-8').toString('base64');
}

/**
 * Browser-safe Base64 to UTF-8 string decoder.
 */
export function base64ToUtf8(base64: string): string {
  if (!base64) return '';
  if (typeof TextDecoder !== 'undefined' && typeof atob === 'function') {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder('utf-8').decode(bytes);
  }
  return Buffer.from(base64, 'base64').toString('utf-8');
}
