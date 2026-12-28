import type { Measurement } from './acoustics';
import { measureLanguage, recurringExpressions, type Expression, type SpeechContext } from './language';

export const TRAITS = {
  pace: { label: 'Speaking pace', unit: 'words a minute', group: 'vocal', scale: 22, digits: 0, min: 60, max: 260 },
  pitch: { label: 'Typical pitch', unit: 'Hz', group: 'vocal', scale: 14, digits: 0, min: 60, max: 400 },
  pitchRange: { label: 'Pitch movement', unit: 'semitones', group: 'vocal', scale: 2, digits: 1, min: 0, max: 20 },
  ending: { label: 'Phrase endings', unit: 'semitones', group: 'vocal', scale: 2, digits: 1, min: -12, max: 12 },
  pauses: { label: 'Pauses', unit: 'a minute', group: 'vocal', scale: 6, digits: 0, min: 0, max: 60 },
  pauseLength: { label: 'Pause length', unit: 'ms', group: 'vocal', scale: 140, digits: 0, min: 200, max: 3000 },
  energyRange: { label: 'Loudness variation', unit: 'dB', group: 'vocal', scale: 3.5, digits: 0, min: 0, max: 40 },
  utterance: { label: 'Words at a time', unit: 'words', group: 'language', scale: 8, digits: 0, min: 1, max: 80 },
  fillers: { label: 'Fillers', unit: 'per 100 words', group: 'language', scale: 4, digits: 1, min: 0, max: 40 },
  hedges: { label: 'Hedging', unit: 'per 100 words', group: 'language', scale: 4, digits: 1, min: 0, max: 40 },
  politeness: { label: 'Courtesies', unit: 'per 100 words', group: 'language', scale: 4, digits: 1, min: 0, max: 40 },
  contractions: { label: 'Contractions', unit: '% of chances', group: 'language', scale: 35, digits: 0, min: 0, max: 100 },
} as const;

export type TraitId = keyof typeof TRAITS;
export const TRAIT_IDS = Object.keys(TRAITS) as TraitId[];

export interface Observation {
  id: number;
  at: number;
  context: SpeechContext;
  /** 0 to 1: how clean the audio was, which is how much it counts. */
  quality: number;
  values: Partial<Record<TraitId, number>>;
  /** What was said. Kept so expressions can be found, and deleted with the observation. */
  text: string;
  /** Set when it came from a recording the user approved rather than live conversation. */
  recordingId?: string;
}

/** The language model's reading of manner. Always presented as inference. */
export interface Interpretation {
  at: number;
  formality: number;
  directness: number;
  humour: number;
  sarcasm: number;
  tendencies: string[];
}

export type Manner = Omit<Interpretation, 'at' | 'tendencies'>;
export const MANNERS: Record<keyof Manner, string> = {
  formality: 'Formality',
  directness: 'Directness',
  humour: 'Humour',
  sarcasm: 'Sarcasm',
};

export interface Corrections {
  traits: Partial<Record<TraitId, number>>;
  manner: Partial<Manner>;
  /** Expressions the user does not want treated as theirs. */
  hidden: string[];
}

export interface TraitEstimate {
  value: number;
  /** 0 to 1. Grows with repetition, shrinks with disagreement. */
  confidence: number;
  count: number;
  corrected: boolean;
  byContext: Partial<Record<SpeechContext, number>>;
}

export interface VoiceProfile {
  traits: Partial<Record<TraitId, TraitEstimate>>;
  expressions: Expression[];
  manner: (Manner & { tendencies: string[] }) | null;
}

