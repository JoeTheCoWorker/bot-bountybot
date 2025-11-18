# Bounty Bot Setup Guide

## Overview

This is a text-based Bounty Bot for Towns Protocol that allows admins to create bounties and automatically reward winners with ETH. Everything works through simple slash commands and message replies - no external APIs needed!

## Features

- ✅ Admin-only `/bounty` command to create bounties with text arguments
- ✅ Users can submit by replying to bounty messages or using `/submit`
- ✅ Automatic thread creation for submissions
- ✅ Admin `/approve` and `/reject` commands
- ✅ Automatic ETH payouts via smart wallet
- ✅ Winner announcements

## Prerequisites

1. **Towns Bot Credentials** - `APP_PRIVATE_DATA` and `JWT_SECRET`
2. **Smart Wallet** - Bot uses its own smart wallet for payouts (needs ETH)

## Environment Variables

Add these to your `.env` file:

```env
# Towns Bot (required)
APP_PRIVATE_DATA=<your_bot_credentials>
JWT_SECRET=<your_jwt_secret>
PORT=5123

# Database (auto-configured)
DATABASE_URL="file:./dev.db"
```

## Database Setup

The database is automatically created on first run. Prisma will:
- Create SQLite database at `./dev.db`
- Generate Prisma Client
- Create tables for bounties and submissions

## Running the Bot

1. **Start the bot:**
   ```bash
   bun run dev
   ```

2. **Start ngrok (in another terminal):**
   ```bash
   ngrok http 5123
   ```

3. **Configure webhook:**
   - Towns webhook: `https://your-ngrok-url.ngrok-free.app/webhook`

## Usage

### Creating a Bounty

Admin runs:
```
/bounty <reward-amount> <prompt> [--images] [--deadline YYYY-MM-DD]
```

**Examples:**
```
/bounty 0.1 Create a logo for our project
/bounty 0.5 Write a blog post about DeFi --images
/bounty 1.0 Design a website --deadline 2024-12-31
```

**Options:**
- `--images` - Allow image submissions (users can attach images)
- `--deadline YYYY-MM-DD` - Set submission deadline

The bot will:
1. Create the bounty
2. Post a bounty card message
3. Create a thread for submissions
4. Users can reply to the bounty message or use `/submit`

### Submitting an Entry

**Method 1: Reply to bounty message**
- Simply reply to the bounty card message with your submission text
- Bot automatically detects it's a submission

**Method 2: Use `/submit` command**
```
/submit <bounty-id> <your submission text>
```

**Example:**
```
/submit abc12345 Here is my amazing logo design!
```

The bot will post your submission in the bounty thread.

### Approving/Rejecting

1. Admin reviews submissions in the thread
2. Admin runs `/approve <submission-id>` to approve
   - Bot sends ETH reward automatically
   - Bot posts winner announcement
   - Bounty is marked as completed
3. Admin runs `/reject <submission-id>` to reject
   - Submission is marked as rejected

## Commands

- `/help` - Show help message
- `/bounty <reward> <prompt> [--images] [--deadline YYYY-MM-DD]` - Create a new bounty (admin only)
- `/submit <bounty-id> <your submission>` - Submit an entry to a bounty
- `/approve <submission-id>` - Approve submission and send reward (admin only)
- `/reject <submission-id>` - Reject a submission (admin only)

## Architecture

```
User Action → Towns → Webhook → Bot Handler → Database → Bot Response
```

## File Structure

```
src/
  ├── index.ts          # Main bot logic
  ├── commands.ts       # Slash command definitions
  ├── db.ts             # Prisma client
  ├── types.ts          # TypeScript types
  ├── bounty.ts         # Bounty formatting utilities
  └── wallet.ts         # Smart wallet payout logic

prisma/
  └── schema.prisma     # Database schema
```

## Troubleshooting

### Bot not responding
- Check that bot is running: `curl http://localhost:5123/health`
- Verify webhook URL is configured in Towns
- Check bot logs for errors

### Payments failing
- Ensure bot has ETH in its smart wallet
- Check network (Base Sepolia for testnet)
- Verify recipient address is valid
- Check transaction logs

### Command not working
- Make sure you're an admin (for `/bounty`, `/approve`, `/reject`)
- Check command syntax (use `/help` for examples)
- Verify bot has reloaded after code changes

## Next Steps

- Add image attachment support for submissions
- Add bounty expiration handling
- Add submission limits per user
- Add bounty statistics
- Add admin dashboard
