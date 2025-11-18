# Bounty Bot for Towns Protocol

A text-based bounty management bot that lets admins create bounties and automatically reward winners with ETH. Everything works through simple slash commands, interactive forms, and reactions - no external APIs needed!

## Features

- ✅ **Step-by-Step Creation** - Interactive form workflow for admins (`/create`)
- ✅ **Thread-Based Submissions** - Users reply in threads to submit entries
- ✅ **Reaction-Based Approval** - Admins react with ✅ to approve, then 💸 to pay
- ✅ **Automatic Payouts** - ETH rewards sent automatically via smart wallet
- ✅ **One Bounty Per Channel** - Only one active bounty at a time
- ✅ **Automatic Expiration** - Bounties close automatically when deadline passes
- ✅ **No External APIs** - Everything works natively in Towns

## Quick Start

### Prerequisites

- Bun runtime
- Towns bot credentials (`APP_PRIVATE_DATA` and `JWT_SECRET`)
- Bot smart wallet funded with ETH for payouts and gas

### Installation

1. **Install dependencies:**
   ```bash
   bun install
   ```

2. **Set up environment:**
   ```bash
   cp .env.sample .env
   # Edit .env with your bot credentials
   ```

3. **Initialize database:**
   ```bash
   bunx prisma db push
   ```

4. **Start the bot:**
   ```bash
   bun run dev
   ```

5. **Set up webhook:**
   - Use ngrok: `ngrok http 5123`
   - Configure webhook URL in Towns: `https://your-ngrok-url.ngrok-free.app/webhook`

## Usage

### Creating a Bounty (Admin Only)

Use the `/create` command to start a step-by-step interactive form:

**Step 1: Description**
- Enter what needs to be done for this bounty

**Step 2: Reward**
- Enter the ETH reward amount (e.g., `0.01`)

**Step 3: Deadline**
- Choose from: 5 minutes, 10 minutes, 30 minutes, 1 hour, 5 hours, or 24 hours

After completing all steps, the bot will show a confirmation with the bounty details and ask you to **tip the USD equivalent (rounded up)** to activate the bounty.

**Example:**
```
Admin: /create
Bot: [Shows form for Step 1: Description]
Admin: [Fills form: "Create a logo design"]
Bot: [Deletes form, shows: "✅ Step 1 Completed! Step 2: Reward"]
Bot: [Shows form for Step 2: Reward]
Admin: [Fills form: "0.1"]
Bot: [Deletes form, shows: "✅ Step 2 Completed! Step 3: Deadline"]
Bot: [Shows form with deadline buttons]
Admin: [Clicks "24 hours"]
Bot: [Shows confirmation, asks for tip]
Admin: [Tips $XXX USD]
Bot: [Posts bounty card, creates thread]
```

### Submitting to a Bounty

Users simply **reply in the bounty thread** with their submission. Every message in the thread counts as a submission - no commands needed!

The bot tracks all messages in the thread silently (no confirmation messages).

### Approving Winners (Admin Only)

When a bounty expires or is ended early with `/cancel`:

1. **Bot notifies admin** in the thread with submission count
2. **Admin reacts with ✅** to favorite submission(s) in the thread
3. **Admin reacts with 💸** to the notification message to send rewards

The bot will automatically:
- Send ETH rewards to all approved winners
- Post winner announcements
- Mark bounty as completed

### Ending Bounties Early

Use `/cancel` to:
- Cancel an in-progress bounty creation workflow
- End an active bounty early (if no workflow is active)

When ending a bounty early, the bot will notify you in the thread to select winners.

## Commands Reference

| Command | Description | Who Can Use |
|---------|-------------|-------------|
| `/create` | Start creating a new bounty (step-by-step form) | Admins only |
| `/cancel` | Cancel bounty creation OR end active bounty early | Admins only |
| `/help` | Show available commands | Everyone |

## How It Works

1. **Admin uses `/create`** - Step-by-step interactive form workflow
2. **Admin completes forms** - Description, reward, deadline
3. **Admin tips bot** - USD equivalent of reward amount (rounded up) to activate
4. **Bounty card posted** - Shows reward, description, deadline, status
5. **Thread created** - For organizing submissions
6. **Users submit** - By replying in the thread (every message counts)
7. **Bounty expires** - Bot automatically closes and notifies admin in thread
8. **Admin approves** - React with ✅ to submission messages
9. **Admin triggers payout** - React with 💸 to notification message
10. **Winners get paid** - ETH sent automatically to all approved winners

## Architecture

- **Database**: SQLite with Prisma ORM
- **Smart Wallet**: Bot's own wallet for automatic payouts
- **Threads**: Automatic thread creation for submission organization
- **Forms**: Interactive forms for step-by-step bounty creation
- **Reactions**: Reaction-based approval (✅) and payout trigger (💸)
- **ETH-to-USD**: Automatic conversion for tip activation

## File Structure

```
src/
  ├── index.ts          # Main bot logic and handlers
  ├── commands.ts       # Slash command definitions
  ├── db.ts             # Prisma database client
  ├── types.ts          # TypeScript type definitions
  ├── bounty.ts         # Bounty formatting utilities
  ├── wallet.ts         # Smart wallet payout logic
  └── workflow.ts       # Multi-step workflow state management

prisma/
  └── schema.prisma     # Database schema (bounties, submissions)
```

## Environment Variables

```env
# Required
APP_PRIVATE_DATA=<your_bot_credentials>
JWT_SECRET=<your_jwt_secret>

# Optional
PORT=5123
DATABASE_URL="file:./dev.db"
```

## Development

```bash
# Development with hot reload
bun run dev

# Build
bun run build

# Type check
bun run typecheck

# Lint
bun run lint
```

## Troubleshooting

### Bot not responding
- Check bot is running: `curl http://localhost:5123/health`
- Verify webhook URL is configured in Towns
- Check bot logs for errors

### Can't create bounty
- Verify you have admin permissions
- Check if there's already an active `open` bounty (use `/cancel` to end it)
- Ensure bot has reloaded after code changes

### Payments failing
- Ensure bot's smart wallet has ETH for gas fees
- Check network configuration
- Verify recipient address format
- Check transaction logs in bot console

### Form not appearing
- Check bot logs for form payload errors
- Verify user has proper permissions
- Ensure bot is running and webhook is configured

## License

MIT
