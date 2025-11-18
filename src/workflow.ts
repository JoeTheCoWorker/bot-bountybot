// Workflow state management for multi-step bounty creation

export interface BountyWorkflow {
    userId: string
    channelId: string
    spaceId: string
    step: 'description' | 'reward' | 'winners' | 'time' | 'complete'
    data: {
        description?: string
        reward?: string
        rewardUsd?: string // USD amount (rounded up) for tip validation
        numberOfWinners?: string // Number of winners (as string from form input)
        time?: string
    }
    lastMessageId?: string // Bot's last message ID for reply tracking
    formMessageId?: string // Form message ID to delete after submission
    createdAt: Date
}

// In-memory store for active workflows
// In production, you might want to use database for persistence
const activeWorkflows = new Map<string, BountyWorkflow>()

// Store pending bounties waiting for tip activation
// Key: userId, Value: workflow data ready to create bounty
const pendingBounties = new Map<string, BountyWorkflow>()

export function startWorkflow(userId: string, channelId: string, spaceId: string, messageId: string): BountyWorkflow {
    const workflow: BountyWorkflow = {
        userId,
        channelId,
        spaceId,
        step: 'description',
        data: {},
        lastMessageId: messageId,
        createdAt: new Date(),
    }
    activeWorkflows.set(userId, workflow)
    return workflow
}

export function getWorkflow(userId: string): BountyWorkflow | undefined {
    return activeWorkflows.get(userId)
}

export function updateWorkflow(userId: string, updates: Partial<BountyWorkflow>): BountyWorkflow | undefined {
    const workflow = activeWorkflows.get(userId)
    if (!workflow) return undefined

    const updated = { ...workflow, ...updates }
    activeWorkflows.set(userId, updated)
    return updated
}

export function completeWorkflow(userId: string): BountyWorkflow | undefined {
    const workflow = activeWorkflows.get(userId)
    if (workflow) {
        activeWorkflows.delete(userId)
    }
    return workflow
}

export function cancelWorkflow(userId: string): void {
    activeWorkflows.delete(userId)
    pendingBounties.delete(userId)
}

export function setPendingBounty(userId: string, workflow: BountyWorkflow): void {
    pendingBounties.set(userId, workflow)
}

export function getPendingBounty(userId: string): BountyWorkflow | undefined {
    return pendingBounties.get(userId)
}

export function removePendingBounty(userId: string): BountyWorkflow | undefined {
    const workflow = pendingBounties.get(userId)
    if (workflow) {
        pendingBounties.delete(userId)
    }
    return workflow
}

// Clean up old workflows (older than 1 hour)
export function cleanupOldWorkflows(): void {
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000)
    for (const [userId, workflow] of activeWorkflows.entries()) {
        if (workflow.createdAt < oneHourAgo) {
            activeWorkflows.delete(userId)
        }
    }
}

// Run cleanup every 10 minutes
setInterval(cleanupOldWorkflows, 10 * 60 * 1000)

