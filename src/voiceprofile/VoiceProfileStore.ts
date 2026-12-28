import { looksSecret, looksSensitive } from '../memory/records';
import type { Measurement } from './acoustics';
import type { Accent } from './delivery';
import { contextOf, echoShare, wordsOf } from './language';
import type { MicCapture } from './MicrophoneTap';
import {
  buildProfile,
  toObservation,
  TRAITS,
  type Corrections,
  type Interpretation,
  type Manner,
  type Observation,
  type TraitId,
  type VoiceProfile,
} from './profile';
import { enrolSpeaker, matchesSpeaker, type SpeakerModel } from './speakerCheck';

export interface Clone {
  voiceId: string;
  kind: 'instant' | 'professional' | 'existing';
  /** Trained and verified, as last reported by the provider. */
  ready: boolean;
  /** Words a minute the clone speaks at when its rate is 1, from its own playback. */
  pace?: number;
}

export interface LearningEvent {
  at: number;
  accepted: boolean;
  detail: string;
}

export interface Version {
  number: number;
  at: number;
  reason: string;
  observationIds: number[];
  corrections: Corrections;
}

export interface Pronunciation {
  word: string;
  sayAs: string;
}

interface Stored {
  learning: boolean;
  /** Apply the profile to replies and speech. */
  mirror: boolean;
  /** Use the personal voice rather than the default one. */
  usePersonalVoice: boolean;
  /** Put on by the cloned voice. Null keeps the user's own. */
  accent: Accent | null;
  /** How the user describes their own way of talking. */
  quirks: string;
  clone: Clone | null;
  speaker: SpeakerModel | null;
  observations: Observation[];
  /** Set aside by restoring an older version, so that a newer one can still be returned to. */
  shelved: Observation[];
  corrections: Corrections;
  interpretations: Interpretation[];
  pronunciations: Pronunciation[];
  events: LearningEvent[];
  versions: Version[];
  accepted: number;
  rejected: number;
  nextId: number;
}

export interface VoiceState extends Stored {
  profile: VoiceProfile;
  saved: boolean;
}

const MAX_OBSERVATIONS = 400;
const MAX_VERSIONS = 20;
const MAX_EVENTS = 60;
/** Routine learning makes a new version this often; corrections always do. */
const VERSION_EVERY = 5;
const INTERPRET_EVERY = 8;
const REMEMBERED_REPLIES = 6;

const noCorrections = (): Corrections => ({ traits: {}, manner: {}, hidden: [] });
const initial = (): Stored => ({
  learning: false,
  mirror: true,
  usePersonalVoice: true,
  accent: null,
  quirks: '',
  clone: null,
  speaker: null,
  observations: [],
  shelved: [],
  corrections: noCorrections(),
  interpretations: [],
  pronunciations: [],
  events: [],
  versions: [],
  accepted: 0,
  rejected: 0,
  nextId: 1,
});

/** Why a capture cannot be learned from, or null when it can. */
export function rejectionReason(measurement: Measurement | null, words: number): string | null {
  if (!measurement || measurement.voicedMs < 700) return 'Too little speech was heard';
  if (words < 4) return 'Too few words';
  if (measurement.clarity < 14) return 'Too much background noise';
  if (measurement.clipping > 0.02) return 'The microphone was overloaded';
  return null;
}

const qualityOf = (measurement: Measurement) =>
  Math.min(1, (measurement.clarity - 8) / 22) * Math.min(1, 0.4 + measurement.spanMs / 6000);

/** Owns everything JARVIS knows about how the user speaks. Kept in this browser. */
export class VoiceProfileStore {
  private readonly key: string;
  private readonly listeners = new Set<() => void>();
  private state: VoiceState;
  private spoken: string[] = [];

