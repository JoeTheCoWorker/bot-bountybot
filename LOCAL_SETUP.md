# Running Towns Bot Locally

## Step-by-Step Setup

### 1. Get Your Bot Credentials

You need two things from Towns Protocol:

- **`APP_PRIVATE_DATA`**: Base64-encoded bot authentication data
- **`JWT_SECRET`**: Webhook security token

**Where to get them:**
- These are provided when you create a bot in Towns Protocol
- Check your Towns Protocol dashboard or bot creation interface
- If you don't have them yet, you'll need to create a bot first

### 2. Configure Environment Variables

Edit your `.env` file in the `towns-bot` directory:

```bash
cd /Users/Joseph/BountyBot/towns-bot
# Edit .env file with your actual credentials
```

Your `.env` file should look like this (with real values):

```env
APP_PRIVATE_DATA=<your_base64_encoded_bot_data>
JWT_SECRET=<your_jwt_secret_string>
PORT=5123
```

**Important:**
- `APP_PRIVATE_DATA` must be valid base64-encoded data (no quotes, no extra spaces)
- `JWT_SECRET` should be a plain string (no quotes)
- Don't commit `.env` to git (it's already in `.gitignore`)

### 3. Install Dependencies (if not already done)

```bash
cd /Users/Joseph/BountyBot/towns-bot
bun install
```

### 4. Start the Dev Server

```bash
bun run dev
```

**What you should see when it works:**
```
🤖 Initializing Towns bot...
✅ Bot initialized successfully!
🚀 Bot server running locally at http://localhost:5123
📡 Webhook endpoint: http://localhost:5123/webhook
🔍 Health check: http://localhost:5123/health
```

### 5. Verify It's Running

Open a new terminal and test:

```bash
# Health check
curl http://localhost:5123/health

# Should return: {"status":"ok","bot":"running"}
```

### 6. Configure Webhook URL

Once running locally, you need to:

1. **Use a tunneling service** (for local development):
   - Use `ngrok`: `ngrok http 5123`
   - Or `localtunnel`: `npx localtunnel --port 5123`
   - Or any other tunneling service

2. **Set the webhook URL** in Towns Protocol:
   - Use the public URL from your tunnel: `https://your-tunnel-url.ngrok.io/webhook`
   - Configure this in your Towns bot settings

### 7. Test the Bot

Once the webhook is configured:
- The bot will receive events from Towns Protocol
- Try sending messages in a channel where the bot is active
- Test commands like `/help` and `/time`

## Troubleshooting

### Error: "premature EOF"
- Your `APP_PRIVATE_DATA` is invalid or not properly formatted
- Make sure it's valid base64-encoded data
- Check for extra quotes, spaces, or line breaks

### Error: "APP_PRIVATE_DATA environment variable is not set"
- Your `.env` file is missing or not being loaded
- Make sure `.env` is in the `towns-bot` directory
- Restart the dev server after editing `.env`

### Server not starting
- Check your terminal for error messages
- The improved error handling will show what's wrong
- Make sure port 5123 (or your configured port) is not in use

### Bot not responding
- Verify the webhook URL is correctly configured in Towns Protocol
- Check that your tunnel is running (if testing locally)
- Make sure the bot has proper permissions in the space/channel

## Quick Commands Reference

```bash
# Start dev server (with hot reload)
bun run dev

# Build for production
bun run build

# Run production build
bun start

# Type check
bun run typecheck

# Lint code
bun run lint
```

## Next Steps

Once running locally:
1. Edit `src/index.ts` to customize bot behavior
2. Add new slash commands in `src/commands.ts`
3. The dev server will auto-reload on file changes
4. Test your changes in real-time

