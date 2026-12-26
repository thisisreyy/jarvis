import type { ConversationMemoryService, ConversationTurn } from './ConversationMemoryService';

/** With the two context turns this fills, and must not exceed, the server's MAX_HISTORY_TURNS. */
const RECENT_EXCHANGES = 6;

/**
 * What the model is told before each message: the moment and durable facts as
 * one leading exchange, then recent dialogue as real turns.
 */
export function buildHistory(memory: ConversationMemoryService, now = new Date()): ConversationTurn[] {
  const moment = now.toLocaleString('en-GB', { dateStyle: 'full', timeStyle: 'short' });
  const profile = memory.getProfileSummary();
  return [
    {
      role: 'user',
      content: `For context: my local time is ${moment}.${profile ? ` About me, the user: ${profile}` : ''}`,
    },
    { role: 'assistant', content: 'Noted.' },
    ...memory.getRecentTurns(RECENT_EXCHANGES),
  ];
}
