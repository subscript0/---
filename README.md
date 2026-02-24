# 🔥 StickerForge Pro

**Advanced Telegram → WhatsApp Sticker Intelligence Platform**

Convert Telegram sticker packs to WhatsApp, generate memes, animate stickers, and build AI-powered reaction packs — all from Telegram.

---

## ✨ Features

| Command | Description |
|---------|-------------|
| `/convert <url>` | Convert entire Telegram sticker pack to WhatsApp WebP |
| `/sticker` | Convert uploaded image to WhatsApp sticker |
| `/meme <text>` | Generate meme-style sticker |
| `/animate [effect]` | Apply motion effect to image |
| `/caption` | AI-generated funny caption overlay |
| `/buildpack <emotion>` | Generate 10 reaction stickers |
| Send any sticker | Convert Telegram sticker to WhatsApp format |

---

## 🚀 Quick Start

### 1. Clone & Install

```bash
git clone <your-repo>
cd stickerforge
npm install
```

### 2. Configure

```bash
cp .env.example .env
```

Edit `.env`:
```
BOT_TOKEN=your_token_from_@BotFather
BOT_USERNAME=YourBotUsername
```

### 3. Run

```bash
npm start
```

---

## 📦 Getting Your Bot Token

1. Open Telegram, search for `@BotFather`
2. Send `/newbot`
3. Follow instructions to create your bot
4. Copy the token into your `.env` file

---

## 🌐 Deployment

### Railway

1. Create a new project on [railway.app](https://railway.app)
2. Connect your GitHub repo
3. Add environment variables in Railway dashboard
4. Deploy — Railway auto-detects Node.js

### Render

1. Create a new Web Service on [render.com](https://render.com)
2. Connect repo, set build command: `npm install`
3. Set start command: `npm start`
4. Add environment variables
5. Deploy

### VPS (Ubuntu/Debian)

```bash
# Install Node.js 20
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs

# Install PM2
npm install -g pm2

# Start bot
pm2 start bot.js --name stickerforge
pm2 save
pm2 startup
```

### Docker

```dockerfile
FROM node:20-alpine
RUN apk add --no-cache vips-dev python3 make g++
WORKDIR /app
COPY package*.json ./
RUN npm ci --production
COPY . .
CMD ["node", "bot.js"]
```

---

## ⚙️ Optional AI Features

### AI Caption (OpenAI Vision)
Add to `.env`:
```
OPENAI_API_KEY=sk-...
```
The `/caption` command will use GPT-4o-mini to generate funny image captions.

### Background Removal (Remove.bg)
Add to `.env`:
```
REMOVE_BG_API_KEY=your_key
```
Images sent to `/sticker` will have backgrounds automatically removed.

---

## 📁 Project Structure

```
stickerforge/
├── bot.js                    # Main bot, all command handlers
├── config.js                 # Configuration & constants
├── services/
│   ├── telegramService.js    # Telegram API calls & file downloads
│   ├── stickerProcessor.js   # Pack conversion & image→sticker
│   ├── compressionEngine.js  # Adaptive WebP compression
│   ├── aiGenerator.js        # Meme, caption, reaction pack generation
│   └── animationEngine.js    # Motion effects (bounce, shake, pulse, glow)
├── utils/
│   ├── validators.js         # Input validation & sanitization
│   ├── logger.js             # Winston logging
│   └── fileManager.js        # Temp file management & cleanup
├── temp/                     # Auto-cleaned temp files
├── logs/                     # Log files
├── .env.example              # Config template
└── package.json
```

---

## 🔒 Security

- Rate limiting: 10 requests per 60 seconds per user
- Max 50 stickers per pack
- Input validation on all commands
- Path traversal prevention
- Auto temp file cleanup (every 15 min)
- File type validation

---

## 📐 WhatsApp Sticker Specs

All output stickers are generated to WhatsApp spec:
- **Format:** WebP
- **Resolution:** 512×512 pixels
- **Static max:** 100KB
- **Animated max:** 500KB
- **Transparency:** Preserved
- **Fit:** Contain (no cropping)

---

## 👑 Credits

Developer: [@IPLEGION](https://t.me/IPLEGION)

---

## 📄 License

MIT
