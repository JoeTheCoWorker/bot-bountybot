-- CreateTable
CREATE TABLE "Bounty" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "rewardAmount" TEXT NOT NULL,
    "prompt" TEXT NOT NULL,
    "allowImages" BOOLEAN NOT NULL DEFAULT false,
    "numberOfWinners" INTEGER NOT NULL DEFAULT 1,
    "submissionDeadline" DATETIME,
    "channelId" TEXT NOT NULL,
    "threadId" TEXT,
    "bountyMessageId" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "winnerId" TEXT,
    "winnerSubmissionId" TEXT,
    "payoutTxHash" TEXT
);

-- CreateTable
CREATE TABLE "Submission" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "bountyId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "imageUrl" TEXT,
    "submittedBy" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "threadId" TEXT,
    "submissionMessageId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    CONSTRAINT "Submission_bountyId_fkey" FOREIGN KEY ("bountyId") REFERENCES "Bounty" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "Bounty_channelId_idx" ON "Bounty"("channelId");

-- CreateIndex
CREATE INDEX "Bounty_status_idx" ON "Bounty"("status");

-- CreateIndex
CREATE INDEX "Bounty_createdBy_idx" ON "Bounty"("createdBy");

-- CreateIndex
CREATE INDEX "Submission_bountyId_idx" ON "Submission"("bountyId");

-- CreateIndex
CREATE INDEX "Submission_submittedBy_idx" ON "Submission"("submittedBy");

-- CreateIndex
CREATE INDEX "Submission_status_idx" ON "Submission"("status");
