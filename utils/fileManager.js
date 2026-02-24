import fs from 'fs/promises';
import path from 'path';
import { config } from '../config.js';
import { logger } from './logger.js';
import { sanitiseFilename } from './validators.js';

/**
 * Ensure temp directory exists.
 */
export async function ensureTempDir() {
  await fs.mkdir(config.tempDir, { recursive: true });
  await fs.mkdir('logs', { recursive: true });
}

/**
 * Build a temp file path for a sticker.
 */
export function tempPath(filename) {
  return path.join(config.tempDir, sanitiseFilename(filename));
}

/**
 * Delete a single file safely (no throw).
 */
export async function deleteFile(filePath) {
  try {
    await fs.unlink(filePath);
  } catch {
    // already gone – that's fine
  }
}

/**
 * Delete multiple files safely.
 */
export async function deleteFiles(...paths) {
  await Promise.all(paths.map(deleteFile));
}

/**
 * Purge all files inside the temp directory older than `ageMs`.
 * Called periodically to avoid disk bloat.
 */
export async function purgeOldTempFiles(ageMs = 30 * 60 * 1000) {
  try {
    const files = await fs.readdir(config.tempDir);
    const now = Date.now();
    await Promise.all(
      files.map(async (f) => {
        const fp = path.join(config.tempDir, f);
        const stat = await fs.stat(fp).catch(() => null);
        if (stat && now - stat.mtimeMs > ageMs) {
          await deleteFile(fp);
          logger.debug(`Purged old temp file: ${f}`);
        }
      })
    );
  } catch (err) {
    logger.warn('purgeOldTempFiles error:', err.message);
  }
}
