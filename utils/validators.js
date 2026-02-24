/**
 * Validates & parses a Telegram sticker pack URL.
 * Accepts:
 *   https://t.me/addstickers/PackName
 *   t.me/addstickers/PackName
 */
export function parseStickerPackUrl(input) {
  if (!input || typeof input !== 'string') return null;
  const clean = input.trim().replace(/^https?:\/\//, '');
  const match = clean.match(/^t\.me\/addstickers\/([A-Za-z0-9_]+)$/);
  return match ? match[1] : null;
}

/**
 * Returns true if the mime type / extension is an allowed image.
 */
export function isAllowedImage(mimeType = '') {
  const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
  return allowed.includes(mimeType.toLowerCase());
}

/**
 * Sanitise a filename to prevent path traversal.
 */
export function sanitiseFilename(name = '') {
  return name.replace(/[^a-zA-Z0-9_\-\.]/g, '_').slice(0, 128);
}

/**
 * Validate file size is within limit (bytes).
 */
export function withinSizeLimit(sizeBytes, limitBytes) {
  return sizeBytes <= limitBytes;
}
