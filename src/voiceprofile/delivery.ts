/** Accents the cloned voice can be asked to put on. Shared with the server, which accepts nothing else. */
export const ACCENTS = [
  'British',
  'American',
  'Australian',
  'Indian',
  'Irish',
  'Scottish',
  'South African',
  'French',
  'Italian',
  'Spanish',
] as const;
export type Accent = (typeof ACCENTS)[number];

export const isAccent = (value: unknown): value is Accent => ACCENTS.includes(value as Accent);

/** Sounds the expressive voice model can perform. JARVIS's prompt names the same ones. */
export const CUES = ['laughs', 'chuckles', 'sighs', 'exhales', 'whispers', 'sarcastic', 'curious', 'excited'] as const;

const CUE = new RegExp(`\\[(?:${CUES.join('|')})\\]`, 'gi');

/** The words alone, for the screen, for memory, and for voices that would read a cue out. */
export const withoutCues = (text: string): string =>
  text
    .replace(CUE, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ +([,.!?;:])/g, '$1')
    .trim();

/** Keeps the known cues and unwraps any other brackets, which the model would try to perform. */
export const onlyCues = (text: string): string =>
  text.replace(/\[([^\]]*)\]/g, (whole, inner: string) => ((CUES as readonly string[]).includes(inner.toLowerCase()) ? whole : inner));
