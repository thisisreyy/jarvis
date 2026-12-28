import type { MemoryState } from '../memory/MemoryStore';
import { linkedIds } from '../memory/MemoryStore';
import { localDay, type MemoryRecord } from '../memory/records';
import { selectExchanges, selectRecords } from '../memory/relevance';
import type { ConversationMemoryService, ConversationTurn } from './ConversationMemoryService';

/** With the two context turns this fills, and must not exceed, the server's MAX_HISTORY_TURNS. */
const RECENT_EXCHANGES = 6;
/** Stays under the server's MAX_MESSAGE_CHARS, which would otherwise cut the context mid-sentence. */
const MAX_CONTEXT_CHARS = 1900;

export interface Recall {
  turns: ConversationTurn[];
  /** How many records and older exchanges were included. */
  recalled: number;
}

function describe(record: MemoryRecord, records: MemoryRecord[]): string {
  const links = linkedIds(records, record.id)
    .map((id) => records.find((other) => other.id === id)?.label)
    .slice(0, 4);
  return [
    `- [${record.kind}] ${record.label}${record.detail ? `: ${record.detail}` : ''}`,
    record.date && `${record.kind === 'task' ? 'due' : 'on'} ${record.date}`,
    record.kind === 'task' && (record.done ? 'done' : 'open'),
    links.length > 0 && `linked to ${links.join(', ')}`,
  ]
    .filter(Boolean)
    .join('; ');
}

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/**
 * What the model is told before each message: the moment, durable facts and the
 * memories that bear on this message as one leading exchange, then recent
 * dialogue as real turns.
 */
export function buildHistory(
  memory: ConversationMemoryService,
  { records, settings }: Pick<MemoryState, 'records' | 'settings'>,
  message: string,
  now = new Date(),
  /** How the user speaks, already phrased for the model. */
  style = '',
): Recall {
  const moment = now.toLocaleString('en-GB', { dateStyle: 'full', timeStyle: 'short' });
  const profile = memory.getProfileSummary();
  const all = memory.getRecentConversations(Infinity);
  const recent = all.slice(-RECENT_EXCHANGES);

  let context = `For context: my local time is ${moment} (${localDay(now)}).`;
  if (profile) context += ` About me, the user: ${clip(profile, 500)}`;
  if (style) context += ` ${style}`;
  if (!settings.learn) context += ' Memory is switched off: nothing new will be stored.';

  let recalled = 0;
  /** Adds whole lines only, for as long as they fit. */
  const addList = (heading: string, lines: string[]) => {
    let block = `\n\n${heading}`;
    let added = 0;
    for (const line of lines) {
      if (context.length + block.length + line.length + 1 > MAX_CONTEXT_CHARS) continue;
      block += `\n${line}`;
      added++;
    }
    if (added === 0) return;
    context += block;
    recalled += added;
  };

  addList(
    'Things you have in memory that may bear on what I say next:',
    selectRecords(records, message, recent[recent.length - 1]?.userMessage, now).map((record) => describe(record, records)),
  );
  addList(
    'From earlier conversations:',
    selectExchanges(all.slice(0, -RECENT_EXCHANGES), message).map(
      (entry) =>
        `- ${localDay(entry.timestamp)}, I said "${clip(entry.userMessage, 160)}" and you answered "${clip(entry.jarvisResponse, 160)}"`,
    ),
  );

  return {
    turns: [
      { role: 'user', content: context },
      { role: 'assistant', content: 'Noted.' },
      ...memory.getRecentTurns(RECENT_EXCHANGES),
    ],
    recalled,
  };
}
