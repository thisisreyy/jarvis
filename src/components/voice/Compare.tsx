import React, { useEffect, useRef, useState } from 'react';
import { Play, Square } from 'lucide-react';
import { requestSpeech } from '../../voice/streamedVoice';
import type { Measurement } from '../../voiceprofile/acoustics';
import { wordsOf } from '../../voiceprofile/language';
import { applyPronunciations, expressiveness, personalRate } from '../../voiceprofile/personalise';
import { playClip } from '../../voiceprofile/playClip';
import { decode, measureSamples, peaksOf, type Recording } from '../../voiceprofile/recordings';
import { TEST_LINE } from '../../voiceprofile/scripts';
import type { VoiceProfileStore, VoiceState } from '../../voiceprofile/VoiceProfileStore';
import { StillWaveform } from './Waveform';

interface Clip {
  blob: Blob;
  peaks: number[];
  measurement: Measurement | null;
}

const ROWS: [string, (m: Measurement) => string][] = [
  ['Pitch', (m) => `${m.pitchHz.toFixed(0)} Hz`],
  ['Pitch movement', (m) => `${m.pitchRange.toFixed(1)} st`],
  ['Pauses', (m) => `${(m.pauses / (m.spanMs / 60_000)).toFixed(0)} / min`],
  ['Speech length', (m) => `${(m.spanMs / 1000).toFixed(1)} s`],
];

/** Says something in the cloned voice, beside a recording of the user saying the same thing. */
const Compare: React.FC<{ store: VoiceProfileStore; state: VoiceState; items: Recording[]; onQuiet: () => void }> = ({
  store,
  state,
  items,
  onQuiet,
}) => {
  const originals = items.filter((item) => item.script);
  const [against, setAgainst] = useState('');
  const [line, setLine] = useState(TEST_LINE);
  const [clip, setClip] = useState<Clip | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [playing, setPlaying] = useState<'original' | 'clone' | null>(null);
  const stop = useRef(() => {});
  const request = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      stop.current();
      request.current?.abort();
    },
    [],
  );

  const { clone, profile, mirror, pronunciations } = state;
  const original = originals.find((item) => item.id === against);
  if (!clone?.ready) return <p className="note">Available once your cloned voice is ready.</p>;

  const play = async (which: 'original' | 'clone', blob: Blob) => {
    if (playing === which) return stop.current();
    onQuiet();
    setPlaying(which);
    try {
      stop.current = await playClip(blob, () => setPlaying((current) => (current === which ? null : current)));
    } catch {
      setPlaying(null);
      setProblem('That could not be played.');
    }
  };

  const generate = async () => {
    setProblem('');
    setBusy(true);
    const controller = new AbortController();
    request.current = controller;
    try {
      const text = original?.script ?? line.trim();
      const rate = mirror ? personalRate(profile, clone) : 1;
      const response = await requestSpeech(
        applyPronunciations(text, pronunciations),
        { rate, style: 'conversational', voiceId: clone.voiceId, expressiveness: (mirror ? expressiveness(profile) : null) ?? undefined },
        controller.signal,
      );
      const blob = await response.blob();
      const samples = await decode(blob);
      const measurement = await measureSamples(samples, 48_000);
      const next = { blob, peaks: peaksOf(samples), measurement };
      if (controller.signal.aborted) return;
      if (measurement) store.noteClonePace(clone.voiceId, wordsOf(text).length / (measurement.spanMs / 60_000) / rate);
      setClip(next);
      await play('clone', blob);
    } catch {
      if (!controller.signal.aborted) setProblem('ElevenLabs could not generate speech with this voice. The server log has the details.');
    } finally {
      setBusy(false);
    }
  };

  const row = (which: 'original' | 'clone', label: string, blob: Blob, peaks: number[]) => (
    <div className="flex items-center gap-2">
      <button onClick={() => void play(which, blob)} aria-label={`${playing === which ? 'Stop' : 'Play'} ${label}`} className="icon-button">
        {playing === which ? <Square size={14} /> : <Play size={14} />}
      </button>
      <span className="label w-16 shrink-0">{label}</span>
      <StillWaveform peaks={peaks} tone={which === 'clone' ? 'iris' : 'ice'} />
    </div>
  );

  return (
    <div className="space-y-3">
      <label className="flex items-center gap-4">
        <span className="label shrink-0">Compare with</span>
        <select
          value={original ? against : ''}
          onChange={(event) => {
            setAgainst(event.target.value);
            setClip(null);
          }}
          className="select"
        >
          <option value="">Nothing, just say a line</option>
          {originals.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}, {Math.round(item.seconds)} s
            </option>
          ))}
        </select>
      </label>
      {original ? (
        row('original', 'You', original.blob, original.peaks)
      ) : (
        <input value={line} maxLength={300} onChange={(event) => setLine(event.target.value)} aria-label="Line to say" className="input" />
      )}
      {clip && row('clone', 'Clone', clip.blob, clip.peaks)}
      {clip?.measurement && original?.measurement && (
        <table className="w-full text-left">
          <thead>
            <tr className="label">
              <th className="font-normal">Measured</th>
              <th className="text-right font-normal">You</th>
              <th className="text-right font-normal">Clone</th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map(([label, show]) => (
              <tr key={label}>
                <th className="label py-1 font-normal">{label}</th>
                <td className="readout text-right">{show(original.measurement!)}</td>
                <td className="readout text-right">{show(clip.measurement!)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <button onClick={() => void generate()} disabled={busy || (!original && !line.trim())} className="text-button disabled:opacity-50">
        {busy ? 'Generating' : original ? 'Say the same in my cloned voice' : 'Test my cloned voice'}
      </button>
      {problem && (
        <p role="alert" className="note !text-signal-warn">
          {problem}
        </p>
      )}
    </div>
  );
};

export default Compare;
