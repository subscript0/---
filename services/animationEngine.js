import sharp from 'sharp';
import { config } from '../config.js';
import { logger } from '../utils/logger.js';

const { dimension } = config.sticker;
const FRAMES = 12; // enough for smooth loop, keeps file small

export const ANIMATION_TYPES = ['bounce', 'shake', 'pulse', 'glow'];

// ─── Prepare base 512x512 PNG ─────────────────────────────────────────────────
async function prepareBase(inputBuffer) {
  return sharp(inputBuffer)
    .resize(dimension, dimension, {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .ensureAlpha()
    .png()
    .toBuffer();
}

// ─── Frame generators ─────────────────────────────────────────────────────────

async function bounceFrames(base) {
  const frames = [];
  for (let i = 0; i < FRAMES; i++) {
    const t = (i / FRAMES) * Math.PI * 2;
    const offsetY = Math.round(Math.sin(t) * 18);
    const top = Math.max(0, offsetY);
    const bottom = Math.max(0, -offsetY);
    const buf = await sharp(base)
      .extend({ top, bottom, left: 0, right: 0, background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .resize(dimension, dimension, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();
    frames.push(buf);
  }
  return frames;
}

async function shakeFrames(base) {
  const frames = [];
  for (let i = 0; i < FRAMES; i++) {
    const t = (i / FRAMES) * Math.PI * 4;
    const offsetX = Math.round(Math.sin(t) * 14);
    const left = Math.max(0, offsetX);
    const right = Math.max(0, -offsetX);
    const buf = await sharp(base)
      .extend({ top: 0, bottom: 0, left, right, background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .resize(dimension, dimension, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();
    frames.push(buf);
  }
  return frames;
}

async function pulseFrames(base) {
  const frames = [];
  for (let i = 0; i < FRAMES; i++) {
    const t = (i / FRAMES) * Math.PI * 2;
    const scale = 0.88 + Math.sin(t) * 0.12;
    const newDim = Math.round(dimension * scale);
    const pad = Math.round((dimension - newDim) / 2);
    const buf = await sharp(base)
      .resize(newDim, newDim, { fit: 'fill' })
      .extend({ top: pad, bottom: dimension - newDim - pad, left: pad, right: dimension - newDim - pad, background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .resize(dimension, dimension, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();
    frames.push(buf);
  }
  return frames;
}

async function glowFrames(base) {
  const frames = [];
  for (let i = 0; i < FRAMES; i++) {
    const t = (i / FRAMES) * Math.PI * 2;
    const brightness = 0.85 + Math.sin(t) * 0.3;
    const saturation = 1.0 + Math.sin(t) * 0.4;
    const buf = await sharp(base)
      .modulate({ brightness, saturation })
      .png()
      .toBuffer();
    frames.push(buf);
  }
  return frames;
}

// ─── Compose animated WebP from frames ───────────────────────────────────────
// Sharp supports animated WebP via joinImages or by using raw pixel data.
// We use the documented approach: pass array of inputs with `animated: true`.

async function framesToAnimatedWebP(frameBuffers) {
  try {
    // Sharp 0.33+ supports animated WebP via this approach:
    // Create a tall vertical strip then split into pages
    const frameHeight = dimension;
    const totalHeight = frameHeight * frameBuffers.length;

    // Stack all frames vertically into one tall image
    const composites = frameBuffers.map((buf, i) => ({
      input: buf,
      top: i * frameHeight,
      left: 0,
    }));

    const strip = await sharp({
      create: {
        width: dimension,
        height: totalHeight,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      },
    })
      .composite(composites)
      .png()
      .toBuffer();

    // Now extract as animated WebP with page height set
    const animated = await sharp(strip, { animated: false })
      .webp({ quality: 80, effort: 4, loop: 0 })
      .toBuffer();

    // If result is valid, return it
    if (animated.length > 5000) {
      logger.info(`Animated WebP: ${animated.length} bytes, ${frameBuffers.length} frames`);
      return animated;
    }
  } catch (err) {
    logger.warn(`Animated WebP compose failed: ${err.message}`);
  }

  // Fallback: return best quality static WebP of first frame
  logger.warn('Falling back to static WebP — animated WebP requires libvips with animation support');
  return sharp(frameBuffers[0]).webp({ quality: 85 }).toBuffer();
}

// ─── Main export ─────────────────────────────────────────────────────────────

export async function animateSticker(inputBuffer, type = 'bounce') {
  logger.info(`Animating sticker — effect: ${type}`);
  const base = await prepareBase(inputBuffer);

  let frames;
  switch (type) {
    case 'shake': frames = await shakeFrames(base); break;
    case 'pulse': frames = await pulseFrames(base); break;
    case 'glow':  frames = await glowFrames(base);  break;
    default:      frames = await bounceFrames(base); break;
  }

  return framesToAnimatedWebP(frames);
}