import { makeTownsBot } from '@towns-protocol/bot'
import { Hono } from 'hono'
import { logger } from 'hono/logger'
import { hexToBytes } from 'viem/utils'
import commands from './commands'
import prisma from './db'
import { formatBountyCard, formatSubmissionPost, formatWinnerAnnouncement } from './bounty'
import { sendReward } from './wallet'
import { startWorkflow, getWorkflow, updateWorkflow, completeWorkflow, cancelWorkflow, setPendingBounty, getPendingBounty, removePendingBounty } from './workflow'

// Cache for ETH price to avoid too many API calls
let ethPriceCache: { price: number; timestamp: number } | null = null
const ETH_PRICE_CACHE_DURATION = 5 * 60 * 1000 // 5 minutes

/**
 * Get current ETH price in USD
 * Uses CoinGecko API with caching to avoid rate limits
 */
async function getEthPriceUsd(): Promise<number> {
    // Check cache first
    if (ethPriceCache && Date.now() - ethPriceCache.timestamp < ETH_PRICE_CACHE_DURATION) {
        return ethPriceCache.price
    }

    try {
        // Use CoinGecko free API
        const response = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=ethereum&vs_currencies=usd')
        const data = await response.json()
        
        if (data.ethereum && data.ethereum.usd) {
            const price = data.ethereum.usd
            ethPriceCache = { price, timestamp: Date.now() }
            console.log('Fetched ETH price:', price)
            return price
        }
        
        throw new Error('Invalid response from CoinGecko')
    } catch (error) {
        console.error('Error fetching ETH price:', error)
        
        // Fallback to cached price if available, or default to $3000
        if (ethPriceCache) {
            console.log('Using cached ETH price:', ethPriceCache.price)
            return ethPriceCache.price
        }
        
        console.warn('Using fallback ETH price: $3000')
        return 3000 // Fallback price
    }
}

/**
 * Convert ETH amount to USD and round up to next whole dollar (to cover fees)
 */
async function ethToUsdRoundedUp(ethAmount: number): Promise<number> {
    const ethPrice = await getEthPriceUsd()
    const usdAmount = ethAmount * ethPrice
    return Math.ceil(usdAmount) // Round up to next whole dollar
}

/**
 * Estimate gas fees in USD for sending rewards
 * Uses conservative estimate: 100,000 gas units per transaction
 */
async function estimateGasFeesUsd(winnerCount: number = 1): Promise<number> {
    try {
        // Conservative estimate: 100,000 gas per ERC-7821 execute call
        const estimatedGasPerTx = 100000n
        const totalGas = estimatedGasPerTx * BigInt(winnerCount)
        
        // Get current gas price (this would need bot.viem, but we can estimate)
        // For estimation purposes, use a typical gas price: 20 gwei
        const typicalGasPriceGwei = 20
        const gasPriceWei = BigInt(typicalGasPriceGwei) * BigInt(1e9)
        
        const totalGasCostWei = totalGas * gasPriceWei
        const totalGasCostEth = Number(totalGasCostWei) / 1e18
        
        const ethPrice = await getEthPriceUsd()
        const gasFeesUsd = totalGasCostEth * ethPrice
        
        return gasFeesUsd
    } catch (error) {
        // Fallback: estimate $0.50 per transaction
        return 0.50 * winnerCount
    }
}

// Validate environment variables
if (!process.env.APP_PRIVATE_DATA) {
    console.error('❌ Error: APP_PRIVATE_DATA environment variable is not set')
    console.error('   Please set it in your .env file')
    process.exit(1)
}

if (!process.env.JWT_SECRET) {
    console.error('❌ Error: JWT_SECRET environment variable is not set')
    console.error('   Please set it in your .env file')
    process.exit(1)
}

// Check for placeholder values
if (process.env.APP_PRIVATE_DATA.includes('your_app_private_data') || 
    process.env.APP_PRIVATE_DATA === 'your_app_private_data_here') {
    console.error('❌ Error: APP_PRIVATE_DATA still has placeholder value')
    console.error('   Your .env file contains: APP_PRIVATE_DATA=your_app_private_data_here')
    console.error('   You need to replace this with your actual bot credentials from Towns Protocol')
    console.error('   Get your credentials from: https://towns.com or your Towns Protocol dashboard')
    process.exit(1)
}

if (process.env.JWT_SECRET.includes('your_jwt_secret') || 
    process.env.JWT_SECRET === 'your_jwt_secret_here') {
    console.error('❌ Error: JWT_SECRET still has placeholder value')
    console.error('   Your .env file contains: JWT_SECRET=your_jwt_secret_here')
    console.error('   You need to replace this with your actual JWT secret from Towns Protocol')
    process.exit(1)
}

// Basic validation - let the bot framework handle detailed format validation
if (process.env.APP_PRIVATE_DATA.length < 10) {
    console.error('❌ Error: APP_PRIVATE_DATA appears to be too short')
    console.error('   Make sure you have the complete credentials from Towns Protocol')
    process.exit(1)
}

let bot: Awaited<ReturnType<typeof makeTownsBot>>
try {
    console.log('🤖 Initializing Towns bot...')
    bot = await makeTownsBot(process.env.APP_PRIVATE_DATA, process.env.JWT_SECRET, {
        commands,
    })
    console.log('✅ Bot initialized successfully!')
} catch (error) {
    console.error('❌ Failed to initialize bot:')
    console.error(error)
    
    // Provide helpful error messages based on error type
    if (error instanceof Error) {
        if (error.message.includes('premature EOF')) {
        console.error('\n💡 This usually means APP_PRIVATE_DATA is invalid or not properly base64 encoded')
        console.error('   Make sure your .env file has valid bot credentials from Towns Protocol')
        } else if (error.message.includes('UNIMPLEMENTED') || error.message.includes('404')) {
            console.error('\n💡 Connection Error: Unable to reach Towns Protocol network')
            console.error('   This could mean:')
            console.error('   1. The Towns Protocol network is temporarily unavailable')
            console.error('   2. Your APP_PRIVATE_DATA credentials are invalid or expired')
            console.error('   3. Network connectivity issues')
            console.error('   4. You may need to check your internet connection')
            console.error('\n   Try:')
            console.error('   - Verifying your APP_PRIVATE_DATA is correct and up-to-date')
            console.error('   - Checking your internet connection')
            console.error('   - Waiting a few minutes and trying again')
        } else if (error.message.includes('GetLastMiniblockHash')) {
            console.error('\n💡 Network Error: Cannot connect to Towns Protocol node')
            console.error('   The bot cannot reach the Towns Protocol network.')
            console.error('   This might be a temporary network issue or invalid credentials.')
        }
    }
    process.exit(1)
}

// Store bounty message IDs for reply detection
const bountyMessageMap = new Map<string, string>() // messageId -> bountyId

// Store submission message IDs for reaction detection
const submissionMessageMap = new Map<string, string>() // submissionMessageId -> submissionId

// Store notification message IDs for payout trigger
const notificationMessageMap = new Map<string, string>() // notificationMessageId -> bountyId

// Helper: Check if user is admin
async function isAdmin(handler: any, userId: string, spaceId: string): Promise<boolean> {
    return await handler.hasAdminPermission(userId, spaceId)
}

