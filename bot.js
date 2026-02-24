// ─── Force IPv4 globally (prevents AggregateError on broken IPv6 systems) ────
import { setDefaultResultOrder } from 'dns';
setDefaultResultOrder('ipv4first');

// ─── Imports ──────────────────────────────────────────────────────────────────
import TelegramBot from 'node-telegram-bot-api';
import { RateLimiterMemory } from 'rate-limiter-flexible';
import fs from 'fs';
import { config } from './config.js';
import { logger } from './utils/logger.js';
import { parseStickerPackUrl } from './utils/validators.js';
import { purgeOldTempFiles } from './utils/fileManager.js';
import { imageToSticker, buildStickerFilename } from './services/stickerProcessor.js';
import { downloadSticker, getStickerSet } from './services/telegramService.js';
import {
  renderMemeText, renderMemeOnImage, generateAICaption,
  generateVibeCard, generateRoastCard, generateQuoteSticker,
} from './services/aiGenerator.js';
import { animateSticker, ANIMATION_TYPES } from './services/animationEngine.js';
import JSZip from 'jszip';

// ─── Validate config ──────────────────────────────────────────────────────────
if (!config.botToken) {
  logger.error('BOT_TOKEN is required. Set it in your .env file.');
  process.exit(1);
}

// ─── Setup ────────────────────────────────────────────────────────────────────
if (!fs.existsSync('logs')) fs.mkdirSync('logs', { recursive: true });
if (!fs.existsSync('temp')) fs.mkdirSync('temp', { recursive: true });

// ─── Bot init ─────────────────────────────────────────────────────────────────
const bot = new TelegramBot(config.botToken, { polling: true });
let botUsername = process.env.BOT_USERNAME || '𝘼𝙪𝙩𝙤-𝙎𝙩𝙞𝙘𝙠𝙮t';

bot.getMe().then((me) => {
  botUsername = me.username;
  logger.info(`𝘼𝙪𝙩𝙤-𝙎𝙩𝙞𝙘𝙠𝙮 started as @${me.username}`);
}).catch((err) => {
  logger.error(`Failed to get bot info: ${err.message}`);
});

// ─── Rate limiter ─────────────────────────────────────────────────────────────
const rateLimiter = new RateLimiterMemory({
  points: config.limits.rateLimitMax,
  duration: Math.floor(config.limits.rateLimitWindow / 1000),
});

// ─── User state ───────────────────────────────────────────────────────────────
const userState = new Map();

// ─── Verified users cache ─────────────────────────────────────────────────────
const verifiedCache = new Map();
const VERIFY_TTL = 10 * 60 * 1000;

setInterval(() => purgeOldTempFiles(), 15 * 60 * 1000);

// ═════════════════════════════════════════════════════════════════════════════
// HELPERS
// ═════════════════════════════════════════════════════════════════════════════

function credit() {
  const safeName = botUsername.replace(/_/g, '\\_');
  return `\n\uD83D\uDC51 Developer: ${config.developer.handle}\n\u26A1 Powered by @${safeName}`;
}

async function checkRateLimit(chatId) {
  try {
    await rateLimiter.consume(String(chatId));
    return true;
  } catch {
    await bot.sendMessage(chatId, 'Rate limit reached. Please wait a moment.', { parse_mode: 'Markdown' });
    return false;
  }
}

async function sendStickerFile(chatId, buffer, filename, caption) {
  await bot.sendDocument(chatId, buffer, {
    caption: caption || '',
    parse_mode: 'Markdown',
  }, { filename, contentType: 'image/webp' });
}

function sendTyping(chatId) {
  bot.sendChatAction(chatId, 'upload_document').catch(() => {});
}

