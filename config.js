import 'dotenv/config';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

if (!process.env.BOT_TOKEN) {
  console.error('❌ BOT_TOKEN is required. Copy .env.example to .env and fill it in.');
  process.exit(1);
}

export const config = {
  botToken: process.env.BOT_TOKEN,
  geminiKey: process.env.GEMINI_API_KEY || null,
  removeBgKey: process.env.REMOVE_BG_API_KEY || null,

  tempDir: path.resolve(__dirname, process.env.TEMP_DIR || './temp'),
  assetsDir: path.resolve(__dirname, './assets'),

  sticker: {
    maxSize: 100 * 1024,
    animatedMaxSize: 500 * 1024,
    dimension: 512,
    initialQuality: 90,
    minQuality: 20,
    qualityStep: 5,
    maxFrames: 30,
  },

  limits: {
    maxStickersPerRequest: parseInt(process.env.MAX_STICKERS_PER_REQUEST) || 50,
    rateLimitWindow: parseInt(process.env.RATE_LIMIT_WINDOW_MS) || 60_000,
    rateLimitMax: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS) || 10,
  },

  developer: {
    handle: '@IPLEGION',
    link: 'https://t.me/IPLEGION',
  },

  // ─── Forced Subscription ─────────────────────────────────────────────────
  // Set these in .env to enable forced sub gate.
  // Bot MUST be admin in the channel AND group.
  // Leave blank to disable the gate entirely.
  forcedSub: {
    enabled: !!(process.env.REQUIRED_CHANNEL || process.env.REQUIRED_GROUP),
    channel: process.env.REQUIRED_CHANNEL || null,   // e.g. @MyChannel or -1001234567890
    channelUrl: process.env.CHANNEL_URL || null,     // e.g. https://t.me/MyChannel
    group: process.env.REQUIRED_GROUP || null,       // e.g. @MyGroup or -1009876543210
    groupUrl: process.env.GROUP_URL || null,         // e.g. https://t.me/MyGroup
  },

  nodeEnv: process.env.NODE_ENV || 'development',
  logLevel: process.env.LOG_LEVEL || 'info',
};