// Helper function to send a form step with text field
async function sendFormStep(
    handler: any,
    channelId: string,
    userId: string,
    step: string,
    stepNumber: number,
    totalSteps: number,
    title: string,
    label: string,
    placeholder: string
): Promise<string | undefined> {
    // Use textInput case for text fields (correct format for Towns)
    // Put the question/instruction in subtitle since text boxes are small
    const formPayload = {
        case: 'form',
        value: {
            id: `bounty-${step}-${userId}`,
            title: title,
            subtitle: placeholder, // Use placeholder as subtitle so it's fully visible
            components: [
                {
                    id: `${step}-field`,
                    component: {
                        case: 'textInput',
                        value: {
                            placeholder: placeholder,
                        },
                    },
                },
                {
                    id: `${step}-submit`,
                    component: {
                        case: 'button',
                        value: {
                            label: 'Submit',
                        },
                    },
                },
            ],
        },
    }
    
    console.log('Sending form payload:', JSON.stringify(formPayload, null, 2))
    
    const result = await handler.sendInteractionRequest(
        channelId,
        formPayload,
        hexToBytes(userId as `0x${string}`)
    )
    
    // Return the message ID if available
    return result?.eventId
}

// Helper function to send time selection form with buttons
async function sendTimeSelectionForm(
    handler: any,
    channelId: string,
    userId: string,
    stepNumber: number,
    totalSteps: number
): Promise<string | undefined> {
    const result = await handler.sendInteractionRequest(
        channelId,
        {
            case: 'form',
            value: {
                id: `bounty-time-${userId}`,
                title: `Step ${stepNumber} of ${totalSteps}: Deadline`,
                subtitle: 'Choose the deadline for submissions',
                components: [
                    {
                        id: 'time-5min',
                        component: {
                            case: 'button',
                            value: {
                                label: '5 minutes',
                            },
                        },
                    },
                    {
                        id: 'time-10min',
                        component: {
                            case: 'button',
                            value: {
                                label: '10 minutes',
                            },
                        },
                    },
                    {
                        id: 'time-30min',
                        component: {
                            case: 'button',
                            value: {
                                label: '30 minutes',
                            },
                        },
                    },
                    {
                        id: 'time-1hour',
                        component: {
                            case: 'button',
                            value: {
                                label: '1 hour',
                            },
                        },
                    },
                    {
                        id: 'time-5hour',
                        component: {
                            case: 'button',
                            value: {
                                label: '5 hours',
                            },
                        },
                    },
                    {
                        id: 'time-24hour',
                        component: {
                            case: 'button',
                            value: {
                                label: '24 hours',
                            },
                        },
                    },
                ],
            },
        },
        hexToBytes(userId as `0x${string}`)
    )
    
    // Return the message ID if available
    return result?.eventId
}

// /cancel command - Cancel active bounty creation workflow or end active bounty
bot.onSlashCommand('cancel', async (handler, event) => {
    try {
        const admin = await isAdmin(handler, event.userId, event.spaceId)
        if (!admin) {
            await handler.sendMessage(
                event.channelId,
                '❌ **Permission Denied**\n\nOnly admins can cancel bounty creation or end bounties.'
            )
            return
        }

        // First check if there's an active workflow to cancel
        const workflow = getWorkflow(event.userId)
        if (workflow) {
            cancelWorkflow(event.userId)
            await handler.sendMessage(
                event.channelId,
                '✅ **Bounty Creation Cancelled**\n\nYou can start a new one with \`/create\`.'
            )
            return
        }

        // If no workflow, check if there's an active bounty to end (exclude completed bounties)
        const activeBounty = await prisma.bounty.findFirst({
            where: {
                channelId: event.channelId,
                status: { in: ['open', 'closed'] }, // Can end open or closed (expired) bounties, but not completed ones
            },
            include: {
                submissions: true,
            },
            orderBy: {
                createdAt: 'desc',
            },
        })

        if (!activeBounty) {
            await handler.sendMessage(
                event.channelId,
                'ℹ️ No active bounty creation or active bounty to cancel/end.'
            )
            return
        }

        // Check if bounty is already completed (has winner or payout)
        if (activeBounty.status === 'completed' || activeBounty.winnerId || activeBounty.payoutTxHash) {
            await handler.sendMessage(
                event.channelId,
                'ℹ️ This bounty is already completed. No action needed.'
            )
            return
        }

        // Check if bounty is already closed (expired bounties are already closed)
        // Only send notification if we're actually changing status from 'open' to 'closed'
        const wasOpen = activeBounty.status === 'open'
        const submissionCount = activeBounty.submissions.length

        // Update bounty status to closed (only if not already closed)
        if (wasOpen) {
            await prisma.bounty.update({
                where: { id: activeBounty.id },
                data: { status: 'closed' },
            })

            // Only send notification if we're actually ending an open bounty
            const notification = `⏰ **Bounty Ended Early**

<@${activeBounty.createdBy}> The bounty has been ended ahead of schedule.

📊 **Submissions:**
• Total: ${submissionCount}
• Accepted: ${submissionCount}

👆 **To Select Winner(s):**

1️⃣ React with ✅ to your favorite submission(s) in this thread

2️⃣ Then react with 💸 to this message to send rewards`

            // Send notification in the bounty thread (where submissions are)
            const threadId = activeBounty.threadId || activeBounty.bountyMessageId
            let notificationMessage
            if (threadId) {
                notificationMessage = await handler.sendMessage(
                    activeBounty.channelId,
                    notification,
                    { threadId }
                )
            } else {
                // Fallback to channel if no thread ID
                notificationMessage = await handler.sendMessage(
                    activeBounty.channelId,
                    notification
                )
            }
            
            // Track notification message ID for payout trigger
            if (notificationMessage?.eventId) {
                notificationMessageMap.set(notificationMessage.eventId, activeBounty.id)
            }

            // Send confirmation as reply to the bounty message (in the thread)
            if (activeBounty.bountyMessageId) {
                await handler.sendMessage(
                    activeBounty.channelId,
                    '✅ **Bounty Ended**\n\nThe active bounty has been closed. Check this thread for submission details.',
                    { threadId: activeBounty.bountyMessageId }
                )
            }
        } else {
            // Bounty is already closed (expired), just confirm
            await handler.sendMessage(
                event.channelId,
                'ℹ️ This bounty is already closed. Check the bounty thread to select winners.'
            )
        }
    } catch (error) {
        console.error('Error in /cancel command:', error)
        await handler.sendMessage(
            event.channelId,
            '❌ **Error**\n\nAn error occurred. Please try again.'
        )
    }
})

