import axios from 'axios';
import { Agent } from 'https';
import { config } from '../config.js';
import { logger } from '../utils/logger.js';

// Force IPv4 to prevent AggregateError on systems where IPv6 fails
const httpsAgent = new Agent({ family: 4 });

const TG_BASE = `https://api.telegram.org/bot${config.botToken}`;
const TG_FILE = `https://api.telegram.org/file/bot${config.botToken}`;

/**
 * Fetch sticker set metadata from Telegram.
 */
export async function getStickerSet(name) {
  const { data } = await axios.get(`${TG_BASE}/getStickerSet`, {
    params: { name },
    timeout: 15_000,
    httpsAgent,
  });
  if (!data.ok) throw new Error(`getStickerSet failed: ${data.description}`);
  return data.result;
}

/**
 * Get file path from Telegram for a given file_id.
 */
export async function getFilePath(fileId) {
  const { data } = await axios.get(`${TG_BASE}/getFile`, {
    params: { file_id: fileId },
    timeout: 15_000,
    httpsAgent,
  });
  if (!data.ok) throw new Error(`getFile failed: ${data.description}`);
  return data.result.file_path;
}

/**
 * Download a Telegram file and return as buffer.
 */
export async function downloadFile(filePath) {
  const url = `${TG_FILE}/${filePath}`;
  const response = await axios.get(url, {
    responseType: 'arraybuffer',
    timeout: 30_000,
    httpsAgent,
  });
  return Buffer.from(response.data);
}

/**
 * Download sticker by file_id → Buffer.
 */
export async function downloadSticker(fileId) {
  const filePath = await getFilePath(fileId);
  return downloadFile(filePath);
}

/**
 * Get bot info (username etc).
 */
export async function getBotInfo() {
  const { data } = await axios.get(`${TG_BASE}/getMe`, {
    timeout: 10_000,
    httpsAgent,
  });
  if (!data.ok) throw new Error('getMe failed');
  return data.result;
}