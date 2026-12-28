import { beforeEach, describe, expect, it, vi } from 'vitest';
import { analyseClip, type Measurement } from './acoustics';
import { echoShare, recurringExpressions } from './language';
import type { MicCapture } from './MicrophoneTap';
import { onlyCues, withoutCues } from './delivery';
import { applyPronunciations, personalDelivery, personalRate, styleNote } from './personalise';
import { buildProfile, type Observation } from './profile';
import { judge, peaksOf, shareOut, toWav } from './recordings';
import { enrolSpeaker, matchesSpeaker } from './speakerCheck';
import { VoiceProfileStore } from './VoiceProfileStore';

const RATE = 16_000;
/** A buzz with a voice-like set of harmonics; `tilt` stands in for a different vocal tract. */
function speak(hz: number, seconds: number, tilt = 1): Float32Array {
  const out = new Float32Array(RATE * seconds);
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE;
    // Syllables, with a silence every two seconds.
    const envelope = t % 2 > 1.6 ? 0 : 0.6 + 0.4 * Math.sin(2 * Math.PI * 4 * t);
    let value = 0;
    for (let harmonic = 1; harmonic <= 12; harmonic++) value += Math.sin(2 * Math.PI * hz * harmonic * t) / harmonic ** tilt;
    out[i] = value * 0.1 * envelope + Math.sin(i * 12.9898) * 0.0004;
  }
  return out;
}

const measurement = (change: Partial<Measurement> = {}): Measurement => ({
  spanMs: 4000,
  voicedMs: 2500,
  pitchHz: 120,
  pitchRange: 5,
  ending: -2,
  pauses: 1,
  pauseMs: 400,
  energyRange: 12,
  clarity: 32,
  clipping: 0,
  ...change,
});
const mine = Array.from({ length: 10 }, (_, i) => Array.from({ length: 13 }, (_, j) => Math.sin(i + j) * 0.2));
const theirs = mine.map((print) => print.map((value) => value + 3));
const capture = (change: { measurement?: Measurement | null; prints?: number[][]; overlapped?: boolean } = {}) =>
  ({ measurement: measurement(), prints: mine.slice(0, 2), overlapped: false, ...change }) as unknown as MicCapture;

describe('acoustic measurement', () => {
  it('reads pitch and pauses from samples', () => {
    const result = analyseClip(speak(140, 6), RATE).measure()!;
    expect(result.pitchHz).toBeGreaterThan(137);
    expect(result.pitchHz).toBeLessThan(143);
    expect(result.pauses).toBe(2);
    expect(result.pauseMs).toBeGreaterThan(280);
  });

  it('finds nothing to measure in silence', () => {
    expect(analyseClip(new Float32Array(RATE * 2), RATE).measure()).toBeNull();
  });

  it('tells one voice from another', () => {
    const model = enrolSpeaker(analyseClip(speak(120, 17), RATE).prints())!;
    expect(matchesSpeaker(model, analyseClip(speak(122, 3), RATE).prints())).toBe(true);
    expect(matchesSpeaker(model, analyseClip(speak(210, 3, 0.4), RATE).prints())).toBe(false);
    expect(matchesSpeaker(model, [])).toBe(false);
  });
});

describe('profile', () => {
  const none = { traits: {}, manner: {}, hidden: [] };
  let id = 0;
  const heard = (pace: number, context: Observation['context'] = 'casual'): Observation => ({
    id: ++id,
    at: id,
    context,
    quality: 0.8,
    values: { pace },
    text: '',
  });

  it('grows more certain with repetition and less with disagreement', () => {
    const sure = (paces: number[]) => buildProfile(paces.map((pace) => heard(pace)), none, []).traits.pace!.confidence;
    const steady = Array.from({ length: 12 }, () => 150);
    expect(sure(steady)).toBeGreaterThan(sure(steady.slice(0, 3)));
    expect(sure(steady.map((pace, i) => pace + (i % 2 ? 50 : -50)))).toBeLessThan(sure(steady));
  });

  it('is barely moved by one unusual observation', () => {
    const steady = Array.from({ length: 6 }, () => heard(150));
    expect(buildProfile([...steady, heard(250)], none, []).traits.pace!.value).toBeLessThan(153);
  });

  it('keeps contexts apart, so a lot of one does not define the rest', () => {
    const profile = buildProfile([...Array.from({ length: 16 }, () => heard(110, 'technical')), ...Array.from({ length: 4 }, () => heard(170))], none, []);
    expect(profile.traits.pace!.byContext).toMatchObject({ technical: 110, casual: 170 });
    expect(profile.traits.pace!.value).toBeCloseTo(130, 0);
  });
});