async function* processStickerPack(packName, onProgress) {
  const stickerSet = await getStickerSet(packName);
  const stickers = stickerSet.stickers;
  logger.info(`Pack "${packName}" - ${stickers.length} stickers`);
  const total = Math.min(stickers.length, config.limits.maxStickersPerRequest);
  for (let i = 0; i < total; i++) {
    const filename = buildStickerFilename(packName, botUsername, i + 1);
    try {
      if (onProgress) await onProgress(i + 1, total);
      const rawBuffer = await downloadSticker(stickers[i].file_id);
      const buffer = await imageToSticker(rawBuffer);
      yield { buffer, filename, index: i + 1, total };
    } catch (err) {
      logger.warn(`Sticker ${i + 1} failed: ${err?.message}`);
      yield { buffer: null, filename, index: i + 1, total, error: err?.message };
    }
    await new Promise(r => setTimeout(r, 300));
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// FORCED SUBSCRIPTION GATE
// ═════════════════════════════════════════════════════════════════════════════

async function checkMembership(userId) {
  if (!config.forcedSub.enabled) return true;
  const cached = verifiedCache.get(userId);
  if (cached && (Date.now() - cached.checkedAt) < VERIFY_TTL) return cached.verified;

  const valid = ['member', 'administrator', 'creator'];
  let channelOk = true;
  let groupOk = true;

  try {
    if (config.forcedSub.channel) {
      const m = await bot.getChatMember(config.forcedSub.channel, userId);
      channelOk = valid.includes(m.status);
    }
  } catch { channelOk = false; }

  try {
    if (config.forcedSub.group) {
      const m = await bot.getChatMember(config.forcedSub.group, userId);
      groupOk = valid.includes(m.status);
    }
  } catch { groupOk = false; }

  const verified = channelOk && groupOk;
  verifiedCache.set(userId, { verified, checkedAt: Date.now() });
  return verified;
}

async function sendGateMessage(chatId) {
  const buttons = [];
  if (config.forcedSub.channel && config.forcedSub.channelUrl)
    buttons.push([{ text: 'Join Channel', url: config.forcedSub.channelUrl }]);
  if (config.forcedSub.group && config.forcedSub.groupUrl)
    buttons.push([{ text: 'Join Group', url: config.forcedSub.groupUrl }]);
  buttons.push([{ text: 'I Joined - Verify Me', callback_data: 'verify_membership' }]);

  await bot.sendMessage(chatId,
    '𝘼𝙪𝙩𝙤-𝙎𝙩𝙞𝙘𝙠𝙮 You must join our channel and group before using this bot.\n\nJoin below then tap Verify.',
    { reply_markup: { inline_keyboard: buttons } }
  );
}

async function gate(msg) {
  if (!config.forcedSub.enabled) return true;
  const userId = msg.from?.id;
  if (!userId) return true;
  const passed = await checkMembership(userId);
  if (!passed) { await sendGateMessage(msg.chat.id); return false; }
  return true;
}

// ─── Callback query handler (verify + convert from search) ───────────────────
bot.on('callback_query', async (query) => {

  // Verify membership
  if (query.data === 'verify_membership') {
    const userId = query.from.id;
    verifiedCache.delete(userId);
    const passed = await checkMembership(userId);
    if (!passed) {
      await bot.answerCallbackQuery(query.id, { text: 'Still not joined. Join both then try again.', show_alert: true });
      return;
    }
    await bot.answerCallbackQuery(query.id, { text: 'Verified!' });
    await bot.editMessageText(
      'Verified! Welcome to StickerForge Pro.\n\nType /start to see all commands.',
      { chat_id: query.message.chat.id, message_id: query.message.message_id }
    ).catch(() => {});
    return;
  }

  // Convert pack from search results
  if (query.data.startsWith('convert_pack:')) {
    const packName = query.data.split('convert_pack:')[1];
    const chatId = query.message.chat.id;
    await bot.answerCallbackQuery(query.id, { text: 'Starting conversion...' });
    await runPackConversion(chatId, packName);
    return;
  }
});

// ─── Shared pack conversion logic ─────────────────────────────────────────────
async function runPackConversion(chatId, packName) {
  const statusMsg = await bot.sendMessage(chatId,
    `Pack detected: ${packName}\n\nFetching sticker info...`
  );
  let successCount = 0;
  let failCount = 0;
  const zip = new JSZip();
  const folder = zip.folder(packName);

  try {
    const generator = processStickerPack(packName, async (current, total) => {
      if (current === 1 || current % 5 === 0 || current === total) {
        const filled = Math.round((current / total) * 10);
        const bar = '\u2593'.repeat(filled) + '\u2591'.repeat(10 - filled);
        await bot.editMessageText(
          `Converting stickers...\n\n${bar} ${current}/${total}\nPack: ${packName}`,
          { chat_id: chatId, message_id: statusMsg.message_id }
        ).catch(() => {});
      }
    });

    for await (const result of generator) {
      if (result.error || !result.buffer) { failCount++; continue; }
      folder.file(result.filename, result.buffer);
      successCount++;
    }

    if (successCount === 0) throw new Error('No stickers could be converted.');

    await bot.editMessageText(`Packing ${successCount} stickers into ZIP...`,
      { chat_id: chatId, message_id: statusMsg.message_id }
    ).catch(() => {});

    const zipBuffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });

    await bot.editMessageText('Sending ZIP file...',
      { chat_id: chatId, message_id: statusMsg.message_id }
    ).catch(() => {});

    sendTyping(chatId);
    await bot.sendDocument(chatId, zipBuffer, {
      caption: `Pack Converted!\n\nPack: ${packName}\nStickers: ${successCount}${failCount > 0 ? '\nFailed: ' + failCount : ''}\n\nExtract ZIP and import .webp files into Sticker Maker app.${credit()}`,
    }, { filename: `${packName}_WhatsApp_Stickers.zip`, contentType: 'application/zip' });

    await bot.deleteMessage(chatId, statusMsg.message_id).catch(() => {});

  } catch (err) {
    logger.error(`Pack conversion error: ${err?.message}`);
    await bot.editMessageText(`Failed: ${err?.message}`,
      { chat_id: chatId, message_id: statusMsg.message_id }
    ).catch(() => {});
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// /start
// ═════════════════════════════════════════════════════════════════════════════

bot.onText(/\/start/, async (msg) => {
  const chatId = msg.chat.id;
  if (!await gate(msg)) return;
  const name = msg.from?.first_name || 'there';
  await bot.sendMessage(chatId, [
    '*𝘼𝙪𝙩𝙤-𝙎𝙩𝙞𝙘𝙠𝙮*',
    '',
    `Hey ${name}! I convert and create stickers like a pro.`,
    '',
    '*PACK TOOLS*',
    '`/convert <url>` - convert pack to WhatsApp ZIP',
    '`/search <name>` - find any Telegram sticker pack',
    '',
    '*STICKER MAKER*',
    'Send any photo to convert it',
    '`/meme your text` - meme caption on image',
    '`/animate` - add motion effects',
    '`/caption` - AI adds funny caption',
    '',
    '*CARD STUDIO*',
    '`/vibecard only up from here`',
    '`/roast John`',
    '`/quote the grind never stops`',
    '',
    credit(),
  ].join('\n'), { parse_mode: 'Markdown', disable_web_page_preview: true });
});

// ═════════════════════════════════════════════════════════════════════════════
// /help
// ═════════════════════════════════════════════════════════════════════════════

bot.onText(/\/help/, async (msg) => {
  const chatId = msg.chat.id;
  if (!await gate(msg)) return;
  await bot.sendMessage(chatId, [
    '*𝘼𝙪𝙩𝙤-𝙎𝙩𝙞𝙘𝙠𝙮 - ALL COMMANDS*',
    '',
    '*Pack Converter*',
    '`/convert <telegram pack URL>`',
    '',
    '*Sticker Search*',
    '`/search <pack name or keyword>`',
    '',
    '*Image to Sticker*',
    'Send any image directly, or type `/sticker` first.',
    '',
    '*Meme Generator*',
    '`/meme <text>` or `/meme Top | Bottom`',
    '',
    '*Motion Animator*',
    '`/animate [bounce|shake|pulse|glow]` then send image',
    '',
    '*AI Caption*',
    '`/caption` then send image',
    '',
    '*Vibe Card*',
    '`/vibecard <text>`',
    '',
    '*Roast Card*',
    '`/roast <name>`',
    '',
    '*Quote Sticker*',
    '`/quote <text>`',
    '',
    `Max ${config.limits.maxStickersPerRequest} stickers per pack`,
    '',
    credit(),
  ].join('\n'), { parse_mode: 'Markdown', disable_web_page_preview: true });
});

// ═════════════════════════════════════════════════════════════════════════════
// /search - Find Telegram sticker packs
// ═════════════════════════════════════════════════════════════════════════════

bot.onText(/\/search (.+)/, async (msg, match) => {
  const chatId = msg.chat.id;
  if (!await gate(msg)) return;
  if (!await checkRateLimit(chatId)) return;

  const raw = match[1]?.trim();
  const query = raw.replace(/\s+/g, '_');

  if (!query || query.length > 64) {
    return bot.sendMessage(chatId, 'Example: `/search funny cats`', { parse_mode: 'Markdown' });
  }

  const statusMsg = await bot.sendMessage(chatId, `Searching for: \`${raw}\`...`, { parse_mode: 'Markdown' });

  // Probe multiple name variations - Telegram has no public search API
  const q = query;
  const candidates = [
    q, `${q}pack`, `${q}_pack`, `${q}stickers`, `${q}_stickers`,
    q.toLowerCase(), q.toUpperCase(),
    q.charAt(0).toUpperCase() + q.slice(1).toLowerCase(),
    `${q.toLowerCase()}pack`, `the${q}`,
  ];

  const found = [];
  for (const candidate of candidates) {
    if (found.length >= 5) break;
    try {
      const set = await getStickerSet(candidate);
      if (!found.find(f => f.name === set.name)) {
        found.push({
          name: set.name,
          title: set.title,
          count: set.stickers?.length || 0,
          type: set.is_video ? 'Video' : set.is_animated ? 'Animated' : 'Static',
        });
      }
    } catch { /* not found under this name */ }
    await new Promise(r => setTimeout(r, 150));
  }

  if (found.length === 0) {
    await bot.editMessageText(
      `No packs found for "${raw}".\n\nTips:\n- Try the exact pack name (case-sensitive)\n- Try shorter keywords\n- Check spelling`,
      { chat_id: chatId, message_id: statusMsg.message_id }
    ).catch(() => {});
    return;
  }

  const lines = [`Found ${found.length} pack${found.length > 1 ? 's' : ''}:\n`];
  found.forEach((p, i) => {
    lines.push(`*${i + 1}. ${p.title}*`);
    lines.push(`${p.type} - ${p.count} stickers`);
    lines.push(`https://t.me/addstickers/${p.name}`);
    lines.push('');
  });
  lines.push('Tap a button below to convert any pack to WhatsApp format.');

  const inlineKeyboard = found.map((p, i) => ([{
    text: `Convert ${i + 1}: ${p.title.slice(0, 28)}`,
    callback_data: `convert_pack:${p.name}`,
  }]));

  await bot.editMessageText(lines.join('\n'), {
    chat_id: chatId,
    message_id: statusMsg.message_id,
    parse_mode: 'Markdown',
    disable_web_page_preview: true,
    reply_markup: { inline_keyboard: inlineKeyboard },
  }).catch(() => {});
});

// ═════════════════════════════════════════════════════════════════════════════
// /convert
// ═════════════════════════════════════════════════════════════════════════════

bot.onText(/\/convert (.+)/, async (msg, match) => {
  const chatId = msg.chat.id;
  if (!await gate(msg)) return;
  if (!await checkRateLimit(chatId)) return;

  const url = match[1]?.trim();
  const packName = parseStickerPackUrl(url);
  if (!packName) {
    return bot.sendMessage(chatId,
      'Invalid URL. Use format:\n`https://t.me/addstickers/PackName`',
      { parse_mode: 'Markdown' }
    );
  }
  await runPackConversion(chatId, packName);
});

// ═════════════════════════════════════════════════════════════════════════════
// /sticker /animate /caption
// ═════════════════════════════════════════════════════════════════════════════

bot.onText(/\/sticker/, async (msg) => {
  if (!await gate(msg)) return;
  userState.set(msg.chat.id, { action: 'sticker' });
  await bot.sendMessage(msg.chat.id, 'Send me any image to convert to a WhatsApp sticker!');
});

bot.onText(/\/animate ?(.*)/, async (msg, match) => {
  if (!await gate(msg)) return;
  const effect = match[1]?.trim()?.toLowerCase() || 'bounce';
  const selected = ANIMATION_TYPES.includes(effect) ? effect : 'bounce';
  userState.set(msg.chat.id, { action: 'animate', effect: selected });
  await bot.sendMessage(msg.chat.id,
    `*MOTION ANIMATOR*\n\nEffect: \`${selected}\`\n\nSend me an image!\n\nEffects: ${ANIMATION_TYPES.map(e => `\`${e}\``).join(', ')}`,
    { parse_mode: 'Markdown' }
  );
});

bot.onText(/\/caption/, async (msg) => {
  if (!await gate(msg)) return;
  userState.set(msg.chat.id, { action: 'caption' });
  await bot.sendMessage(msg.chat.id,
    `*AI CAPTION GENERATOR*\n\nSend me any image!\n\n${config.geminiKey ? 'Gemini AI enabled' : 'Using random captions'}`,
    { parse_mode: 'Markdown' }
  );
});

// ═════════════════════════════════════════════════════════════════════════════
// /meme
// ═════════════════════════════════════════════════════════════════════════════

bot.onText(/\/meme (.+)/, async (msg, match) => {
  const chatId = msg.chat.id;
  if (!await gate(msg)) return;
  if (!await checkRateLimit(chatId)) return;

  const text = match[1]?.trim();
  if (!text || text.length > 200) {
    return bot.sendMessage(chatId, 'Example: `/meme when you vibe too hard`\nWith image: send image then `/meme caption`', { parse_mode: 'Markdown' });
  }

  const statusMsg = await bot.sendMessage(chatId, 'Generating meme sticker...');
  sendTyping(chatId);

  try {
    let imageBuffer = null;
    if (msg.photo) {
      imageBuffer = await downloadSticker(msg.photo[msg.photo.length - 1].file_id);
    } else if (msg.reply_to_message?.photo) {
      imageBuffer = await downloadSticker(msg.reply_to_message.photo[msg.reply_to_message.photo.length - 1].file_id);
    } else {
      const state = userState.get(chatId);
      if (state?.lastImageBuffer) imageBuffer = state.lastImageBuffer;
    }

    const pngBuffer = imageBuffer
      ? await renderMemeOnImage(imageBuffer, text)
      : await renderMemeText(text);

    const stickerBuffer = await imageToSticker(pngBuffer);
    await bot.deleteMessage(chatId, statusMsg.message_id).catch(() => {});
    await sendStickerFile(chatId, stickerBuffer, `meme_${Date.now()}.webp`, `Meme Sticker Ready!${credit()}`);

    if (userState.has(chatId)) delete userState.get(chatId).lastImageBuffer;

  } catch (err) {
    logger.error(`Meme error: ${err.message}`);
    await bot.editMessageText(`Failed: ${err.message}`,
      { chat_id: chatId, message_id: statusMsg.message_id }
    ).catch(() => {});
  }
});

// ═════════════════════════════════════════════════════════════════════════════
// /vibecard /roast /quote
// ═════════════════════════════════════════════════════════════════════════════

bot.onText(/\/vibecard (.+)/, async (msg, match) => {
  const chatId = msg.chat.id;
  if (!await gate(msg)) return;
  if (!await checkRateLimit(chatId)) return;
  const text = match[1]?.trim();
  if (!text || text.length > 120) return bot.sendMessage(chatId, 'Example: `/vibecard only up from here`', { parse_mode: 'Markdown' });
  const s = await bot.sendMessage(chatId, 'Generating vibe card...');
  sendTyping(chatId);
  try {
    const sticker = await imageToSticker(await generateVibeCard(text));
    await bot.deleteMessage(chatId, s.message_id).catch(() => {});
    await sendStickerFile(chatId, sticker, `vibecard_${Date.now()}.webp`, `Vibe Card Ready!${credit()}`);
  } catch (err) {
    await bot.editMessageText(`Failed: ${err.message}`, { chat_id: chatId, message_id: s.message_id }).catch(() => {});
  }
});

bot.onText(/\/roast (.+)/, async (msg, match) => {
  const chatId = msg.chat.id;
  if (!await gate(msg)) return;
  if (!await checkRateLimit(chatId)) return;
  const name = match[1]?.trim();
  if (!name || name.length > 40) return bot.sendMessage(chatId, 'Example: `/roast John`', { parse_mode: 'Markdown' });
  const s = await bot.sendMessage(chatId, 'Cooking up a roast...');
  sendTyping(chatId);
  try {
    const sticker = await imageToSticker(await generateRoastCard(name));
    await bot.deleteMessage(chatId, s.message_id).catch(() => {});
    await sendStickerFile(chatId, sticker, `roast_${Date.now()}.webp`, `Roast Card Ready!${credit()}`);
  } catch (err) {
    await bot.editMessageText(`Failed: ${err.message}`, { chat_id: chatId, message_id: s.message_id }).catch(() => {});
  }
});

bot.onText(/\/quote (.+)/, async (msg, match) => {
  const chatId = msg.chat.id;
  if (!await gate(msg)) return;
  if (!await checkRateLimit(chatId)) return;
  const text = match[1]?.trim();
  if (!text || text.length > 150) return bot.sendMessage(chatId, 'Example: `/quote the grind never stops`', { parse_mode: 'Markdown' });
  const s = await bot.sendMessage(chatId, 'Generating quote sticker...');
  sendTyping(chatId);
  try {
    const sticker = await imageToSticker(await generateQuoteSticker(text));
    await bot.deleteMessage(chatId, s.message_id).catch(() => {});
    await sendStickerFile(chatId, sticker, `quote_${Date.now()}.webp`, `Quote Sticker Ready!${credit()}`);
  } catch (err) {
    await bot.editMessageText(`Failed: ${err.message}`, { chat_id: chatId, message_id: s.message_id }).catch(() => {});
  }
});

// ═════════════════════════════════════════════════════════════════════════════
// IMAGE / PHOTO HANDLER
// ═════════════════════════════════════════════════════════════════════════════

async function handleImageInput(msg) {
  const chatId = msg.chat.id;
  if (!await gate(msg)) return;
  if (!await checkRateLimit(chatId)) return;

  const state = userState.get(chatId) || { action: 'sticker' };

  let fileId;
  if (msg.photo) {
    fileId = msg.photo[msg.photo.length - 1].file_id;
  } else if (msg.document) {
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(msg.document.mime_type)) {
      return bot.sendMessage(chatId, 'Please send a JPG, PNG, WEBP, or GIF image.');
    }
    fileId = msg.document.file_id;
  } else return;

  const existingState = userState.get(chatId) || {};
  const statusMsg = await bot.sendMessage(chatId, 'Processing...');
  sendTyping(chatId);

  try {
    const rawBuffer = await downloadSticker(fileId);
    userState.set(chatId, { ...existingState, lastImageBuffer: rawBuffer });

    let resultBuffer, filename, successMsg;

    if (state.action === 'animate') {
      await bot.editMessageText(`Applying ${state.effect}...`, { chat_id: chatId, message_id: statusMsg.message_id }).catch(() => {});
      resultBuffer = await animateSticker(rawBuffer, state.effect);
      filename = `animated_${state.effect}_${Date.now()}.webp`;
      successMsg = `Motion Sticker Ready! Effect: ${state.effect}`;
      userState.set(chatId, { lastImageBuffer: rawBuffer });

    } else if (state.action === 'caption') {
      await bot.editMessageText('Generating AI caption...', { chat_id: chatId, message_id: statusMsg.message_id }).catch(() => {});
      const caption = await generateAICaption(rawBuffer);
      resultBuffer = await imageToSticker(await renderMemeOnImage(rawBuffer, caption));
      filename = `caption_${Date.now()}.webp`;
      successMsg = `Caption Added: ${caption}`;
      userState.set(chatId, { lastImageBuffer: rawBuffer });

    } else {
      await bot.editMessageText('Converting to WhatsApp sticker...', { chat_id: chatId, message_id: statusMsg.message_id }).catch(() => {});
      resultBuffer = await imageToSticker(rawBuffer);
      filename = `sticker_${Date.now()}.webp`;
      successMsg = 'Sticker Ready! Tip: type `/meme your text` to add a caption to this image.';
    }

    await bot.deleteMessage(chatId, statusMsg.message_id).catch(() => {});
    await sendStickerFile(chatId, resultBuffer, filename, `${successMsg}${credit()}`);

  } catch (err) {
    logger.error(`Image processing error: ${err?.message}`);
    await bot.editMessageText(`Failed: ${err?.message || 'Unknown error'}`,
      { chat_id: chatId, message_id: statusMsg.message_id }
    ).catch(() => {});
  }
}

bot.on('photo', handleImageInput);
bot.on('document', handleImageInput);

// ─── Telegram sticker → WhatsApp ─────────────────────────────────────────────
bot.on('sticker', async (msg) => {
  const chatId = msg.chat.id;
  if (!await gate(msg)) return;
  if (!await checkRateLimit(chatId)) return;
  const s = await bot.sendMessage(chatId, 'Converting sticker...');
  sendTyping(chatId);
  try {
    const converted = await imageToSticker(await downloadSticker(msg.sticker.file_id));
    await bot.deleteMessage(chatId, s.message_id).catch(() => {});
    await sendStickerFile(chatId, converted, `sticker_wa_${Date.now()}.webp`, `WhatsApp Sticker Ready!${credit()}`);
  } catch (err) {
    await bot.editMessageText(`Failed: ${err.message}`, { chat_id: chatId, message_id: s.message_id }).catch(() => {});
  }
});

// ─── Unknown commands ─────────────────────────────────────────────────────────
bot.onText(/^\/\w+/, async (msg) => {
  const known = ['/start', '/help', '/convert', '/search', '/sticker', '/meme', '/animate', '/caption', '/vibecard', '/roast', '/quote'];
  if (known.some(cmd => (msg.text || '').startsWith(cmd))) return;
  await bot.sendMessage(msg.chat.id, 'Unknown command. Use /help to see all commands.');
});

// ─── Error handling ───────────────────────────────────────────────────────────
bot.on('polling_error', (err) => logger.error(`Polling error: ${err.message}`));
bot.on('error', (err) => logger.error(`Bot error: ${err.message}`));
process.on('uncaughtException', (err) => logger.error(`Uncaught: ${err.message}\n${err.stack}`));
process.on('unhandledRejection', (reason) => logger.error(`Unhandled rejection: ${reason}`));
process.on('SIGINT', () => { bot.stopPolling(); process.exit(0); });
process.on('SIGTERM', () => { bot.stopPolling(); process.exit(0); });

logger.info('AutoSticky Pro is starting...');