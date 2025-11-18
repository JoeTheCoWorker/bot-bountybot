# Webhook URL Setup for Local Development

## What is a Webhook URL?

A webhook URL is the public endpoint where Towns Protocol sends events (messages, reactions, etc.) to your bot. Since your bot runs locally on `localhost:5123`, you need to expose it to the internet so Towns Protocol can reach it.

## Step-by-Step Setup

### Option 1: Using ngrok (Recommended)

1. **Install ngrok:**
   ```bash
   # macOS
   brew install ngrok
   
   # Or download from https://ngrok.com/download
   ```

2. **Start your bot:**
   ```bash
   cd /Users/Joseph/BountyBot/towns-bot
   bun run dev
   ```

3. **In a new terminal, expose your local server:**
   ```bash
   ngrok http 5123
   ```

4. **Copy the HTTPS URL:**
   - ngrok will show something like: `https://abc123.ngrok-free.app`
   - Copy this URL

5. **Set your webhook URL in Towns Protocol:**
   - Your webhook URL will be: `https://abc123.ngrok-free.app/webhook`
   - Configure this in your Towns bot settings/dashboard

### Option 2: Using localtunnel (No installation needed)

1. **Start your bot:**
   ```bash
   cd /Users/Joseph/BountyBot/towns-bot
   bun run dev
   ```

2. **In a new terminal, create a tunnel:**
   ```bash
   npx localtunnel --port 5123
   ```

3. **Copy the URL shown** (e.g., `https://random-name.loca.lt`)

4. **Set your webhook URL:**
   - Your webhook URL will be: `https://random-name.loca.lt/webhook`
   - Configure this in your Towns bot settings

### Option 3: Using Cloudflare Tunnel (cloudflared)

1. **Install cloudflared:**
   ```bash
   brew install cloudflared
   ```

2. **Start your bot:**
   ```bash
   cd /Users/Joseph/BountyBot/towns-bot
   bun run dev
   ```

3. **Create tunnel:**
   ```bash
   cloudflared tunnel --url http://localhost:5123
   ```

4. **Use the provided URL** for your webhook

## Setting the Webhook in Towns Protocol

1. Go to your Towns Protocol bot dashboard
2. Find the "Webhook URL" or "Webhook Configuration" section
3. Enter your public URL + `/webhook`:
   - Example: `https://abc123.ngrok-free.app/webhook`
4. Save the configuration

## Testing Your Webhook

Once configured:

1. **Verify the bot is running:**
   ```bash
   curl http://localhost:5123/health
   # Should return: {"status":"ok","bot":"running"}
   ```

2. **Test the webhook endpoint:**
   ```bash
   curl https://your-tunnel-url.ngrok-free.app/health
   # Should also return: {"status":"ok","bot":"running"}
   ```

3. **Send a test message** in a Towns channel where your bot is active
4. **Check your bot's terminal** - you should see the message being processed

## Important Notes

- **Keep both terminals open:** Your bot server AND the tunnel must be running
- **Tunnel URLs change:** Free ngrok/localtunnel URLs change each time you restart (unless you have a paid account)
- **For production:** Deploy your bot to a server with a permanent URL instead of using tunnels
- **Security:** The webhook endpoint is protected by JWT authentication, so only Towns Protocol can send valid requests

## Troubleshooting

### "Connection refused" or "Tunnel not found"
- Make sure your bot is running on port 5123
- Make sure the tunnel is pointing to the correct port
- Restart both the bot and the tunnel

### "Webhook not receiving events"
- Verify the webhook URL is set correctly in Towns Protocol (must end with `/webhook`)
- Check that both bot and tunnel are running
- Verify your `JWT_SECRET` matches what's configured in Towns Protocol

### "Invalid JWT" errors
- Make sure your `JWT_SECRET` in `.env` matches the one in Towns Protocol
- The JWT secret is used to verify webhook requests are from Towns Protocol