// /create command - Start step-by-step bounty creation workflow (form-based)
bot.onSlashCommand('create', async (handler, event) => {
    try {
        // Check admin permission
        const admin = await isAdmin(handler, event.userId, event.spaceId)
        if (!admin) {
            await handler.sendMessage(
                event.channelId,
                '❌ **Permission Denied**\n\nOnly admins can create bounties.\n\nYou need admin permissions in this space.'
            )
        return
    }

        // Check if there's an active (open) bounty in this space (check by channelId since bounties are per-channel)
        // Only check for 'open' status - 'closed' bounties are waiting for admin action and shouldn't block new bounties
        const activeBounty = await prisma.bounty.findFirst({
            where: {
                channelId: event.channelId,
                status: 'open', // Only check for open bounties
            },
            orderBy: {
                createdAt: 'desc',
            },
        })

        if (activeBounty) {
            const deadlineText = activeBounty.submissionDeadline
                ? activeBounty.submissionDeadline.toLocaleString()
                : 'No deadline'
            
            await handler.sendMessage(
                event.channelId,
                `⚠️ **Active Bounty Exists**\n\nThere is already an active bounty in this space.\n\n**Current Bounty:**\n${activeBounty.prompt}\n\n**Deadline:** ${deadlineText}\n\nPlease wait for the current bounty to complete or use \`/cancel\` to end it early.`
            )
            return
        }

        // Check if user already has an active workflow
        const existingWorkflow = getWorkflow(event.userId)
        if (existingWorkflow) {
            await handler.sendMessage(
                event.channelId,
                '⚠️ **Bounty Creation Already in Progress**\n\nPlease complete your current bounty creation first.\n\nOr use \`/cancel\` to start over.'
            )
            return
        }

        // Start workflow and send first form
        startWorkflow(event.userId, event.channelId, event.spaceId, '')
        
        await handler.sendMessage(
            event.channelId,
            '📋 **Step 1 of 3: Description**\n\n✨ Let\'s create your bounty step by step!'
        )

        const formMessageId = await sendFormStep(
            handler,
            event.channelId,
            event.userId,
            'description',
            1,
            3,
            'Step 1 of 3: Description',
            'Bounty Description',
            'Describe what needs to be done for this bounty'
        )
        
        // Track form message ID for deletion
        if (formMessageId) {
            updateWorkflow(event.userId, { formMessageId })
        }
    } catch (error) {
        console.error('Error in /create command:', error)
        await handler.sendMessage(
            event.channelId,
            '❌ **Error**\n\nAn error occurred. Please try again.'
        )
    }
})

// Handle interaction responses (form submissions)
bot.onInteractionResponse(async (handler, event) => {
    await handleInteractionResponse(handler, event)
})

async function handleInteractionResponse(handler: any, event: any) {
    const { response } = event

    console.log('GOT INTERACTION RESPONSE', JSON.stringify(response, null, 2))

    // Check if it's a form response
    if (response.payload.content?.case !== 'form') {
        return
    }

    const formResponse = response.payload.content.value
    // Form ID might be in 'id' or 'requestId' field
    const formId = formResponse.id || formResponse.requestId

    // Check if this is a bounty creation form
    if (!formId || !formId.startsWith('bounty-')) {
        return
    }

    // Extract step from form ID (e.g., "bounty-bounty-userId" -> "bounty")
    const stepMatch = formId.match(/bounty-(\w+)-/)
    if (!stepMatch) {
        console.log('No step match for formId:', formId)
        return
    }

    const step = stepMatch[1]
    const workflow = getWorkflow(event.userId)

    if (!workflow) {
        await handler.sendMessage(
            event.channelId,
            '❌ No active bounty creation workflow found. Please start with /create'
        )
        return
    }

    // Handle time selection (button-based) separately
    if (step === 'time') {
        // Time step uses buttons, not text field
        let selectedTime: string | null = null
        
        for (const component of formResponse.components || []) {
            if (component.component?.case === 'button') {
                const buttonId = component.id
                console.log('Time button clicked:', buttonId)
                
                // Calculate deadline based on button selection
                let deadline: Date | null = null
                let timeLabel = ''
                
                switch (buttonId) {
                    case 'time-5min':
                        deadline = new Date(Date.now() + 5 * 60 * 1000)
                        timeLabel = '5 minutes'
                        break
                    case 'time-10min':
                        deadline = new Date(Date.now() + 10 * 60 * 1000)
                        timeLabel = '10 minutes'
                        break
                    case 'time-30min':
                        deadline = new Date(Date.now() + 30 * 60 * 1000)
                        timeLabel = '30 minutes'
                        break
                    case 'time-1hour':
                        deadline = new Date(Date.now() + 60 * 60 * 1000)
                        timeLabel = '1 hour'
                        break
                    case 'time-5hour':
                        deadline = new Date(Date.now() + 5 * 60 * 60 * 1000)
                        timeLabel = '5 hours'
                        break
                    case 'time-24hour':
                        deadline = new Date(Date.now() + 24 * 60 * 60 * 1000)
                        timeLabel = '24 hours'
                        break
                }
                
                if (timeLabel) {
                    // Delete the form message (use eventId from the interaction response)
                    try {
                        await handler.removeEvent(event.channelId, event.eventId)
                    } catch (error) {
                        console.error('Error deleting form message:', error)
                    }
                    
                    updateWorkflow(event.userId, {
                        step: 'complete',
                        data: { ...workflow.data, time: timeLabel },
                    })
                    
                    const completedWorkflow = getWorkflow(event.userId)
                    if (completedWorkflow) {
                        await showBountyConfirmation(handler, event, completedWorkflow, deadline)
                        completeWorkflow(event.userId)
                    }
                }
                return
            }
        }
        return
    }

    // Handle text field forms (description, reward)
    let answer: string | null = null
    let submitted = false

    const textFieldId = `${step}-field`

    // Check all components for textInput value and submit button
    for (const component of formResponse.components || []) {
        if (component.component?.case === 'textInput' && component.id === textFieldId) {
            // Read text input value - try multiple ways to extract value
            answer = component.component.value?.value || 
                     component.component.value?.text || 
                     component.value?.value || 
                     component.value?.text || ''
            console.log('Text input value found:', answer)
        } else if (component.component?.case === 'button') {
            if (component.id === `${step}-submit` || component.id?.endsWith('-submit')) {
                submitted = true
                console.log('Submit button clicked:', component.id)
            }
        }
    }

    if (!submitted) {
        console.log('Form not submitted (submit button not clicked)')
        return
    }

    if (!answer || answer.trim() === '') {
        await handler.sendMessage(
            event.channelId,
            '❌ Please provide an answer before submitting.'
        )
        return
    }

    // Delete the form message (use eventId from the interaction response)
    try {
        await handler.removeEvent(event.channelId, event.eventId)
    } catch (error) {
        console.error('Error deleting form message:', error)
    }

    // Process the workflow step with the form answer
    try {
        await processWorkflowStep(handler, event, workflow, answer, step)
            } catch (error) {
                console.error('Error processing workflow step:', error)
                await handler.sendMessage(
                    event.channelId,
                    '❌ **Error**\n\nAn error occurred. The workflow has been cancelled.'
                )
                cancelWorkflow(event.userId)
            }
}

// Handle messages in bounty threads - every message is a submission
bot.onMessage(async (handler, event) => {
    // Check if message is in a bounty thread
    if (event.threadId) {
        // Find bounty by threadId
        const bounty = await prisma.bounty.findFirst({
            where: {
                threadId: event.threadId,
                status: { in: ['open', 'closed'] }, // Allow submissions to closed bounties until admin picks winner
            },
        })

        if (bounty) {
            // Make sure this isn't the bot's own message
            if (event.userId === bot.botId) {
                return
            }

            // Check if this is already a submission message (avoid duplicates)
            const existingSubmission = await prisma.submission.findFirst({
                where: {
                    submissionMessageId: event.eventId,
                },
            })

            if (!existingSubmission) {
                // Silently create submission - no confirmation message
                await handleBountySubmission(handler, event, bounty.id)
            }
        }
    }
    
    // Also check if this is a direct reply to a bounty message (for backwards compatibility)
    if (event.replyId) {
        const bountyId = bountyMessageMap.get(event.replyId)
        if (bountyId) {
            // Check if already processed via threadId above
            const existingSubmission = await prisma.submission.findFirst({
                where: {
                    submissionMessageId: event.eventId,
                },
            })
            
            if (!existingSubmission) {
                await handleBountySubmission(handler, event, bountyId)
            }
        }
    }
})