export function toObservation(measurement: Measurement, text: string, quality: number): Pick<Observation, 'values' | 'text' | 'quality'> {
  const language = measureLanguage(text);
  const minutes = measurement.spanMs / 60_000;
  const values: Observation['values'] = {
    pitch: measurement.pitchHz,
    pitchRange: measurement.pitchRange,
    energyRange: measurement.energyRange,
  };
  if (measurement.ending !== null) values.ending = measurement.ending;
  // Short phrases say nothing reliable about rhythm.
  if (measurement.spanMs >= 3000) values.pauses = measurement.pauses / minutes;
  if (measurement.pauses > 0) values.pauseLength = measurement.pauseMs;
  if (language.words > 0) {
    // Outside the possible range the microphone must have missed part of it.
    const pace = language.words / minutes;
    if (language.words >= 5 && pace >= TRAITS.pace.min && pace <= TRAITS.pace.max) values.pace = pace;
    values.utterance = language.words;
    values.fillers = language.fillers;
    values.hedges = language.hedges;
    values.politeness = language.politeness;
    if (language.contractions !== null) values.contractions = language.contractions * 100;
  }
  return { values, text, quality };
}

interface Running {
  value: number;
  weight: number;
  /** Weighted mean distance of observations from the estimate when they arrived. */
  spread: number;
  count: number;
}

/** One observation moves an estimate by its share of the evidence so far; an outlier by a tenth of that. */
function include(state: Running | undefined, value: number, quality: number, scale: number): Running {
  if (!state) return { value, weight: quality, spread: 0, count: 1 };
  const gap = Math.abs(value - state.value);
  const weight = quality * (state.count >= 3 && gap > scale * 3 ? 0.1 : 1);
  const total = state.weight + weight;
  return {
    value: state.value + ((value - state.value) * weight) / total,
    weight: total,
    spread: state.spread + ((Math.min(gap, scale * 3) - state.spread) * weight) / total,
    count: state.count + 1,
  };
}

/**
 * The profile is always recomputed from its evidence, so deleting an
 * observation really does remove its influence.
 */
export function buildProfile(observations: Observation[], corrections: Corrections, interpretations: Interpretation[]): VoiceProfile {
  const traits: VoiceProfile['traits'] = {};
  for (const id of TRAIT_IDS) {
    const { scale } = TRAITS[id];
    const contexts = new Map<SpeechContext, Running>();
    for (const observation of observations) {
      const value = observation.values[id];
      if (value === undefined) continue;
      contexts.set(observation.context, include(contexts.get(observation.context), value, observation.quality, scale));
    }
    const corrected = corrections.traits[id];
    const groups = [...contexts];
    if (groups.length === 0 && corrected === undefined) continue;

    // Contexts are averaged by the square root of their evidence, so a week of
    // technical talk does not become how someone speaks everywhere.
    const total = groups.reduce((sum, [, group]) => sum + Math.sqrt(group.weight), 0);
    const mix = (pick: (group: Running) => number) =>
      total ? groups.reduce((sum, [, group]) => sum + pick(group) * Math.sqrt(group.weight), 0) / total : 0;
    const evidence = groups.reduce((sum, [, group]) => sum + group.weight, 0);
    const agreement = Math.exp(-mix((group) => group.spread) / (scale * 2.5));
    traits[id] = {
      value: corrected ?? mix((group) => group.value),
      confidence: corrected !== undefined ? 1 : (evidence / (evidence + 6)) * agreement,
      count: groups.reduce((sum, [, group]) => sum + group.count, 0),
      corrected: corrected !== undefined,
      byContext: Object.fromEntries(groups.map(([context, group]) => [context, group.value])),
    };
  }

  const recent = interpretations.slice(-4);
  const blend = (key: keyof Manner) =>
    corrections.manner[key] ?? recent.reduce((sum, item) => sum + item[key], 0) / Math.max(1, recent.length);
  const mannerKnown = recent.length > 0 || Object.keys(corrections.manner).length > 0;
  return {
    traits,
    expressions: recurringExpressions(observations.map((observation) => observation.text)).filter(
      ({ text }) => !corrections.hidden.includes(text),
    ),
    manner: mannerKnown
      ? {
          formality: blend('formality'),
          directness: blend('directness'),
          humour: blend('humour'),
          sarcasm: blend('sarcasm'),
          tendencies: recent[recent.length - 1]?.tendencies ?? [],
        }
      : null,
  };
}
