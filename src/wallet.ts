import { parseEther, type Address, formatEther } from 'viem'
import { execute } from 'viem/experimental/erc7821'
import { waitForTransactionReceipt, getBalance } from 'viem/actions'
import type { Bot } from '@towns-protocol/bot'

/**
 * Send ETH payment to a winner using the bot's smart wallet
 * The rounded-up tip amount should cover both the reward and gas fees
 */
export async function sendReward(
    bot: Bot,
    recipient: Address,
    amountEth: string
): Promise<string> {
    const amount = parseEther(amountEth)
    
    // Check wallet balance before sending
    const balance = await getBalance(bot.viem, {
        address: bot.appAddress,
    })
    
    // Estimate gas for the transaction (rough estimate: 21000 base + overhead)
    // ERC-7821 execute calls typically use more gas, so we estimate conservatively
    const estimatedGas = 100000n // Conservative estimate for ERC-7821 execute
    const gasPrice = await bot.viem.getGasPrice()
    const estimatedGasCost = estimatedGas * gasPrice
    
    // Total needed: reward amount + gas fees
    const totalNeeded = amount + estimatedGasCost
    
    console.log('Wallet balance check:', {
        balance: formatEther(balance),
        rewardAmount: amountEth,
        estimatedGasCost: formatEther(estimatedGasCost),
        totalNeeded: formatEther(totalNeeded),
        hasEnough: balance >= totalNeeded
    })
    
    if (balance < totalNeeded) {
        const shortfall = totalNeeded - balance
        throw new Error(
            `Insufficient balance in bot wallet. ` +
            `Need ${formatEther(totalNeeded)} ETH (${amountEth} ETH reward + ${formatEther(estimatedGasCost)} ETH gas), ` +
            `but only have ${formatEther(balance)} ETH. ` +
            `Shortfall: ${formatEther(shortfall)} ETH. ` +
            `The rounded-up tip amount should cover this - please ensure the bot wallet has sufficient funds.`
        )
    }
    
    // Use ERC-7821 execute for sending ETH
    // Simple ETH transfer - just to and value
    // Gas fees are automatically deducted from bot.appAddress balance
    const hash = await execute(bot.viem, {
        address: bot.appAddress,
        account: bot.viem.account,
        calls: [{
            to: recipient,
            value: amount,
        }],
    })
    
    // Wait for transaction confirmation
    await waitForTransactionReceipt(bot.viem, { hash })
    
    // Log final balance after transaction
    const finalBalance = await getBalance(bot.viem, {
        address: bot.appAddress,
    })
    console.log('Transaction completed:', {
        txHash: hash,
        finalBalance: formatEther(finalBalance),
        balanceChange: formatEther(balance - finalBalance)
    })
    
    return hash
}

