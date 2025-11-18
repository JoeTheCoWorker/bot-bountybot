import prisma from './db'
import { BountyConfig, SubmissionData } from './types'
import type { BotHandler } from '@towns-protocol/bot'

/**
 * Create a bounty card message with Submit Entry instructions
 */
export function formatBountyCard(bounty: {
    id: string
    rewardAmount: string
    prompt: string
    allowImages: boolean
    submissionDeadline?: Date | null
    status: string
    createdBy: string
}) {
    const deadlineText = bounty.submissionDeadline
        ? `⏰ **Deadline:** ${bounty.submissionDeadline.toLocaleString()}`
        : ''
    
    const statusEmoji = bounty.status === 'open' ? '🎉' : bounty.status === 'closed' ? '🔴' : '✅'
    const statusTitle = bounty.status === 'open' ? 'Bounty Activated!' : bounty.status === 'closed' ? 'Bounty' : 'Bounty'
    
    return `${statusEmoji} **${statusTitle}**

💰 **Reward:** ${bounty.rewardAmount} ETH

📝 **Description:** ${bounty.prompt}

${deadlineText ? `${deadlineText}\n` : ''}**Status:** ${bounty.status.toUpperCase()}

**To submit:** Reply in the thread 🧵`
}

/**
 * Create a submission post in the thread
 */
export function formatSubmissionPost(submission: {
    id: string
    text: string
    imageUrl?: string | null
    submittedBy: string
    status: string
    createdAt: Date
}) {
    const imageSection = submission.imageUrl
        ? `\n\n📷 [View Image](${submission.imageUrl})`
        : ''
    
    const statusBadge = submission.status === 'approved' ? '✅ APPROVED' 
        : submission.status === 'rejected' ? '❌ REJECTED'
        : '✅ ACCEPTED'
    
    return `${statusBadge} **Submission**

**From:** <@${submission.submittedBy}>
**Submitted:** ${submission.createdAt.toLocaleString()}

${submission.text}${imageSection}`
}

/**
 * Format winner announcement
 */
export function formatWinnerAnnouncement(bounty: {
    id: string
    rewardAmount: string
    prompt: string
    winnerId: string | null
    payoutTxHash: string | null
}) {
    return `🎉 **Bounty Completed!**

**Bounty:** ${bounty.prompt}
**Winner:** <@${bounty.winnerId}>
**Reward:** ${bounty.rewardAmount} ETH${bounty.payoutTxHash ? `\n**Transaction:** ${bounty.payoutTxHash}` : ''}

Congratulations! The reward has been sent automatically. 🚀`
}