describe('language', () => {
  it('finds expressions used on separate occasions only', () => {
    const texts = ['to be fair it works', 'to be fair I like it', 'well to be fair no', 'spam ham spam ham spam ham'];
    expect(recurringExpressions(texts).map(({ text }) => text)).toEqual(['to be fair']);
  });

  it('recognises its own words coming back', () => {
    const reply = 'Your meeting with the design team starts at ten.';
    expect(echoShare('meeting with the design team starts', reply)).toBe(1);
    expect(echoShare('when does my meeting start', reply)).toBeLessThan(0.3);
  });
});

describe('VoiceProfileStore', () => {
  const said = 'I think we should probably leave quite soon';
  let store: VoiceProfileStore;
  beforeEach(() => {
    localStorage.clear();
    store = new VoiceProfileStore('test');
  });
  const begin = () => {
    store.enrol(capture({ prints: mine }));
    store.setLearning(true);
  };

  it('cannot learn until switched on, which needs enrolment', () => {
    store.setLearning(true);
    expect(store.getSnapshot().learning).toBe(false);
    expect(store.enrol(capture({ prints: mine, overlapped: true }))).toBe(false);
    begin();
    expect(store.observe(capture(), said)).toBe(true);
    store.setLearning(false);
    expect(store.observe(capture(), said)).toBe(false);
    expect(store.getSnapshot()).toMatchObject({ accepted: 1, rejected: 0 });
  });

  it.each([
    ['JARVIS was speaking', { overlapped: true }, said],
    ['did not sound like you', { prints: theirs }, said],
    ['to be sure it was you', { prints: [] }, said],
    ['background noise', { measurement: measurement({ clarity: 8 }) }, said],
    ['repeated what JARVIS', {}, 'your train leaves at nine from platform two'],
    ['private', {}, 'my password is hunter2 please keep it'],
  ])('never learns when it %s', (reason, change, text) => {
    begin();
    store.noteSpoken('Your train leaves at nine from platform two.');
    expect(store.observe(capture(change), text)).toBe(false);
    const { rejected, observations, events } = store.getSnapshot();
    expect(rejected).toBe(1);
    expect(observations).toHaveLength(0);
    expect(events[0].detail).toContain(reason);
  });

  it('restores an earlier version, and can go forward again', () => {
    begin();
    for (let i = 0; i < 5; i++) store.observe(capture({ measurement: measurement({ pitchHz: 120 + i }) }), said);
    store.restore(1);
    expect(store.getSnapshot().observations).toHaveLength(1);
    store.restore(2);
    expect(store.getSnapshot().observations).toHaveLength(5);
  });

  it('really forgets a deleted observation, in every version', () => {
    begin();
    store.observe(capture(), said);
    store.observe(capture(), 'something else that I happened to say');
    store.deleteObservation(1);
    store.restore(1);
    expect(store.getSnapshot().observations).toHaveLength(0);
    expect(localStorage.getItem('jarvis_voice_profile_test')).not.toContain(said);
  });

  it('lets corrections win and survive a reload and clearing', () => {
    begin();
    store.observe(capture(), said);
    store.correctTrait('pitch', 99);
    store.clearHistory();
    expect(new VoiceProfileStore('test').getSnapshot().profile.traits.pitch).toMatchObject({ value: 99, corrected: true });
    store.reset();
    expect(store.getSnapshot()).toMatchObject({ speaker: null, learning: false, profile: { traits: {} } });
  });

  it('learns only from approved recordings that could be the user', () => {
    expect(store.learnFromRecording('a', measurement({ pitchHz: 100 }))).toContain('recognise you');
    begin();
    expect(store.learnFromRecording('a', measurement({ pitchHz: 250 }))).toContain('did not sound');
    expect(store.learnFromRecording('a', measurement({ pitchHz: 102 }))).toBeNull();
    store.forgetRecording('a');
    expect(store.getSnapshot().observations).toHaveLength(0);
  });

  it('asks for interpretation only after enough new speech', () => {
    begin();
    for (let i = 0; i < 7; i++) store.observe(capture(), said);
    expect(store.dueForInterpretation()).toBeNull();
    store.observe(capture(), said);
    expect(store.dueForInterpretation()).toHaveLength(8);
    vi.useFakeTimers({ now: Date.now() + 10 });
    store.addInterpretation({ formality: 0.2, directness: 0.9, humour: 0.1, sarcasm: 0, tendencies: [] });
    vi.useRealTimers();
    expect(store.dueForInterpretation()).toBeNull();
    expect(styleNote(store.getSnapshot())).toContain('direct');
  });
});

