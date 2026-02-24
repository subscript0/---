import sharp from 'sharp';
import { config } from '../config.js';
import { logger } from '../utils/logger.js';

/**
 * Adaptive WebP compression engine.
 *
 * Strategy:
 *  1. Start at initialQuality (90).
 *  2. Encode and check byte size.
 *  3. Step quality down by qualityStep until under maxBytes or minQuality reached.
 *  4. If minQuality still too large, reduce effort incrementally.
 *
 * @param {Buffer} inputBuffer  – raw image buffer (any sharp-compatible format)
 * @param {number} maxBytes     – upper byte limit
 * @returns {Promise<Buffer>}   – compressed WebP buffer
 */
export async function compressToWebP(inputBuffer, maxBytes = config.sticker.maxSize) {
  const { initialQuality, minQuality, qualityStep } = config.sticker;

  let quality = initialQuality;
  let effort = 4; // sharp webp effort 0-6
  let result;

  while (quality >= minQuality) {
    result = await sharp(inputBuffer)
      .webp({ quality, effort, lossless: false, nearLossless: false })
      .toBuffer();

    logger.debug(`Compression attempt: quality=${quality} effort=${effort} size=${result.length}`);

    if (result.length <= maxBytes) break;

    quality -= qualityStep;

    // If we've hit the floor on quality, bump effort (more aggressive compression)
    if (quality < minQuality && effort < 6) {
      quality = minQuality;
      effort = Math.min(effort + 1, 6);
    }
  }

  logger.debug(`Final compressed size: ${result.length} bytes (quality=${quality})`);
  return result;
}

/**
 * Resize image to 512×512 preserving transparency, then compress.
 *
 * @param {Buffer} inputBuffer
 * @param {number} maxBytes
 * @returns {Promise<Buffer>}
 */
export async function resizeAndCompress(inputBuffer, maxBytes = config.sticker.maxSize) {
  const { dimension } = config.sticker;

  const resized = await sharp(inputBuffer)
    .resize(dimension, dimension, {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 }, // transparent letterbox
    })
    .toBuffer();

  return compressToWebP(resized, maxBytes);
}