// Handle bounty creation form submission (text-based)
async function handleBountyFormSubmission(handler: any, event: any, workflow: any) {
    try {
        const message = event.message.trim()
        
        // Parse the form response - look for the field labels and extract values
        const descriptionMatch = message.match(/\*\*Bounty Description:\*\*\s*(.+?)(?=\*\*Reward|$)/is)
        const rewardMatch = message.match(/\*\*Reward \(ETH\):\*\*\s*(.+?)(?=\*\*Deadline|$)/is)
        const deadlineMatch = message.match(/\*\*Deadline:\*\*\s*(.+?)(?=\*\*|$|---)/is)

        const description = descriptionMatch ? descriptionMatch[1].trim().replace(/^\[|\]$/g, '') : null
        const reward = rewardMatch ? rewardMatch[1].trim().replace(/^\[|\]$/g, '') : null
        const deadlineText = deadlineMatch ? deadlineMatch[1].trim().replace(/^\[|\]$/g, '').toLowerCase() : null

        // Validate all fields are filled
        if (!description || description === '[Describe what this bounty is about]' || description.length < 3) {
            await handler.sendMessage(
                event.channelId,
                '❌ Please fill in the **Description** field.',
                { replyId: event.eventId }
            )
            return
        }

        if (!reward || reward === '[Amount in ETH, e.g., 0.01]') {
            await handler.sendMessage(
                event.channelId,
                '❌ Please fill in the **Reward (ETH)** field with a valid amount.',
                { replyId: event.eventId }
            )
            return
        }

        // Validate reward amount
        const rewardNum = parseFloat(reward)
        if (isNaN(rewardNum) || rewardNum <= 0) {
            await handler.sendMessage(
                event.channelId,
                '❌ Invalid reward amount. Please enter a positive number (e.g., 0.01 for 0.01 ETH).',
                { replyId: event.eventId }
            )
            return
        }

        // Parse deadline
        let deadline: Date | null = null
        let timeLabel = ''
        
        if (deadlineText && deadlineText !== 'none' && deadlineText !== '[choose one: 5 minutes, 10 minutes, 30 minutes, 1 hour, 5 hours, 24 hours]') {
            if (deadlineText.includes('5 min')) {
                deadline = new Date(Date.now() + 5 * 60 * 1000)
                timeLabel = '5 minutes'
            } else if (deadlineText.includes('10 min')) {
                deadline = new Date(Date.now() + 10 * 60 * 1000)
                timeLabel = '10 minutes'
            } else if (deadlineText.includes('30 min')) {
                deadline = new Date(Date.now() + 30 * 60 * 1000)
                timeLabel = '30 minutes'
            } else if (deadlineText.includes('1 hour') || deadlineText.includes('1h')) {
                deadline = new Date(Date.now() + 60 * 60 * 1000)
                timeLabel = '1 hour'
            } else if (deadlineText.includes('5 hour') || deadlineText.includes('5h')) {
                deadline = new Date(Date.now() + 5 * 60 * 60 * 1000)
                timeLabel = '5 hours'
            } else if (deadlineText.includes('24 hour') || deadlineText.includes('24h')) {
                deadline = new Date(Date.now() + 24 * 60 * 60 * 1000)
                timeLabel = '24 hours'
            } else {
                await handler.sendMessage(
                    event.channelId,
                    '❌ Invalid deadline. Please use: 5 minutes, 10 minutes, 30 minutes, 1 hour, 5 hours, or 24 hours.',
                    { replyId: event.eventId }
                )
                return
            }
        } else {
            await handler.sendMessage(
                event.channelId,
                '❌ Please select a deadline option.',
                { replyId: event.eventId }
            )
            return
        }

        // Store the workflow data
        updateWorkflow(event.userId, {
            step: 'complete',
            data: {
                description,
                reward: rewardNum.toString(),
                time: timeLabel,
            },
        })

        // Show confirmation
        const completedWorkflow = getWorkflow(event.userId)
        if (completedWorkflow) {
            await showBountyConfirmation(handler, event, completedWorkflow, deadline)
            completeWorkflow(event.userId)
        }
    } catch (error) {
        console.error('Error parsing bounty form:', error)
        await handler.sendMessage(
            event.channelId,
            '❌ Error parsing your form. Please make sure all fields are filled in correctly.',
            { replyId: event.eventId }
        )
    }
}

// Process workflow step from form submission
async function processWorkflowStep(
    handler: any,
    event: any,
    workflow: any,
    answer: string,
    currentStep: string
) {
    const trimmedAnswer = answer.trim()

    if (!trimmedAnswer) {
        await handler.sendMessage(
            event.channelId,
            '❌ Please provide an answer before submitting.'
        )
        return
    }

    let nextStep: string | null = null
    let nextStepNumber: number = 0
    let nextTitle: string = ''
    let nextLabel: string = ''
    let nextPlaceholder: string = ''

    switch (currentStep) {
        case 'description':
            updateWorkflow(event.userId, {
                step: 'reward',
                data: { ...workflow.data, description: trimmedAnswer },
            })
            nextStep = 'reward'
            nextStepNumber = 2
            nextTitle = 'Step 2 of 4: Reward'
            nextLabel = 'Reward Amount (ETH)'
            nextPlaceholder = 'e.g., 0.01'
            break

        case 'reward':
            // Validate reward amount
            const rewardNum = parseFloat(trimmedAnswer)
            if (isNaN(rewardNum) || rewardNum <= 0) {
                await handler.sendMessage(
                    event.channelId,
                    '❌ **Invalid Reward Amount**\n\nPlease enter a positive number.\n\nExample: \`0.01\` for 0.01 ETH'
                )
                // Resend the reward form
                const formMessageId = await sendFormStep(
                    handler,
                    event.channelId,
                    event.userId,
                    'reward',
                    2,
                    4,
                    'Step 2 of 4: Reward',
                    'Reward Amount (ETH)',
                    'e.g., 0.01'
                )
                if (formMessageId) {
                    updateWorkflow(event.userId, { formMessageId })
                }
                return
            }

            updateWorkflow(event.userId, {
                step: 'winners',
                data: { ...workflow.data, reward: trimmedAnswer },
            })
            nextStep = 'winners'
            nextStepNumber = 3
            nextTitle = 'Step 3 of 4: Number of Winners'
            nextLabel = 'Number of Winners'
            nextPlaceholder = 'e.g., 1, 2, 3, etc.'
            break

        case 'winners':
            // Validate number of winners
            const winnersNum = parseInt(trimmedAnswer)
            if (isNaN(winnersNum) || winnersNum < 1 || winnersNum > 100) {
                await handler.sendMessage(
                    event.channelId,
                    '❌ **Invalid Number of Winners**\n\nPlease enter a number between 1 and 100.\n\nExample: \`3\` for 3 winners'
                )
                // Resend the winners form
                const formMessageId = await sendFormStep(
                    handler,
                    event.channelId,
                    event.userId,
                    'winners',
                    3,
                    4,
                    'Step 3 of 4: Number of Winners',
                    'Number of Winners',
                    'e.g., 1, 2, 3, etc.'
                )
                if (formMessageId) {
                    updateWorkflow(event.userId, { formMessageId })
                }
                return
            }

            updateWorkflow(event.userId, {
                step: 'time',
                data: { ...workflow.data, numberOfWinners: trimmedAnswer },
            })
            // Send time selection as regular message with buttons
            await handler.sendMessage(
                event.channelId,
                `✅ **Step 3 Completed!**\n\n📋 **Step 4 of 4: Deadline**\n\n⏰ Choose the deadline for submissions:`
            )
            const timeFormMessageId = await sendTimeSelectionForm(handler, event.channelId, event.userId, 4, 4)
            if (timeFormMessageId) {
                updateWorkflow(event.userId, { formMessageId: timeFormMessageId })
            }
            return

        case 'time':
            // This should not be reached via text input anymore
            // Time is handled via button selection
            return
    }

    // Send next step as regular message, then form
    if (nextStep) {
        // Send completion message first
        await handler.sendMessage(
            event.channelId,
            `✅ **Step ${nextStepNumber - 1} Completed!**\n\n📋 **${nextTitle}**\n\n${nextPlaceholder}`
        )

        // Then send the form for the next step
        const formMessageId = await sendFormStep(
            handler,
            event.channelId,
            event.userId,
            nextStep,
            nextStepNumber,
            4, // Total steps is now 4
            nextTitle,
            nextLabel,
            nextPlaceholder
        )
        
        // Track form message ID for deletion
        if (formMessageId) {
            updateWorkflow(event.userId, { formMessageId })
        }
    }
}

