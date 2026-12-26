import type { ConversationEntry } from '../services/ConversationMemoryService';
import { linkedIds } from './MemoryStore';
import { localDay, type MemoryRecord } from './records';

const STOPWORDS = new Set(
  `a about after all also am an and any are as at be been before but by can could did do does for from get give go had has
   have he her him his how i if in into is it its just know let like make me more my need no not now of on one or our out
   please remember say she should so some tell than that the their them then there these they thing things this to up us
   want was we were what when where which who why will with would yes you your`.split(/\s+/),
);

/** Crude on purpose: enough for "deadlines" to find "deadline" and "planned" to find "plan". */
function stem(word: string): string {
  if (word.length < 4) return word;
  return word
    .replace(/([^s])s$/, '$1')
    .replace(/(ing|ed)$/, '')
    .replace(/([b-df-hj-np-tv-z])\1$/, '$1')
    .replace(/e$/, '');
}

export const tokenise = (text: string): string[] =>
  (text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((word) => !STOPWORDS.has(word)).map(stem);

/** Words of the message at full weight; words of the one before at half, so "when is it due?" keeps its subject. */
function queryWeights(message: string, previous = ''): Map<string, number> {
  const weights = new Map<string, number>();
  for (const token of tokenise(previous)) weights.set(token, 0.5);
  for (const token of tokenise(message)) weights.set(token, 1);
  return weights;
}

/** Rarer words count for more. Returns, for each document, the weight of the query it matches. */
function score(documents: string[], weights: Map<string, number>): number[] {
  const sets = documents.map((text) => new Set(tokenise(text)));
  const rarity = new Map(
    [...weights.keys()].map((token) => {
      const count = sets.filter((set) => set.has(token)).length;
      return [token, Math.log(1 + documents.length / (1 + count))] as const;
    }),
  );
  return sets.map((set) => {
    let total = 0;
    weights.forEach((weight, token) => {
      if (set.has(token)) total += weight * rarity.get(token)!;
    });
    return total;
  });
}

const DAY_MS = 86_400_000;

/**
 * The records most useful for this message: those that match it, what they are
 * linked to, and deadlines close enough to matter whatever is being discussed.
 */
export function selectRecords(
  records: MemoryRecord[],
  message: string,
  previous = '',
  now = new Date(),
  limit = 10,
): MemoryRecord[] {
  const direct = score(
    records.map((record) => `${record.kind} ${record.label} ${record.detail}`),
    queryWeights(message, previous),
  );
  const byId = new Map(records.map((record, index) => [record.id, direct[index]]));
  const soon = localDay(new Date(now.getTime() + 7 * DAY_MS));
  const today = localDay(now);

  return records
    .map((record, index) => {
      const neighbour = Math.max(0, ...linkedIds(records, record.id).map((id) => byId.get(id) ?? 0));
      let total = direct[index] + neighbour * 0.5;
      if (record.done) total *= 0.5;
      else if (record.date && record.date <= soon && (record.kind === 'task' || record.date >= today)) total += 1;
      if (record.kind === 'preference') total += 0.4;
      total += 0.3 * Math.exp(-(now.getTime() - record.updatedAt) / (30 * DAY_MS));
      return { record, total };
    })
    .sort((a, b) => b.total - a.total)
    .slice(0, limit)
    .map(({ record }) => record);
}

/** Older exchanges worth recalling. Needs a real match: a wrong recollection is worse than none. */
export function selectExchanges(
  entries: ConversationEntry[],
  message: string,
  limit = 2,
): ConversationEntry[] {
  const weights = queryWeights(message);
  if (weights.size === 0) return [];
  return entries
    .map((entry) => {
      const words = new Set(tokenise(`${entry.userMessage} ${entry.jarvisResponse}`));
      const matched = [...weights.keys()].filter((token) => words.has(token)).length;
      return { entry, matched, coverage: matched / weights.size };
    })
    .filter(({ matched, coverage }) => coverage >= 0.5 && (matched >= 2 || weights.size === 1))
    .sort((a, b) => b.coverage - a.coverage || b.entry.timestamp.getTime() - a.entry.timestamp.getTime())
    .slice(0, limit)
    .map(({ entry }) => entry);
}
