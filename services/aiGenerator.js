import axios from 'axios';
import { createCanvas, loadImage } from 'canvas';
import sharp from 'sharp';
import { config } from '../config.js';
import { logger } from '../utils/logger.js';

const { dimension } = config.sticker;

// ─────────────────────────────────────────────────────────────────────────────
// SHARED DRAW HELPER
// ─────────────────────────────────────────────────────────────────────────────

function drawImpactText(ctx, str, y, baseline, maxWidth = dimension - 30) {
  if (!str) return;
  let fontSize = 62;
  ctx.textAlign = 'center';
  ctx.textBaseline = baseline;

  do {
    ctx.font = `bold ${fontSize}px Impact, Arial Black, sans-serif`;
    fontSize -= 3;
  } while (ctx.measureText(str).width > maxWidth && fontSize > 18);

  const words = str.split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);

  const lineH = fontSize * 1.25;
  const startY = baseline === 'top' ? y : y - (lines.length - 1) * lineH;

  lines.forEach((l, i) => {
    const ly = startY + i * lineH;
    ctx.strokeStyle = 'black';
    ctx.lineWidth = Math.max(3, fontSize / 7);
    ctx.lineJoin = 'round';
    ctx.strokeText(l.toUpperCase(), dimension / 2, ly);
    ctx.fillStyle = 'white';
    ctx.fillText(l.toUpperCase(), dimension / 2, ly);
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// MEME TEXT ON DARK BACKGROUND
// ─────────────────────────────────────────────────────────────────────────────

export async function renderMemeText(text) {
  const canvas = createCanvas(dimension, dimension);
  const ctx = canvas.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, dimension, dimension);
  grad.addColorStop(0, '#1a1a2e');
  grad.addColorStop(1, '#16213e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, dimension, dimension);

  const parts = text.split('|').map(s => s.trim());
  const top = parts[0] || '';
  const bottom = parts[1] || '';

  drawImpactText(ctx, top, 18, 'top');
  drawImpactText(ctx, bottom, dimension - 18, 'bottom');

  return canvas.toBuffer('image/png');
}

// ─────────────────────────────────────────────────────────────────────────────
// MEME TEXT OVERLAY ON REAL IMAGE  (fixed — no dynamic import)
// ─────────────────────────────────────────────────────────────────────────────

export async function renderMemeOnImage(imageBuffer, text) {
  // Resize with sharp (already imported at top)
  const resized = await sharp(imageBuffer)
    .resize(dimension, dimension, { fit: 'cover', position: 'centre' })
    .png()
    .toBuffer();

  const canvas = createCanvas(dimension, dimension);
  const ctx = canvas.getContext('2d');

  const img = await loadImage(resized);
  ctx.drawImage(img, 0, 0, dimension, dimension);

  const parts = text.split('|').map(s => s.trim());
  const topText = parts[0] || '';
  const bottomText = parts[1] || '';

  // Semi-transparent bars for readability
  if (topText) {
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(0, 0, dimension, 90);
  }
  if (bottomText) {
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(0, dimension - 90, dimension, 90);
  }

  drawImpactText(ctx, topText, 18, 'top');
  drawImpactText(ctx, bottomText, dimension - 18, 'bottom');

  return canvas.toBuffer('image/png');
}

// ─────────────────────────────────────────────────────────────────────────────
// AI CAPTION  (Gemini Vision)
// ─────────────────────────────────────────────────────────────────────────────

const FALLBACK_CAPTIONS = [
  'When the WiFi drops 💀',
  'Me pretending to work 😅',
  'Nobody: Me at 3am: 🤡',
  'This is fine 🔥',
  'My face during meetings 😐',
  'Monday morning energy ☠️',
  'Same honestly 😭',
  'Living rent free in my head',
  'The vibes are off today',
  'No thoughts, head empty 🧠',
];

export async function generateAICaption(imageBuffer) {
  if (!config.geminiKey) {
    return FALLBACK_CAPTIONS[Math.floor(Math.random() * FALLBACK_CAPTIONS.length)];
  }
  try {
    const b64 = imageBuffer.toString('base64');
    const { data } = await axios.post(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${config.geminiKey}`,
      {
        contents: [{ parts: [
          { inline_data: { mime_type: 'image/jpeg', data: b64 } },
          { text: 'Generate a SHORT (max 8 words), funny, meme-style caption for this image. Return ONLY the caption text.' },
        ]}],
        generationConfig: { maxOutputTokens: 60, temperature: 1.0 },
      },
      { headers: { 'Content-Type': 'application/json' }, timeout: 20_000 }
    );
    const caption = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    logger.info(`Gemini caption: "${caption}"`);
    return caption || FALLBACK_CAPTIONS[Math.floor(Math.random() * FALLBACK_CAPTIONS.length)];
  } catch (err) {
    logger.error(`Gemini error: ${err.message}`);
    return FALLBACK_CAPTIONS[Math.floor(Math.random() * FALLBACK_CAPTIONS.length)];
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 🌈 VIBE CARD GENERATOR
// Command: /vibecard <your vibe>
// Generates a drip aesthetic quote card sticker — no two look the same.
// Randomises: gradient palette, layout, decorative shapes, font size, glow.
// ─────────────────────────────────────────────────────────────────────────────

const VIBE_PALETTES = [
  { bg: ['#0f0c29', '#302b63', '#24243e'], accent: '#c471ed', text: '#ffffff' },
  { bg: ['#f7971e', '#ffd200'], accent: '#ff6b6b', text: '#1a1a1a' },
  { bg: ['#0f2027', '#203a43', '#2c5364'], accent: '#00d2ff', text: '#ffffff' },
  { bg: ['#1a1a2e', '#16213e', '#0f3460'], accent: '#e94560', text: '#ffffff' },
  { bg: ['#11998e', '#38ef7d'], accent: '#ffffff', text: '#1a1a1a' },
  { bg: ['#fc4a1a', '#f7b733'], accent: '#ffffff', text: '#1a1a1a' },
  { bg: ['#360033', '#0b8793'], accent: '#ff6fd8', text: '#ffffff' },
  { bg: ['#000000', '#434343'], accent: '#f5af19', text: '#ffffff' },
];

export async function generateVibeCard(text) {
  const canvas = createCanvas(dimension, dimension);
  const ctx = canvas.getContext('2d');
  const palette = VIBE_PALETTES[Math.floor(Math.random() * VIBE_PALETTES.length)];

  // Background gradient
  const grad = ctx.createLinearGradient(0, 0, dimension, dimension);
  palette.bg.forEach((c, i) => grad.addColorStop(i / (palette.bg.length - 1), c));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, dimension, dimension);

  // Decorative circles
  for (let i = 0; i < 6; i++) {
    const x = Math.random() * dimension;
    const y = Math.random() * dimension;
    const r = 30 + Math.random() * 80;
    const cg = ctx.createRadialGradient(x, y, 0, x, y, r);
    cg.addColorStop(0, palette.accent + '44');
    cg.addColorStop(1, 'transparent');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Accent top bar
  ctx.fillStyle = palette.accent;
  ctx.fillRect(40, 55, 80, 6);

  // Main text — auto size and wrap
  const words = text.split(' ');
  let fontSize = 72;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  const wrapLines = (size) => {
    ctx.font = `bold ${size}px Impact, Arial Black, sans-serif`;
    const lines = [];
    let line = '';
    const maxW = dimension - 80;
    for (const word of words) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width > maxW && line) {
        lines.push(line);
        line = word;
      } else line = test;
    }
    if (line) lines.push(line);
    return lines;
  };

  let lines = wrapLines(fontSize);
  while (lines.length > 4 && fontSize > 28) {
    fontSize -= 6;
    lines = wrapLines(fontSize);
  }

  ctx.font = `bold ${fontSize}px Impact, Arial Black, sans-serif`;
  const totalH = lines.length * fontSize * 1.2;
  const startY = (dimension - totalH) / 2;

  lines.forEach((line, i) => {
    const y = startY + i * fontSize * 1.2;
    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.fillText(line.toUpperCase(), 43, y + 3);
    // Main
    ctx.fillStyle = palette.text;
    ctx.fillText(line.toUpperCase(), 40, y);
  });

  // Accent bottom bar
  ctx.fillStyle = palette.accent;
  ctx.fillRect(dimension - 120, dimension - 61, 80, 6);

  // Watermark
  ctx.font = 'bold 18px Arial';
  ctx.fillStyle = palette.accent + 'cc';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.fillText(`✦ vibecard`, dimension - 20, dimension - 20);

  return canvas.toBuffer('image/png');
}

// ─────────────────────────────────────────────────────────────────────────────
// 🎭 DRIP ROAST CARD
// Command: /roast <name>
// Generates a savage personalised roast card sticker.
// ─────────────────────────────────────────────────────────────────────────────

const ROASTS = [
  ["Your Wi-Fi personality", "disconnects in public"],
  ["Built different.", "Just not better."],
  ["Participation trophy", "energy all day"],
  ["Your vibe is giving", "low battery 🔋"],
  ["Main character energy.", "Side quest results."],
  ["Talks like a CEO.", "Moves like an intern."],
  ["You got potential.", "Stored indefinitely."],
  ["NPC behaviour.", "Legendary delusion."],
  ["Rated E for Everyone.", "Still nobody picks you."],
  ["Woke up and chose", "average 🤷"],
  ["Your aura is giving", "screensaver vibes"],
  ["Plot twist:", "you were the red flag"],
];

const ROAST_PALETTES = [
  { bg: '#1a1a1a', accent: '#ff4444', sub: '#ff8888' },
  { bg: '#0d0d0d', accent: '#f5af19', sub: '#f0f0f0' },
  { bg: '#0a0a2e', accent: '#c471ed', sub: '#ffffff' },
  { bg: '#1a0000', accent: '#ff6b6b', sub: '#ffaaaa' },
];

export async function generateRoastCard(name) {
  const canvas = createCanvas(dimension, dimension);
  const ctx = canvas.getContext('2d');
  const roast = ROASTS[Math.floor(Math.random() * ROASTS.length)];
  const pal = ROAST_PALETTES[Math.floor(Math.random() * ROAST_PALETTES.length)];

  // Dark background
  ctx.fillStyle = pal.bg;
  ctx.fillRect(0, 0, dimension, dimension);

  // Diagonal slash accent
  ctx.strokeStyle = pal.accent + '33';
  ctx.lineWidth = 60;
  ctx.beginPath();
  ctx.moveTo(-20, dimension * 0.6);
  ctx.lineTo(dimension + 20, dimension * 0.1);
  ctx.stroke();

  // "ROASTED 🔥" header
  ctx.font = 'bold 36px Arial Black, sans-serif';
  ctx.fillStyle = pal.accent;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText('🔥 ROASTED 🔥', dimension / 2, 30);

  // Name
  ctx.font = 'bold 54px Impact, sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(name.toUpperCase(), dimension / 2, 95);

  // Divider
  ctx.strokeStyle = pal.accent;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(60, 165);
  ctx.lineTo(dimension - 60, 165);
  ctx.stroke();

  // Roast line 1
  ctx.font = 'bold 46px Impact, sans-serif';
  ctx.fillStyle = pal.sub;
  ctx.fillText(roast[0].toUpperCase(), dimension / 2, 190);

  // Roast line 2
  ctx.font = 'bold 46px Impact, sans-serif';
  ctx.fillStyle = pal.accent;
  ctx.fillText(roast[1].toUpperCase(), dimension / 2, 255);

  // Skull row
  ctx.font = '52px serif';
  ctx.fillText('💀💀💀', dimension / 2, 340);

  // Bottom disclaimer
  ctx.font = 'bold 20px Arial';
  ctx.fillStyle = '#ffffff55';
  ctx.fillText('no cap, just facts', dimension / 2, 430);

  // Watermark
  ctx.font = 'bold 16px Arial';
  ctx.fillStyle = pal.accent + '99';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.fillText('roastcard ✦', dimension - 16, dimension - 16);

  return canvas.toBuffer('image/png');
}

// ─────────────────────────────────────────────────────────────────────────────
// ✨ AESTHETIC QUOTE STICKER
// Command: /quote <text>
// Generates a clean minimal aesthetic quote card — poster style.
// ─────────────────────────────────────────────────────────────────────────────

const QUOTE_THEMES = [
  { bg: '#ffffff', text: '#1a1a1a', accent: '#e63946', font: 'serif' },
  { bg: '#1a1a1a', text: '#f5f5f5', accent: '#f5af19', font: 'serif' },
  { bg: '#fdf6ec', text: '#3d2b1f', accent: '#c0392b', font: 'Georgia, serif' },
  { bg: '#e8f4f8', text: '#1a2c3d', accent: '#2980b9', font: 'Georgia, serif' },
  { bg: '#1b1b2f', text: '#eaeaea', accent: '#e94560', font: 'Impact, sans-serif' },
  { bg: '#0a3d2e', text: '#f0fff4', accent: '#2ecc71', font: 'Georgia, serif' },
];

export async function generateQuoteSticker(text) {
  const canvas = createCanvas(dimension, dimension);
  const ctx = canvas.getContext('2d');
  const theme = QUOTE_THEMES[Math.floor(Math.random() * QUOTE_THEMES.length)];

  // Background
  ctx.fillStyle = theme.bg;
  ctx.fillRect(0, 0, dimension, dimension);

  // Border frame
  ctx.strokeStyle = theme.accent;
  ctx.lineWidth = 8;
  ctx.strokeRect(20, 20, dimension - 40, dimension - 40);

  // Inner thin border
  ctx.strokeStyle = theme.accent + '55';
  ctx.lineWidth = 2;
  ctx.strokeRect(30, 30, dimension - 60, dimension - 60);

  // Opening quote mark
  ctx.font = `bold 120px ${theme.font}`;
  ctx.fillStyle = theme.accent + '33';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText('"', 28, 18);

  // Quote text — wrap and center
  const words = text.split(' ');
  let fontSize = 52;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const wrapLines = (size) => {
    ctx.font = `italic ${size}px ${theme.font}`;
    const lines = [];
    let line = '';
    const maxW = dimension - 90;
    for (const word of words) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = word; }
      else line = test;
    }
    if (line) lines.push(line);
    return lines;
  };

  let lines = wrapLines(fontSize);
  while (lines.length > 5 && fontSize > 24) { fontSize -= 4; lines = wrapLines(fontSize); }

  ctx.font = `italic ${fontSize}px ${theme.font}`;
  const lineH = fontSize * 1.4;
  const totalH = lines.length * lineH;
  const startY = (dimension - totalH) / 2;

  lines.forEach((line, i) => {
    ctx.fillStyle = theme.text;
    ctx.fillText(line, dimension / 2, startY + i * lineH);
  });

  // Closing quote mark
  ctx.font = `bold 120px ${theme.font}`;
  ctx.fillStyle = theme.accent + '33';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.fillText('"', dimension - 28, dimension - 18);

  // Accent line
  ctx.strokeStyle = theme.accent;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(dimension / 2 - 40, dimension - 55);
  ctx.lineTo(dimension / 2 + 40, dimension - 55);
  ctx.stroke();

  // Watermark
  ctx.font = 'bold 15px Arial';
  ctx.fillStyle = theme.accent + 'aa';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText('✦ quotecard', dimension / 2, dimension - 32);

  return canvas.toBuffer('image/png');
}