// Helper function to format deadline as "Today/Tomorrow, X minutes/hours from now"
function formatDeadline(deadline: Date): string {
        const now = new Date()
    const diffMs = deadline.getTime() - now.getTime()
    const diffMinutes = Math.floor(diffMs / (1000 * 60))
    const diffHours = Math.floor(diffMs / (1000 * 60 * 60))
    
    // Check if deadline is today or tomorrow
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
    const deadlineDate = new Date(deadline.getFullYear(), deadline.getMonth(), deadline.getDate())
    const isToday = deadlineDate.getTime() === today.getTime()
    const isTomorrow = deadlineDate.getTime() === today.getTime() + 24 * 60 * 60 * 1000
    
    let dayText = ''
    if (isToday) {
        dayText = 'Today'
    } else if (isTomorrow) {
        dayText = 'Tomorrow'
    } else {
        // Fallback to date if more than 2 days away
        return deadline.toLocaleDateString()
    }
    
    // Format time remaining
    let timeText = ''
    if (diffHours >= 1) {
        timeText = `${diffHours} hour${diffHours > 1 ? 's' : ''} from now`
    } else {
        timeText = `${diffMinutes} minute${diffMinutes > 1 ? 's' : ''} from now`
    }
    
    return `${dayText}, ${timeText}`
}

// Show bounty confirmation and instructions
async function showBountyConfirmation(handler: any, event: any, workflow: any, deadline: Date | null) {
    const { description, reward, numberOfWinners, time } = workflow.data

    const deadlineText = deadline ? formatDeadline(deadline) : ''
    const winnersText = numberOfWinners ? `${numberOfWinners} winner${parseInt(numberOfWinners) > 1 ? 's' : ''}` : '1 winner'

    // Convert reward to USD and round up to next whole dollar
    // The rounded-up amount covers both the reward and gas fees (handled in backend)
    const rewardEth = parseFloat(reward)
    const rewardUsd = await ethToUsdRoundedUp(rewardEth)
    const ethPrice = await getEthPriceUsd()

    const confirmation = `✅ **Bounty - Ready to Start!**

📝 **Description:**
${description}

💰 **Reward:**
${reward} ETH (≈ $${(rewardEth * ethPrice).toFixed(2)})

🏆 **Winners:**
${winnersText}

⏰ **Deadline:**
${deadlineText}

💳 **To Activate:** Tip me **$${rewardUsd} USD**`

    await handler.sendMessage(
        event.channelId,
        confirmation
    )

    // Store as pending bounty waiting for tip (include USD amount for validation)
    // Store under both userId and lowercase address for lookup flexibility
    const pendingWorkflow = { 
        ...workflow, 
        data: { 
            ...workflow.data, 
            time: deadline ? time : 'none',
            rewardUsd: rewardUsd.toString() // Store USD amount for tip validation
        } 
    }
    setPendingBounty(event.userId, pendingWorkflow)
    // Also store under lowercase address if userId is an address
    if (event.userId.startsWith('0x')) {
        setPendingBounty(event.userId.toLowerCase(), pendingWorkflow)
    }
}

// Handle bounty submission (reply to bounty message or message in thread)
// Submissions are tracked silently - no confirmation messages
async function handleBountySubmission(handler: any, event: any, bountyId: string) {
    try {
        const bounty = await prisma.bounty.findUnique({
            where: { id: bountyId },
        })

        // Allow submissions to open or closed bounties (closed = expired, waiting for admin to pick winner)
        if (!bounty || (bounty.status !== 'open' && bounty.status !== 'closed')) {
        return
    }

        if (bounty.submissionDeadline && new Date() > bounty.submissionDeadline) {
                await handler.sendMessage(
                    event.channelId,
                    '❌ **Deadline Passed**\n\nThis bounty has passed its deadline.',
                    { replyId: event.eventId }
                )
        return
    }

        const submission = await prisma.submission.create({
            data: {
                bountyId: bounty.id,
                text: event.message,
                submittedBy: event.userId,
                channelId: event.channelId,
                threadId: bounty.threadId || undefined,
                status: 'accepted', // Submissions are accepted by default
                submissionMessageId: event.eventId, // Store the original message ID for reaction detection
            },
        })

        // Store submission message ID for reaction detection (use original message, not bot's message)
        submissionMessageMap.set(event.eventId, submission.id)

        // Don't send any confirmation message - submissions are tracked silently
    } catch (error) {
        console.error('Error processing bounty submission:', error)
    }
}

