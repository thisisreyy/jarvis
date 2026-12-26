import type { TraitId, VoiceProfile } from './profile';
import type { Clone, Pronunciation, VoiceState } from './VoiceProfileStore';

/** Below this a trait is still a guess and is not acted on. */
export const ESTABLISHED = 0.45;

const known = (profile: VoiceProfile, id: TraitId): number | null => {
  const trait = profile.traits[id];
  return trait && trait.confidence >= ESTABLISHED ? trait.value : null;
};

/** Brings the clone to the user's own pace, once both have been measured. Modest limits: extremes sound unnatural. */
export function personalRate(profile: VoiceProfile, clone: Clone | null): number {
  const pace = known(profile, 'pace');
  return pace && clone?.pace ? Math.min(1.15, Math.max(0.85, pace / clone.pace)) : 1;
}

/** 0 is level, 1 is lively. Null leaves the provider's usual delivery. */
export function expressiveness(profile: VoiceProfile): number | null {
  const range = known(profile, 'pitchRange');
  return range === null ? null : Math.min(1, Math.max(0, (range - 2) / 8));
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Applies the user's own "say it like this" list. Affects speech only, never the written reply. */
export function applyPronunciations(text: string, pronunciations: Pronunciation[]): string {
  return pronunciations.reduce(
    (result, { word, sayAs }) =>
      word && sayAs ? result.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escape(word)}(?![\\p{L}\\p{N}])`, 'giu'), () => sayAs) : result,
    text,
  );
}

/** How the user speaks, for the model to mirror. Empty until something is established. */
export function styleNote({ mirror, profile }: Pick<VoiceState, 'mirror' | 'profile'>): string {
  if (!mirror) return '';
  const notes: string[] = [];
  const length = known(profile, 'utterance');
  if (length !== null) notes.push(length < 10 ? 'short sentences' : length > 22 ? 'long, flowing sentences' : 'medium-length sentences');
  const contractions = known(profile, 'contractions');
  if (contractions !== null) notes.push(contractions > 60 ? 'uses contractions' : contractions < 30 ? 'rarely contracts words' : '');
  const { manner } = profile;
  if (manner) {
    notes.push(manner.directness > 0.65 ? 'direct' : manner.directness < 0.35 ? 'tactful and indirect' : '');
    notes.push(manner.formality > 0.65 ? 'fairly formal' : manner.formality < 0.35 ? 'informal' : '');
    notes.push(manner.humour > 0.6 ? 'often humorous' : '', manner.sarcasm > 0.6 ? 'dry, sometimes sarcastic' : '');
  } else {
    const hedges = known(profile, 'hedges');
    if (hedges !== null) notes.push(hedges < 1.5 ? 'rarely hedges' : hedges > 6 ? 'often hedges' : '');
  }
  const phrases = profile.expressions.filter(({ text }) => text.includes(' ')).slice(0, 5);
  if (phrases.length > 0) notes.push(`habitual phrases: ${phrases.map(({ text }) => `"${text}"`).join(', ')}`);
  const described = notes.filter(Boolean);
  return described.length > 0 ? `How I speak: ${described.join('; ')}.`.slice(0, 400) : '';
}