  constructor(userId: string) {
    this.key = `jarvis_voice_profile_${userId}`;
    this.state = this.load();
    if (typeof window !== 'undefined' && 'addEventListener' in window) {
      window.addEventListener('storage', (event) => {
        if (event.key !== this.key && event.key !== null) return;
        this.state = this.load();
        this.listeners.forEach((listener) => listener());
      });
    }
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  getSnapshot = (): VoiceState => this.state;

  /** Remembered so that hearing it back is recognised, whatever voice it is in. */
  noteSpoken(text: string): void {
    this.spoken = [...this.spoken, text].slice(-REMEMBERED_REPLIES);
  }

  /** Considers one spoken message. Returns whether it was learned from. */
  observe(capture: MicCapture, text: string, transcriptConfidence = 0): boolean {
    const { learning, speaker } = this.state;
    if (!learning || !speaker) return false;
    const { measurement } = capture;
    const reason = capture.overlapped
      ? 'JARVIS was speaking at the same time'
      : this.spoken.some((reply) => echoShare(text, reply) >= 0.6)
        ? 'It repeated what JARVIS had just said'
        : looksSecret(text) || looksSensitive(text)
          ? 'It contained something private'
          : // Some browsers report 0 when they have no figure to give.
            transcriptConfidence > 0 && transcriptConfidence < 0.6
            ? 'The words were not heard clearly'
            : (rejectionReason(measurement, wordsOf(text).length) ??
              (capture.prints.length === 0 ? 'Too little speech to be sure it was you' : null) ??
              (matchesSpeaker(speaker, capture.prints) ? null : 'It did not sound like you'));

    if (reason) {
      this.commit({ rejected: this.state.rejected + 1, events: this.logged(false, reason) });
      return false;
    }
    this.accept({ ...toObservation(measurement!, text, qualityOf(measurement!)), context: contextOf(text) }, 'from something you said');
    return true;
  }

  /**
   * Learns the sound, not the words, of a recording the user has explicitly
   * approved. Returns why not, or null when it was learned from. Only pitch can
   * be compared with the enrolment: another microphone changes everything else.
   */
  learnFromRecording(recordingId: string, measurement: Measurement | null): string | null {
    const { speaker } = this.state;
    if (!speaker) return 'JARVIS has to learn to recognise you first';
    const reason =
      rejectionReason(measurement, Infinity) ??
      (Math.abs(12 * Math.log2(measurement!.pitchHz / 100) - speaker.mean[speaker.mean.length - 1]) > 6 ? 'It did not sound like you' : null);
    if (reason || !measurement) {
      this.commit({ rejected: this.state.rejected + 1, events: this.logged(false, `Recording: ${reason}`) });
      return reason;
    }
    if (this.state.observations.some((observation) => observation.recordingId === recordingId)) return null;
    this.accept({ ...toObservation(measurement, '', qualityOf(measurement)), context: 'casual', recordingId }, 'from a recording you approved');
    return null;
  }

  private accept(observation: Omit<Observation, 'id' | 'at'>, detail: string): void {
    const observations = [...this.state.observations, { ...observation, id: this.state.nextId, at: Date.now() }].slice(-MAX_OBSERVATIONS);
    const accepted = this.state.accepted + 1;
    this.commit({
      observations,
      accepted,
      nextId: this.state.nextId + 1,
      events: this.logged(true, detail),
      ...(accepted === 1 || accepted % VERSION_EVERY === 0 ? { versions: this.versioned('Routine learning', observations) } : {}),
    });
  }

  /** Transcripts due for interpretation, or null when there is nothing new enough to interpret. */
  dueForInterpretation(): string[] | null {
    const since = this.state.interpretations[this.state.interpretations.length - 1]?.at ?? 0;
    const spoken = this.state.observations.filter((observation) => observation.text);
    if (spoken.filter((observation) => observation.at > since).length < INTERPRET_EVERY) return null;
    return spoken.slice(-20).map((observation) => observation.text);
  }

  addInterpretation(interpretation: Omit<Interpretation, 'at'>): void {
    this.commit({
      interpretations: [...this.state.interpretations, { ...interpretation, at: Date.now() }].slice(-8),
      events: this.logged(true, 'your manner, as Claude reads it'),
    });
  }

  enrol(capture: MicCapture): boolean {
    const speaker = capture.overlapped ? null : enrolSpeaker(capture.prints);
    if (speaker) this.commit({ speaker });
    return speaker !== null;
  }

  /** Cannot be switched on until JARVIS can tell the user's voice from others. */
  setLearning(learning: boolean): void {
    this.commit({ learning: learning && this.state.speaker !== null });
  }

  update(change: Partial<Pick<Stored, 'mirror' | 'usePersonalVoice' | 'clone' | 'accent' | 'quirks' | 'pronunciations'>>): void {
    this.commit(change);
  }

  /** Averages in how fast the clone turned out to speak, so its rate can be matched to the user's. */
  noteClonePace(voiceId: string, wordsPerMinute: number): void {
    const { clone } = this.state;
    if (clone?.voiceId !== voiceId || !(wordsPerMinute > 60 && wordsPerMinute < 320)) return;
    this.commit({ clone: { ...clone, pace: clone.pace ? clone.pace * 0.7 + wordsPerMinute * 0.3 : wordsPerMinute } });
  }

  /** Null returns the trait to what was observed. */
  correctTrait(id: TraitId, value: number | null): void {
    const traits = { ...this.state.corrections.traits };
    if (value === null || !Number.isFinite(value)) delete traits[id];
    else traits[id] = Math.min(TRAITS[id].max, Math.max(TRAITS[id].min, value));
    this.correct({ ...this.state.corrections, traits }, `You corrected ${TRAITS[id].label.toLowerCase()}`);
  }

  correctManner(id: keyof Manner, value: number | null): void {
    const manner = { ...this.state.corrections.manner };
    if (value === null) delete manner[id];
    else manner[id] = Math.min(1, Math.max(0, value));
    this.correct({ ...this.state.corrections, manner }, `You corrected ${id}`);
  }

  hideExpression(text: string): void {
    this.correct({ ...this.state.corrections, hidden: [...new Set([...this.state.corrections.hidden, text])] }, `You removed “${text}”`);
  }

  private correct(corrections: Corrections, reason: string): void {
    this.commit({ corrections, versions: this.versioned(reason, this.state.observations, corrections) });
  }

  /** Interpretations were drawn from the whole set, so they go too and are made again later. */
  deleteObservation(id: number): void {
    const others = (list: Observation[]) => list.filter((item) => item.id !== id);
    this.commit({ observations: others(this.state.observations), shelved: others(this.state.shelved), interpretations: [] });
  }

  forgetRecording(recordingId: string): void {
    const all = [...this.state.observations, ...this.state.shelved];
    all.filter((item) => item.recordingId === recordingId).forEach((item) => this.deleteObservation(item.id));
  }

  /** Goes back to an earlier version. Evidence deleted since then stays deleted. */
  restore(number: number): void {
    const version = this.state.versions.find((item) => item.number === number);
    if (!version) return;
    const ids = new Set(version.observationIds);
    const all = [...this.state.observations, ...this.state.shelved].sort((a, b) => a.id - b.id);
    const observations = all.filter((observation) => ids.has(observation.id));
    this.commit({
      observations,
      shelved: all.filter((observation) => !ids.has(observation.id)).slice(-MAX_OBSERVATIONS),
      corrections: version.corrections,
      interpretations: this.state.interpretations.filter((item) => item.at <= version.at),
      versions: this.versioned(`Restored version ${number}`, observations, version.corrections),
    });
  }

  /** Deletes all evidence and what was drawn from it. Corrections made by hand stay. */
  clearHistory(): void {
    this.commit({ observations: [], shelved: [], interpretations: [], events: [], versions: [], accepted: 0, rejected: 0 });
  }

  /** Forgets how the user speaks altogether. The clone belongs to the provider account and is left alone. */
  reset(): void {
    const { clone, usePersonalVoice, mirror, accent } = this.state;
    this.commit({ ...initial(), clone, usePersonalVoice, mirror, accent });
  }

  private logged(accepted: boolean, detail: string): LearningEvent[] {
    return [{ at: Date.now(), accepted, detail }, ...this.state.events].slice(0, MAX_EVENTS);
  }

  private versioned(reason: string, observations: Observation[], corrections = this.state.corrections): Version[] {
    const number = (this.state.versions[0]?.number ?? 0) + 1;
    const version = { number, at: Date.now(), reason, observationIds: observations.map((item) => item.id), corrections };
    return [version, ...this.state.versions].slice(0, MAX_VERSIONS);
  }

  private commit(change: Partial<Stored>): void {
    const next = { ...this.state, ...change };
    const affected = 'observations' in change || 'corrections' in change || 'interpretations' in change;
    const { profile, saved: _saved, ...stored } = next;
    void _saved;
    let saved = true;
    try {
      localStorage.setItem(this.key, JSON.stringify(stored));
    } catch {
      saved = false;
    }
    this.state = {
      ...next,
      saved,
      profile: affected ? buildProfile(next.observations, next.corrections, next.interpretations) : profile,
    };
    this.listeners.forEach((listener) => listener());
  }

  private load(): VoiceState {
    let stored = initial();
    try {
      const parsed = JSON.parse(localStorage.getItem(this.key) ?? 'null') as Partial<Stored> | null;
      if (parsed && typeof parsed === 'object') {
        const lists = ['observations', 'shelved', 'interpretations', 'pronunciations', 'events', 'versions'] as const;
        if (lists.every((name) => parsed[name] === undefined || Array.isArray(parsed[name]))) {
          stored = { ...stored, ...parsed, corrections: { ...noCorrections(), ...parsed.corrections } };
          stored.learning = parsed.learning === true && Boolean(stored.speaker);
        }
      }
    } catch (error) {
      console.error('The stored voice profile could not be read:', error);
    }
    return { ...stored, profile: buildProfile(stored.observations, stored.corrections, stored.interpretations), saved: true };
  }
}