// Handle tips - create bounty when admin tips the USD equivalent (rounded up)
bot.onTip(async (handler, event) => {
    // Log tip event for debugging
    console.log('Tip event received:', {
        receiverAddress: event.receiverAddress,
        senderAddress: event.senderAddress,
        botAppAddress: bot.appAddress,
        botBotId: bot.botId,
        amount: event.amount.toString(),
        currency: event.currency,
        userId: event.userId,
    })

    // Tips go to the app contract address (bot.appAddress), not bot.botId
    // Check if tip is to the bot's app contract (where funds go)
    const receiverLower = event.receiverAddress.toLowerCase()
    const appAddressLower = bot.appAddress.toLowerCase()
    const botIdLower = bot.botId.toLowerCase()

    if (receiverLower !== appAddressLower && receiverLower !== botIdLower) {
        console.log('Tip not to bot - ignoring')
        return
    }

    console.log('Tip is to bot - checking for pending bounty')

    // Find pending bounty for this sender
    // Try both userId and senderAddress (tip events might use different identifiers)
    let pendingBounty = getPendingBounty(event.userId)
    if (!pendingBounty && event.senderAddress) {
        pendingBounty = getPendingBounty(event.senderAddress.toLowerCase())
    }
    
    if (pendingBounty) {
        // Check if tip is in ETH or USD
        // ETH can be represented as:
        // - Zero address: 0x0000000000000000000000000000000000000000
        // - Native ETH address: 0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE
        const zeroAddress = '0x0000000000000000000000000000000000000000'
        const nativeEthAddress = '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE'
        const currencyLower = event.currency.toLowerCase()
        const isEth = currencyLower === zeroAddress.toLowerCase() || 
                     currencyLower === nativeEthAddress.toLowerCase()
        
        // Log raw amount for debugging
        const rawAmount = Number(event.amount)
        console.log('Tip amount calculation:', {
            rawAmount: rawAmount.toString(),
            currency: event.currency,
            isEth,
            rawAmountString: event.amount.toString(),
        })
        
        // Convert tip amount based on currency
        let tipUsdAmount: number
        if (isEth) {
            // ETH tip - convert to USD (ETH uses 18 decimals)
            const tipEth = rawAmount / 1e18
            const ethPrice = await getEthPriceUsd()
            tipUsdAmount = tipEth * ethPrice
            console.log(`ETH tip: ${tipEth} ETH × $${ethPrice} = $${tipUsdAmount.toFixed(2)}`)
        } else {
            // USD stablecoin tip
            // Check if amount looks like it's already in USD (small number) vs smallest units (large number)
            // If amount is < 1e12, it's likely already in USD (or cents)
            // If amount is >= 1e12, it's likely in smallest units (6 decimals for USDC/USDT)
            if (rawAmount < 1e12) {
                // Amount appears to already be in USD (or cents)
                // Check if it's in cents (multiply by 100) or dollars
                if (rawAmount < 1000) {
                    // Likely already in dollars
                    tipUsdAmount = rawAmount
                    console.log('USD tip (already in dollars):', tipUsdAmount)
                } else {
                    // Likely in cents, convert to dollars
                    tipUsdAmount = rawAmount / 100
                    console.log('USD tip (in cents, converted):', tipUsdAmount)
                }
            } else {
                // Amount is in smallest units (6 decimals for USDC/USDT)
                tipUsdAmount = rawAmount / 1e6
                console.log('USD tip (from smallest units):', tipUsdAmount)
            }
        }
        
        // Get expected USD amount (rounded up to whole dollar)
        const expectedUsd = parseFloat(pendingBounty.data.rewardUsd || '0')
        const tolerance = 0.50 // Allow $0.50 variance since we're using whole dollars
        
        console.log(`Tip received: $${tipUsdAmount.toFixed(2)} USD, Expected: $${expectedUsd} USD`)
        
        // Check if this is the activation tip (should match the USD amount rounded up)
        if (tipUsdAmount >= expectedUsd - tolerance && tipUsdAmount <= expectedUsd + tolerance) {
            try {
                const { description, reward, numberOfWinners, time } = pendingBounty.data
                
                // Parse deadline from time label (e.g., "5 minutes", "10 minutes", "1 hour", "24 hours")
                let deadline: Date | null = null
                if (time) {
                    const timeLower = time.toLowerCase()
                    if (timeLower.includes('5 min')) {
                        deadline = new Date(Date.now() + 5 * 60 * 1000)
                    } else if (timeLower.includes('10 min')) {
                        deadline = new Date(Date.now() + 10 * 60 * 1000)
                    } else if (timeLower.includes('30 min')) {
                        deadline = new Date(Date.now() + 30 * 60 * 1000)
                    } else if (timeLower.includes('1 hour') || timeLower.includes('1h')) {
                        deadline = new Date(Date.now() + 60 * 60 * 1000)
                    } else if (timeLower.includes('5 hour') || timeLower.includes('5h')) {
                        deadline = new Date(Date.now() + 5 * 60 * 60 * 1000)
                    } else if (timeLower.includes('24 hour') || timeLower.includes('24h')) {
                        deadline = new Date(Date.now() + 24 * 60 * 60 * 1000)
                    }
                }

                // Create bounty in database first to get the real ID
                const createdBounty = await prisma.bounty.create({
                    data: {
                        rewardAmount: reward || '0.01',
                        prompt: description || '',
                        allowImages: false,
                        numberOfWinners: numberOfWinners ? parseInt(numberOfWinners) : 1,
                        submissionDeadline: deadline,
                        channelId: pendingBounty.channelId,
                        bountyMessageId: '',
                        createdBy: event.userId,
                        status: 'open',
                    } as any, // Type assertion needed until Prisma client types refresh
                })

                // Format and post bounty card with the real ID
                const bountyMessage = formatBountyCard({
                    id: createdBounty.id,
                    rewardAmount: createdBounty.rewardAmount,
                    prompt: createdBounty.prompt,
                    allowImages: createdBounty.allowImages,
                    submissionDeadline: createdBounty.submissionDeadline,
                    status: createdBounty.status,
                    createdBy: createdBounty.createdBy,
                })
                const postedMessage = await handler.sendMessage(
                    pendingBounty.channelId,
                    `@channel ${bountyMessage}`
                )
                

                // Update bounty with message ID
                await prisma.bounty.update({
                    where: { id: createdBounty.id },
                    data: { bountyMessageId: postedMessage.eventId },
                })

                // Store message ID -> bounty ID mapping
                bountyMessageMap.set(postedMessage.eventId, createdBounty.id)

                // Create thread for submissions
                await handler.sendMessage(
                    pendingBounty.channelId,
                    '💬 Reply in this thread with your submission for the Bounty!',
                    { threadId: postedMessage.eventId }
                )

                // Update bounty with thread and message IDs
                await prisma.bounty.update({
                    where: { id: createdBounty.id },
                    data: {
                        threadId: postedMessage.eventId,
                        bountyMessageId: postedMessage.eventId,
                    },
                })

                // Remove pending bounty
                removePendingBounty(event.userId)

                // Don't send activation message - the bounty card itself shows it's activated
            } catch (error) {
                console.error('Error creating bounty from tip:', error)
                await handler.sendMessage(
                    event.channelId,
                    '❌ **Failed to Create Bounty**\n\nPlease try again with \`/create\`.'
                )
            }
        } else {
            // Tip amount doesn't match expected USD amount
            await handler.sendMessage(
                event.channelId,
                `❌ **Tip Amount Mismatch**\n\nTip received: **$${tipUsdAmount.toFixed(2)} USD**\n\nRequired: **$${expectedUsd} USD**\n\nPlease tip **$${expectedUsd} USD** to activate the bounty.`
            )
        }
    } else {
        // No pending bounty - just thank them for the tip
        console.log('No pending bounty found for user:', event.userId, 'or sender:', event.senderAddress)
        
        // Convert tip amount based on currency
        const zeroAddress = '0x0000000000000000000000000000000000000000'
        const nativeEthAddress = '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE'
        const currencyLower = event.currency.toLowerCase()
        const isEth = currencyLower === zeroAddress.toLowerCase() || 
                     currencyLower === nativeEthAddress.toLowerCase()
        const rawAmount = Number(event.amount)
        
        if (isEth) {
            const tipEth = rawAmount / 1e18
            const ethPrice = await getEthPriceUsd()
            const tipUsd = tipEth * ethPrice
            await handler.sendMessage(
                event.channelId,
                `💰 **Thank You for the Tip!**\n\n${tipEth.toFixed(4)} ETH ($${tipUsd.toFixed(2)})`
            )
        } else {
            // USD stablecoin - use same logic as above
            let tipUsd: number
            if (rawAmount < 1e12) {
                if (rawAmount < 1000) {
                    tipUsd = rawAmount
                } else {
                    tipUsd = rawAmount / 100
                }
            } else {
                tipUsd = rawAmount / 1e6
            }
            await handler.sendMessage(
                event.channelId,
                `💰 **Thank You for the Tip!**\n\n$${tipUsd.toFixed(2)} USD`
            )
        }
    }
})

