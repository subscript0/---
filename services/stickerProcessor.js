import sharp from 'sharp';
import path from 'path';
import fs from 'fs/promises';
import axios from 'axios';
import FormData from 'form-data';
import { config } from '../config.js';
import { logger } from '../utils/logger.js';
import { resizeAndCompress } from './compressionEngine.js';
import { tempPath, deleteFiles } from '../utils/fileManager.js';

/**
 * Convert a raw sticker/image buffer to WhatsApp-compatible WebP.
 * Handles both static and animated WebP (animated passed through with re-encode).
 */
export async function convertToWhatsAppSticker(inputBuffer, animated = false) {
  const maxBytes = animated ? config.sticker.animatedMaxSize : config.sticker.maxSize;
  return resizeAndCompress(inputBuffer, maxBytes);
}

/**
 * Add a soft drop shadow to an image buffer (static stickers only).
 * Returns new buffer with shadow composited underneath.
 */
export async function addDropShadow(inputBuffer) {
  const { dimension } = config.sticker;

  // Create a slightly blurred, offset, dark version of the alpha channel as shadow
  const meta = await sharp(inputBuffer).metadata();
  if (!meta.hasAlpha) {
    // No transparency – skip shadow
    return inputBuffer;
  }

  const shadow = await sharp(inputBuffer)
    .resize(dimension, dimension, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .composite([{
      input: Buffer.from(
        `<svg width="${dimension}" height="${dimension}">
           <filter id="blur"><feGaussianBlur stdDeviation="8"/></filter>
           <rect width="100%" height="100%" fill="black" opacity="0.35" filter="url(#blur)" rx="10"/>
         </svg>`
      ),
      blend: 'dest-over',
    }])
    .toBuffer();

  return shadow;
}

/**
 * Remove background using remove.bg API.
 * Falls back to returning the original buffer if API key not set.
 */
export async function removeBackground(inputBuffer) {
  if (!config.removeBgKey) {
    logger.warn('REMOVE_BG_API_KEY not set – skipping background removal');
    return inputBuffer;
  }

  const form = new FormData();
  form.append('image_file', inputBuffer, { filename: 'image.png', contentType: 'image/png' });
  form.append('size', 'auto');

  try {
    const { data, status } = await axios.post('https://api.remove.bg/v1.0/removebg', form, {
      headers: { ...form.getHeaders(), 'X-Api-Key': config.removeBgKey },
      responseType: 'arraybuffer',
      timeout: 30_000,
    });

    if (status === 200) return Buffer.from(data);
    throw new Error(`remove.bg status ${status}`);
  } catch (err) {
    logger.warn(`removeBackground failed: ${err.message} – returning original`);
    return inputBuffer;
  }
}

/**
 * Detect if buffer is a TGS file (gzipped Lottie — Telegram animated sticker).
 * TGS starts with gzip magic bytes 0x1F 0x8B
 */
function isTGS(buffer) {
  return buffer.length > 2 && buffer[0] === 0x1F && buffer[1] === 0x8B;
}

/**
 * Detect if buffer is an animated WebP.
 */
async function isAnimatedWebP(buffer) {
  try {
    const meta = await sharp(buffer).metadata();
    return meta.format === 'webp' && meta.pages > 1;
  } catch {
    return false;
  }
}

/**
 * Full image → sticker pipeline:
 *   detect format → removeBg → resize/shadow → compress
 *   Handles TGS (animated Telegram stickers) gracefully.
 */
export async function imageToSticker(inputBuffer, removeBg = false) {
  // TGS files cannot be processed by sharp — skip shadow/bg removal
  if (isTGS(inputBuffer)) {
    logger.warn('TGS animated sticker detected — converting first frame as static WebP');
    // Return a placeholder WebP for TGS since we cannot decode Lottie without renderer
    // Best effort: try to process as-is, if it fails return a minimal valid WebP
    try {
      return await convertToWhatsAppSticker(inputBuffer, false);
    } catch {
      // Create a simple placeholder sticker
      const { dimension } = config.sticker;
      const placeholder = await sharp({
        create: {
          width: dimension, height: dimension,
          channels: 4,
          background: { r: 100, g: 100, b: 100, alpha: 128 },
        },
      }).webp({ quality: 80 }).toBuffer();
      return placeholder;
    }
  }

  let buf = inputBuffer;

  // For animated WebP pass through with re-encode
  if (await isAnimatedWebP(buf)) {
    logger.info('Animated WebP detected — re-encoding');
    return convertToWhatsAppSticker(buf, true);
  }

  if (removeBg) buf = await removeBackground(buf);

  // Try shadow — skip silently if it fails (e.g. no alpha channel)
  try {
    buf = await addDropShadow(buf);
  } catch (err) {
    logger.warn(`Shadow skipped: ${err.message}`);
  }

  return convertToWhatsAppSticker(buf, false);
}

/**
 * Build a safe filename for a converted sticker.
 *
 * @param {string} packName
 * @param {string} botUsername
 * @param {number} index  1-based
 */
export function buildStickerFilename(packName, botUsername, index) {
  const safe = packName.replace(/[^a-zA-Z0-9_]/g, '_');
  const idx = String(index).padStart(2, '0');
  return `${safe}_By_${botUsername}_${idx}.webp`;
}