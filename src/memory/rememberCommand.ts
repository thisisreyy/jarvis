import type { ApplyOutcome } from './MemoryStore';
import { cleanText, MAX_DETAIL, MAX_LABEL, type MemoryDraft } from './records';

/**
 * "Remember that ..." without a model. Only the explicit instruction is
 * understood: guessing at more from patterns stores nonsense.
 */
export function parseRememberCommand(message: string): MemoryDraft | null {
  const match = message.match(/^\s*(?:jarvis[,\s]+)?(?:please\s+)?(?:remember|note|remind me)\s+(that\s+|to\s+)?(\S[\s\S]*)$/i);
  if (!match || /\?\s*$/.test(message) || /^(when|how|what|who|where|me|our|the time)\b/i.test(match[2])) return null;
  const detail = cleanText(match[2], MAX_DETAIL).replace(/[.!]+$/, '');
  if (!detail) return null;
  const isTask = /^to\s/i.test(match[1] ?? '');
  const text = detail[0].toUpperCase() + detail.slice(1);
  const label = text.length <= MAX_LABEL ? text : `${text.slice(0, MAX_LABEL - 1).replace(/\s+\S*$/, '')}…`;
  return { kind: isTask ? 'task' : 'context', label, detail: label === text ? '' : text, done: false, related: [], sensitive: false };
}

export function describeOutcome(outcome: ApplyOutcome, learning: boolean): string {
  if (outcome.kept) return 'Noted. It is in Memory if you want to change it.';
  if (outcome.waiting) return 'That looks personal, so I have left it in Memory for you to approve first.';
  return learning
    ? 'That looks like something I should not keep, such as a password or card number, so I have not stored it.'
    : 'Memory is switched off, so I have not kept that.';
}