// /help command
bot.onSlashCommand('help', async (handler, { channelId }) => {
    const helpText = `🤖 **Bounty Bot**

Bounty Bot is your number one tool to create chat bounties. Set up bounties with rewards, deadlines, and winners. Users submit by replying in the thread. When the deadline passes, approve submissions and I'll automatically split and send rewards to winners.

👑 **Admin Commands:**

✨ \`/create\`
Start creating a new bounty (step-by-step form)

🚫 \`/cancel\`
Cancel bounty creation in progress or end active bounty early`

    await handler.sendMessage(channelId, helpText)
})

// Note: Approval is handled via reactions (✅ emoji) - see bot.onReaction handler

const { jwtMiddleware, handler } = bot.start()

const app = new Hono()
app.use(logger())

// Towns webhook endpoint
app.post('/webhook', jwtMiddleware, handler)

// Health check endpoint
app.get('/health', (c) => {
    return c.json({ status: 'ok', bot: 'running' })
})

// Agent metadata
app.get('/.well-known/agent-metadata.json', async (c) => {
    return c.json(await bot.getIdentityMetadata())
})

// Bun will automatically start the server when we export the app
const port = parseInt(process.env.PORT || '5123', 10)

// Scheduled task: Check for expired bounties and close them
async function checkExpiredBounties() {
    try {
        const now = new Date()
        const expiredBounties = await prisma.bounty.findMany({
            where: {
                status: 'open',
                submissionDeadline: {
                    not: null,
                    lt: now,
                },
            },
            include: {
                submissions: true,
            },
        })

        for (const bounty of expiredBounties) {
            // Close the bounty
            await prisma.bounty.update({
                where: { id: bounty.id },
                data: { status: 'closed' },
            })

            // Count submissions
            const submissionCount = bounty.submissions.length

            // Notify admin (bounty creator) in the submissions thread
            const notification = `⏰ **Bounty Expired - Action Required**

<@${bounty.createdBy}> The bounty has reached its deadline and is now **CLOSED**.

📊 **Submissions:**
• Total: ${submissionCount}
• Accepted: ${submissionCount}

👆 **To Select Winner(s):**

1️⃣ React with ✅ to your favorite submission(s) in this thread

2️⃣ Then react with 💸 to this message to send rewards`

            // Send notification in the bounty thread (where submissions are)
            const threadId = bounty.threadId || bounty.bountyMessageId
            let notificationMessage
            if (threadId) {
                notificationMessage = await bot.sendMessage(
                    bounty.channelId,
                    notification,
                    { threadId }
                )
            } else {
                // Fallback to channel if no thread ID
                notificationMessage = await bot.sendMessage(
                    bounty.channelId,
                    notification
                )
            }
            
            // Track notification message ID for payout trigger
            if (notificationMessage?.eventId) {
                notificationMessageMap.set(notificationMessage.eventId, bounty.id)
            }
        }

        if (expiredBounties.length > 0) {
            console.log(`Closed ${expiredBounties.length} expired bounties`)
        }
    } catch (error) {
        console.error('Error checking expired bounties:', error)
    }
}