describe('applying the profile', () => {
  const profile = buildProfile([], { traits: { pace: 180 }, manner: {}, hidden: [] }, []);
  const clone = { voiceId: 'v', kind: 'instant' as const, ready: true };

  it('matches pace within natural limits, and only once the clone is measured', () => {
    expect(personalRate(profile, clone)).toBe(1);
    expect(personalRate(profile, { ...clone, pace: 170 })).toBeCloseTo(1.06, 2);
    expect(personalRate(profile, { ...clone, pace: 100 })).toBe(1.15);
  });

  it('says nothing about style until something is established or when mirroring is off', () => {
    const empty = buildProfile([], { traits: {}, manner: {}, hidden: [] }, []);
    expect(styleNote({ mirror: true, profile: empty, quirks: '' })).toBe('');
    const direct = buildProfile([], { traits: {}, manner: { directness: 0.9 }, hidden: [] }, []);
    expect(styleNote({ mirror: false, profile: direct, quirks: '' })).toBe('');
    expect(styleNote({ mirror: false, profile: direct, quirks: ' I say bro ' })).toBe('My quirks, in my own words: I say bro');
  });

  it('shows words without cues, and lets the voice perform only known ones', () => {
    expect(withoutCues('[laughs] Okay so, that broke [sighs], again. See [1].')).toBe('Okay so, that broke, again. See [1].');
    expect(onlyCues('[laughs] See [note] and [gunshot].')).toBe('[laughs] See note and gunshot.');
  });

  it('puts an accent on an instant clone but not on a professional one', () => {
    const state = { ...new VoiceProfileStore('accent').getSnapshot(), accent: 'Scottish' as const };
    expect(personalDelivery(state, clone)).toMatchObject({ expressive: true, accent: 'Scottish' });
    const trained = personalDelivery(state, { ...clone, kind: 'professional' });
    expect(trained.expressive).toBe(false);
    expect(trained.accent).toBeUndefined();
  });

  it('replaces whole words only', () => {
    expect(applyPronunciations('Niamh met Niamhs.', [{ word: 'niamh', sayAs: 'Neev' }])).toBe('Neev met Niamhs.');
  });
});

describe('recordings', () => {
  it('judges what is fit to clone from', () => {
    expect(judge({ seconds: 3, measurement: measurement() }).usable).toBe(false);
    expect(judge({ seconds: 20, measurement: null }).usable).toBe(false);
    expect(judge({ seconds: 20, measurement: measurement({ clipping: 0.1 }) }).usable).toBe(false);
    expect(judge({ seconds: 20, measurement: measurement() })).toEqual({ usable: true, text: 'Clear' });
  });

  it('writes a valid WAV file', async () => {
    const wav = toWav(new Float32Array([0, 1, -1]), 48_000);
    const view = new DataView(await wav.arrayBuffer());
    expect(view.byteLength).toBe(50);
    expect([view.getUint32(24, true), view.getInt16(46, true), view.getInt16(48, true)]).toEqual([48_000, 32767, -32767]);
    expect(peaksOf(new Float32Array([0, 0.5, 0, 1]), 2)).toEqual([0.5, 1]);
  });
});

describe('fitting recordings into a hosted upload', () => {
  it('keeps clips in order, cuts the one that crosses the limit, and drops scraps', () => {
    expect(shareOut([30, 60, 20], 80, 5)).toEqual([30, 50, 0]);
    expect(shareOut([78, 60], 80, 5)).toEqual([78, 0]);
    expect(shareOut([10, 10], 80, 5)).toEqual([10, 10]);
  });
});
