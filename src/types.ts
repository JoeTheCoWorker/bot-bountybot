export interface BountyConfig {
    rewardAmount: string // ETH amount
    prompt: string
    allowImages: boolean
    submissionDeadline?: Date
}

export interface SubmissionData {
    text: string
    imageUrl?: string
}

