import { PRINT_SIZE } from './acoustics';

/** What one speaker's prints look like, from an enrolment made with the same microphone. */
export interface SpeakerModel {
  mean: number[];
  spread: number[];
  /** Largest distance still accepted. */
  limit: number;
  createdAt: number;
}

export const MIN_PRINTS = 8;
/** Natural variation for one voice never measures as less than this; pitch is in semitones. */
const FLOOR = Array.from({ length: PRINT_SIZE }, (_, i) => (i === PRINT_SIZE - 1 ? 1.5 : 0.45));

const average = (rows: number[][]) => FLOOR.map((_, i) => rows.reduce((sum, row) => sum + row[i], 0) / rows.length);

function fit(prints: number[][]): Pick<SpeakerModel, 'mean' | 'spread'> {
  const mean = average(prints);
  const spread = FLOOR.map((floor, i) =>
    Math.max(floor, Math.sqrt(prints.reduce((sum, print) => sum + (print[i] - mean[i]) ** 2, 0) / prints.length)),
  );
  return { mean, spread };
}

const distance = ({ mean, spread }: Pick<SpeakerModel, 'mean' | 'spread'>, print: number[]) =>
  Math.sqrt(mean.reduce((sum, value, i) => sum + ((print[i] - value) / spread[i]) ** 2, 0) / mean.length);

/** Null when there was too little speech to tell one voice from another. */
export function enrolSpeaker(prints: number[][], now = Date.now()): SpeakerModel | null {
  if (prints.length < MIN_PRINTS) return null;
  // How far each stretch sits from a model built without it: the honest estimate of normal variation.
  const held = prints.map((print, i) => distance(fit(prints.filter((_, j) => j !== i)), print)).sort((a, b) => a - b);
  const typical = held[Math.floor(held.length * 0.8)];
  return { ...fit(prints), limit: Math.min(1.9, Math.max(1.25, typical * 1.25)), createdAt: now };
}

/**
 * Approximate. It turns away most other voices and is meant to keep a
 * profile clean; it is not a way to prove who someone is.
 */
export function matchesSpeaker(model: SpeakerModel, prints: number[][]): boolean {
  return prints.length > 0 && distance(model, average(prints)) <= model.limit;
}

export const speakerDistance = (model: SpeakerModel, prints: number[][]) => distance(model, average(prints));
