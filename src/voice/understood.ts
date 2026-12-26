/** Noises that recognisers write down as words. */
const NOISE = /^(?:u+h+|u+m+|e+r+m*|a+h+|o+h+|h+m+|m+|m+h+m+|huh|ha(?:ha)*|sh+|psst|tsk)$/i;
const MIN_CONFIDENCE = 0.55;

/** Whether something overheard was clear enough to act on. Confidence is 0 where the browser gives none. */
export function understood(text: string, confidence: number): boolean {
  const words = text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];
  if (words.every((word) => NOISE.test(word))) return false;
  return confidence <= 0 || confidence >= MIN_CONFIDENCE;
}