// Handle reactions - approve submission when admin reacts, or trigger payout with 💸
bot.onReaction(async (handler, event) => {
    try {
        // Check if this is a money reaction first
        const reactionLower = event.reaction.toLowerCase()
        const isMoneyReaction = reactionLower.includes('💸') || 
                               reactionLower.includes('money') || 
                               reactionLower.includes('dollar') ||
                               reactionLower.includes('cash') ||
                               reactionLower === 'money_with_wings' ||
                               reactionLower.includes('wings')
        
        // First check if this is a reaction to the notification message (💸 to trigger payout)
        let bountyId = notificationMessageMap.get(event.messageId)
        
        // If not in map but it's a money reaction, try to find the bounty by looking for closed bounties
        // in this channel (notification messages are sent in closed bounty threads)
        if (!bountyId && isMoneyReaction) {
            const closedBounties = await prisma.bounty.findMany({
                where: {
                    channelId: event.channelId,
                    status: 'closed',
                },
                orderBy: {
                    updatedAt: 'desc',
                },
                take: 1,
            })
            
            if (closedBounties.length > 0) {
                bountyId = closedBounties[0].id
                notificationMessageMap.set(event.messageId, bountyId)
            }
        }
        
        if (bountyId) {
            if (isMoneyReaction) {
                // Check if user is admin
                const isAdminUser = await handler.hasAdminPermission(event.userId, event.spaceId)
                if (!isAdminUser) {
                    return
                }
                
                // Get the bounty to check numberOfWinners
                const bounty = await prisma.bounty.findUnique({
                    where: { id: bountyId },
                }) as any // Type assertion needed until Prisma client types refresh
                
                if (!bounty) {
                    return
                }
                
                // Get all submissions for this bounty
                const allSubmissions = await prisma.submission.findMany({
                    where: {
                        bountyId: bountyId,
                    },
                    include: { bounty: true },
                })
                
                // Get all approved submissions for this bounty (two-step process: approve first, then pay)
                const approvedSubmissions = allSubmissions.filter(s => s.status === 'approved')
                
                if (approvedSubmissions.length === 0) {
                    const acceptedCount = allSubmissions.filter(s => s.status === 'accepted').length
                    await handler.sendMessage(
                        event.channelId,
                        `ℹ️ No approved submissions found.\n\nFound ${allSubmissions.length} total submission(s) (${acceptedCount} accepted, ${approvedSubmissions.length} approved).\n\nPlease react with ✅ to the submission(s) you want to approve first, then react with 💸 to send rewards.`,
                        { threadId: event.messageId }
                    )
                    return
                }
                
                // Limit to the number of winners specified in the bounty
                const submissionsToPay = approvedSubmissions.slice(0, bounty.numberOfWinners)
                
                if (approvedSubmissions.length > bounty.numberOfWinners) {
                    await handler.sendMessage(
                        event.channelId,
                        `ℹ️ **Multiple Winners Selected**\n\nYou approved ${approvedSubmissions.length} submission(s), but this bounty allows ${bounty.numberOfWinners} winner(s).\n\nPaying out the first ${bounty.numberOfWinners} approved submission(s).`,
                        { threadId: event.messageId }
                    )
                }
                
                // Calculate split reward amount (divide total reward equally among winners)
                const totalReward = parseFloat(bounty.rewardAmount)
                const winnerCount = submissionsToPay.length
                const rewardPerWinner = totalReward / winnerCount
                const rewardPerWinnerString = rewardPerWinner.toFixed(8) // Use 8 decimal places for precision
                
                console.log('Starting payout process for', submissionsToPay.length, 'submissions (out of', approvedSubmissions.length, 'approved)')
                console.log('Reward split:', {
                    totalReward: bounty.rewardAmount,
                    winnerCount: winnerCount,
                    rewardPerWinner: rewardPerWinnerString
                })
                
                // Send rewards to selected submissions (limited by numberOfWinners, split equally)
                const results = []
                for (const submission of submissionsToPay) {
                    try {
                        console.log('Sending reward to:', submission.submittedBy, 'Amount:', rewardPerWinnerString, 'ETH (split from', bounty.rewardAmount, 'ETH)')
                        const txHash = await sendReward(
                            bot as any, // Type assertion needed due to SDK type inference limitations
                            submission.submittedBy as `0x${string}`,
                            rewardPerWinnerString
                        )
                        
                        results.push({ submission, txHash, success: true })
                        
                        // Update bounty with payout info (use first submission's data)
                        if (results.length === 1) {
                            await prisma.bounty.update({
                                where: { id: bountyId },
                                data: {
                                    status: 'completed',
                                    winnerId: submission.submittedBy,
                                    winnerSubmissionId: submission.id,
                                    payoutTxHash: txHash,
                                },
                            })
                        }
                        
                        const announcement = formatWinnerAnnouncement({
                            ...submission.bounty,
                            winnerId: submission.submittedBy,
                            payoutTxHash: txHash,
                            rewardAmount: rewardPerWinnerString, // Use split amount for announcement
                        })
                        
                        await handler.sendMessage(
                            event.channelId,
                            announcement,
                            { threadId: submission.threadId || undefined }
                        )
                    } catch (error) {
                        console.error('Error sending reward to', submission.submittedBy, ':', error)
                        const errorMessage = error instanceof Error ? error.message : String(error)
                        
                        // Check if it's an insufficient balance error
                        if (errorMessage.includes('Insufficient balance') || errorMessage.includes('gas required exceeds allowance')) {
                            await handler.sendMessage(
                                event.channelId,
                                `❌ **Insufficient Funds for Payout**\n\nCannot send reward to <@${submission.submittedBy}>.\n\n${errorMessage}\n\n**Solution:** The rounded-up tip amount should cover gas fees. Please ensure the bot wallet (${bot.appAddress}) has sufficient ETH balance for rewards + gas fees.`,
                                { threadId: submission.threadId || undefined }
                            )
                        }
                        
                        results.push({ submission, success: false, error })
                    }
                }
                
                // Report results
                const successCount = results.filter(r => r.success).length
                const failCount = results.filter(r => !r.success).length
                
                if (failCount > 0) {
                    await handler.sendMessage(
                        event.channelId,
                        `⚠️ **Payout Results**\n\n✅ Sent rewards to ${successCount} winner(s) (${rewardPerWinnerString} ETH each)\n❌ Failed to send to ${failCount} winner(s)\n\n**Total Reward:** ${bounty.rewardAmount} ETH split among ${winnerCount} winner(s)\n\nCheck individual messages for details.`,
                        { threadId: event.messageId }
                    )
                } else {
                    await handler.sendMessage(
                        event.channelId,
                        `✅ **All Rewards Sent!**\n\nSuccessfully sent ${rewardPerWinnerString} ETH to ${successCount} winner(s).\n\n**Total Reward:** ${bounty.rewardAmount} ETH split equally among ${winnerCount} winner(s)`,
                        { threadId: event.messageId }
                    )
                }
                
                return
            }
        }
        
        // Check if this is a reaction to a submission message
        const submissionId = submissionMessageMap.get(event.messageId)
        
        if (!submissionId) {
            // Try to find submission by messageId in database (in case map is missing)
            let submissionByMessage = await prisma.submission.findFirst({
                where: {
                    submissionMessageId: event.messageId,
                },
                include: { bounty: true },
            })
            
            // If not found, try to find by threadId
            if (!submissionByMessage) {
                // Find bounties in this channel
                const bountiesInChannel = await prisma.bounty.findMany({
                    where: {
                        channelId: event.channelId,
                        status: { in: ['open', 'closed'] },
                    },
                })
                
                for (const b of bountiesInChannel) {
                    if (b.threadId === event.messageId || b.bountyMessageId === event.messageId) {
                        submissionByMessage = await prisma.submission.findFirst({
                            where: {
                                bountyId: b.id,
                                status: { in: ['pending', 'accepted'] },
                            },
                            include: { bounty: true },
                            orderBy: {
                                createdAt: 'desc',
                            },
                        })
                        if (submissionByMessage) break
                    }
                }
                
                // If still not found, get the most recent pending submission in the channel
                if (!submissionByMessage) {
                    submissionByMessage = await prisma.submission.findFirst({
                        where: {
                            channelId: event.channelId,
                            status: { in: ['pending', 'accepted'] },
                        },
                        include: { bounty: true },
                        orderBy: {
                            createdAt: 'desc',
                        },
                    })
                }
            }
            
            if (submissionByMessage) {
                const submission = submissionByMessage
                
                if (submission.bounty.status !== 'open' && submission.bounty.status !== 'closed') {
                    return
                }

                const isAdminUser = await handler.hasAdminPermission(event.userId, event.spaceId)
                if (!isAdminUser) {
                    return
                }

                if (submission.status === 'approved') {
                    return
                }

                const positiveReactions = ['✅', '👍', 'thumbsup', 'white_check_mark', 'check']
                const isPositive = positiveReactions.some(r => 
                    reactionLower.includes(r.toLowerCase())
                )

                if (!isPositive) {
                    return
                }

                await prisma.submission.update({
                    where: { id: submission.id },
                    data: { status: 'approved' },
                })

                await handler.sendMessage(
                    event.channelId,
                    `✅ **Submission Approved**\n\nSubmission from <@${submission.submittedBy}> has been marked as approved.\n\nReact with 💸 to the notification message to send rewards to all approved submissions.`,
                    { threadId: submission.threadId || undefined }
                )
                
                return
            }
            
            return
        }

        // Get the submission
        const submission = await prisma.submission.findUnique({
            where: { id: submissionId },
            include: { bounty: true },
        })

        if (!submission) {
            return
        }

        // Check if bounty is closed (expired) or open
        if (submission.bounty.status !== 'open' && submission.bounty.status !== 'closed') {
            return // Bounty already completed
        }

        // Check if user is admin
        const isAdminUser = await handler.hasAdminPermission(event.userId, event.spaceId)
        if (!isAdminUser) {
            return // Only admins can approve via reaction
        }

        // Check if submission is already approved
        if (submission.status === 'approved') {
            return // Already approved
        }

        // Only react to positive reactions (✅, 👍, etc.)
        const positiveReactions = ['✅', '👍', 'thumbsup', 'white_check_mark', 'check']
        const isPositive = positiveReactions.some(r => 
            reactionLower.includes(r.toLowerCase())
        )

        if (!isPositive) {
            return // Not a positive reaction
        }

        // Approve the submission (but don't send reward yet - wait for 💸 on notification)
        await prisma.submission.update({
            where: { id: submission.id },
            data: { status: 'approved' },
        })

        await handler.sendMessage(
            event.channelId,
            `✅ **Submission Approved**\n\nSubmission from <@${submission.submittedBy}> has been marked as approved.\n\nReact with 💸 to the notification message to send rewards to all approved submissions.`,
            { threadId: submission.threadId || undefined }
        )
    } catch (error) {
        console.error('Error handling reaction:', error)
    }
})

// Type declaration for global initialization flag
declare global {
    var __bountyBotInitialized: boolean | undefined
}

// Only log once (not on hot reload)
if (!globalThis.__bountyBotInitialized) {
console.log(`🚀 Bot server running locally at http://localhost:${port}`)
console.log(`📡 Webhook endpoint: http://localhost:${port}/webhook`)
console.log(`🔍 Health check: http://localhost:${port}/health`)

    // Start checking for expired bounties every 5 minutes
    setInterval(checkExpiredBounties, 5 * 60 * 1000)
    
    // Also check immediately on startup
    checkExpiredBounties()
    
    globalThis.__bountyBotInitialized = true
}

export default {
    port,
    fetch: app.fetch,
}
