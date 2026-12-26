export type SpeechContext = 'casual' | 'technical' | 'formal';

const FILLERS = ['um', 'uh', 'er', 'like', 'you know', 'i mean', 'basically', 'actually', 'literally', 'honestly', 'sort of', 'kind of', 'to be fair', 'to be honest', 'obviously', 'anyway'];
const HEDGES = ['maybe', 'perhaps', 'i think', 'i guess', 'probably', 'might', 'possibly', 'not sure', 'could you', 'would you', 'if possible'];
const POLITE = ['please', 'thank you', 'thanks', 'sorry', 'cheers'];

export const wordsOf = (text: string): string[] =>
  text.normalize('NFKC').toLowerCase().replace(/’/g, "'").match(/[\p{L}\p{N}]+(?:'[\p{L}]+)*/gu) ?? [];

const countIn = (words: string[], phrases: string[]) => {
  const text = ` ${words.join(' ')} `;
  return phrases.reduce((sum, phrase) => sum + text.split(` ${phrase} `).length - 1, 0);
};

export function contextOf(text: string): SpeechContext {
  if (/\b(code|function|server|api|deploy|bug|error|database|script|compile|build|install|config\w*|algorithm)\b/i.test(text)) return 'technical';
  if (/\b(regarding|sincerely|meeting|client|professor|interview|proposal|could you please|would you kindly)\b/i.test(text)) return 'formal';
  return 'casual';
}

/** Counts, so these are measurements. What they say about someone's manner is a separate, inferred step. */
export function measureLanguage(text: string) {
  const words = wordsOf(text);
  const per100 = (count: number) => (count / Math.max(1, words.length)) * 100;
  const contracted = words.filter((word) => /'(m|re|ve|ll|d|s|t)$/.test(word)).length;
  const expanded = countIn(words, ['i am', 'you are', 'it is', 'do not', 'does not', 'cannot', 'i will', 'i have', 'that is', 'is not']);
  return {
    words: words.length,
    fillers: per100(countIn(words, FILLERS)),
    hedges: per100(countIn(words, HEDGES)),
    politeness: per100(countIn(words, POLITE)),
    /** Null when there was nothing to contract. */
    contractions: contracted + expanded > 0 ? contracted / (contracted + expanded) : null,
  };
}

export interface Expression {
  text: string;
  count: number;
}

const COMMON = new Set(
  `a an the and or but of to in on at for from with by is are was were be been am i you he she it we they me him her them my
   your his its our their this that these those do does did have has had will would can could should what when where which who
   how why if so not no yes just up out about as there here then than now get got go going want need make can't don't it's i'm
   that's jarvis please`.split(/\s+/),
);

/**
 * Expressions used in several separate utterances. One utterance counts once,
 * so repeating something in a single breath does not make it a habit.
 */
export function recurringExpressions(texts: string[], minimum = 3): Expression[] {
  const counts = new Map<string, number>();
  for (const text of texts) {
    const words = wordsOf(text);
    const seen = new Set<string>();
    for (let size = 1; size <= 4; size++) {
      for (let i = 0; i + size <= words.length; i++) {
        const gram = words.slice(i, i + size);
        const phrase = gram.join(' ');
        const idiom = FILLERS.includes(phrase);
        if (!idiom && (size === 1 ? COMMON.has(phrase) || phrase.length < 4 : gram.every((word) => COMMON.has(word)))) continue;
        if (!idiom && size > 1 && (COMMON.has(gram[size - 1]) || /\d/.test(phrase))) continue;
        seen.add(phrase);
      }
    }
    seen.forEach((phrase) => counts.set(phrase, (counts.get(phrase) ?? 0) + 1));
  }
  const found = [...counts].filter(([, count]) => count >= minimum).map(([text, count]) => ({ text, count }));
  // "to be" adds nothing when "to be fair" is there as often.
  return found
    .filter((item) => !found.some((other) => other !== item && other.count >= item.count && ` ${other.text} `.includes(` ${item.text} `)))
    .sort((a, b) => b.count - a.count || b.text.length - a.text.length)
    .slice(0, 24);
}

/** Share of what was heard that JARVIS has just said: high means the microphone caught its voice. */
export function echoShare(heard: string, spoken: string): number {
  const words = wordsOf(heard);
  if (words.length < 3) return 0;
  const said = wordsOf(spoken);
  const pairs = new Set(said.slice(1).map((word, i) => `${said[i]} ${word}`));
  const matched = words.slice(1).filter((word, i) => pairs.has(`${words[i]} ${word}`)).length;
  return matched / (words.length - 1);
}
