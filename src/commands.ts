import type { PlainMessage, SlashCommand } from '@towns-protocol/proto'

const commands = [
    {
        name: 'help',
        description: 'Show help message',
    },
    {
        name: 'create',
        description: 'Create a new bounty (admin only)',
    },
    {
        name: 'cancel',
        description: 'Cancel bounty creation in progress (admin only)',
    },
] as const satisfies PlainMessage<SlashCommand>[]

export default commands
