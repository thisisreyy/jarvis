import React, { useEffect, useRef, useState } from 'react';
import { Play, Square, Trash2, Upload } from 'lucide-react';
import { playClip } from '../../voiceprofile/playClip';
import { importFile, judge, recordings, toRecording, type Recording } from '../../voiceprofile/recordings';
import { SCRIPTS } from '../../voiceprofile/scripts';
import type { VoiceProfileStore, VoiceState } from '../../voiceprofile/VoiceProfileStore';
import { VoiceRecorder } from '../../voiceprofile/VoiceRecorder';
import Confirm from '../hud/Confirm';
import { LiveWaveform, StillWaveform } from './Waveform';

interface RecordingsViewProps {
  store: VoiceProfileStore;
  state: VoiceState;
  items: Recording[];
  onChange: () => Promise<void>;
  onQuiet: () => void;
}

const RecordingsView: React.FC<RecordingsViewProps> = ({ store, state, items, onChange, onQuiet }) => {
  const [script, setScript] = useState(0);
  const [live, setLive] = useState<AnalyserNode | null>(null);
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const [mine, setMine] = useState(false);
  const [playing, setPlaying] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const recorder = useRef<VoiceRecorder | null>(null);
  const stopPlaying = useRef(() => {});
  useEffect(
    () => () => {
      recorder.current?.cancel();
      stopPlaying.current();
    },
    [],
  );

  const attempt = async (label: string, act: () => Promise<void>) => {
    setProblem('');
    setBusy(label);
    try {
      await act();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'That did not work.');
    } finally {
      setBusy('');
    }
  };

  const start = () =>
    attempt('Opening the microphone', async () => {
      onQuiet();
      stopPlaying.current();
      const next = new VoiceRecorder();
      recorder.current = next;
      await next.start();
      setLive(next.analyser);
    });

  const finish = () =>
    attempt('Checking the recording', async () => {
      setLive(null);
      const samples = await recorder.current!.stop();
      const { name, text } = SCRIPTS[script];
      await recordings.save(await toRecording({ name, origin: 'recorded', script: text }, samples));
      await onChange();
    });

  const upload = (files: FileList) =>
    attempt('Checking the files', async () => {
      const problems: string[] = [];
      for (const file of files) {
        await importFile(file)
          .then(recordings.save)
          .catch((error: Error) => problems.push(error.message));
      }
      await onChange();
      if (problems.length > 0) throw new Error(problems.join(' '));
    });

  const togglePlay = async (item: Recording) => {
    if (playing === item.id) return stopPlaying.current();
    onQuiet();
    setPlaying(item.id);
    try {
      stopPlaying.current = await playClip(item.blob, () => setPlaying((current) => (current === item.id ? null : current)));
    } catch {
      setPlaying(null);
      setProblem('That recording could not be played.');
    }
  };

  return (
    <div className="flex-1 space-y-7 overflow-y-auto px-5 pb-6 pt-1">
      <section className="space-y-3">
        <h3 className="heading">Record</h3>
        <div role="group" aria-label="Script" className="-ml-2 flex gap-1">
          {SCRIPTS.map(({ name }, i) => (
            <button key={name} aria-pressed={script === i} disabled={live !== null} onClick={() => setScript(i)} className="tab">
              {name}
            </button>
          ))}
        </div>
        <p className="panel-inset p-4 text-sm leading-relaxed text-ink">{SCRIPTS[script].text}</p>
        {live && <LiveWaveform analyser={live} />}
        <button onClick={() => void (live ? finish() : start())} disabled={busy !== ''} className="text-button disabled:opacity-50">
          {busy || (live ? 'Finish recording' : 'Record this')}
        </button>
        <p className="note">
          Use a quiet room and your normal voice. One to two minutes is enough for an instant clone; a professional one needs
          at least 30 minutes, best uploaded.
        </p>
      </section>

      <section className="space-y-3">
        <h3 className="heading">Upload</h3>
        <label className="label flex items-start gap-2.5">
          <input type="checkbox" checked={mine} onChange={(event) => setMine(event.target.checked)} className="checkbox mt-0.5" />
          These recordings contain only my own voice, not anyone else’s or JARVIS’s.
        </label>
        <label
          className={`text-button inline-flex items-center gap-2 focus-within:outline focus-within:outline-2 focus-within:outline-ice ${mine && !busy ? 'cursor-pointer' : 'cursor-not-allowed opacity-50'}`}
        >
          <Upload size={14} /> Choose files
          <input
            type="file"
            accept="audio/*"
            multiple
            disabled={!mine || busy !== ''}
            className="sr-only"
            onChange={(event) => {
              if (event.target.files?.length) void upload(event.target.files);
              event.target.value = '';
            }}
          />
        </label>
        <p className="note">Up to 10 minutes and 60 MB each.</p>
      </section>
      {problem && (
        <p role="alert" className="note !text-signal-warn">
          {problem}
        </p>
      )}

      <section>
        <h3 className="heading">Your recordings</h3>
        {items.length === 0 && <p className="note">None yet. They stay in this browser until you create a clone from them.</p>}
        <ul className="space-y-3">
          {items.map((item) => {
            const verdict = judge(item);
            const learned = state.observations.some((observation) => observation.recordingId === item.id);
            return (
              <li key={item.id} className="panel-inset space-y-2 p-3">
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => void togglePlay(item)}
                    aria-label={`${playing === item.id ? 'Stop' : 'Play'} ${item.name}`}
                    className="icon-button"
                  >
                    {playing === item.id ? <Square size={14} /> : <Play size={14} />}
                  </button>
                  <span className="min-w-0 flex-1 truncate text-sm text-ink">{item.name}</span>
                  <span className="readout">{Math.round(item.seconds)} s</span>
                  <button
                    onClick={() => setDeleting(item.id)}
                    aria-label={`Delete ${item.name}`}
                    className="icon-button hover:!text-signal-alert"
                  >
                    <Trash2 size={14} strokeWidth={1.6} />
                  </button>
                </div>
                <StillWaveform peaks={item.peaks} />
                <div className="flex items-center justify-between gap-3">
                  <span className={`label ${verdict.usable ? '' : '!text-signal-warn'}`}>{verdict.text}</span>
                  {learned ? (
                    <span className="label">In your profile</span>
                  ) : (
                    verdict.usable &&
                    state.speaker && (
                      <button
                        onClick={() => {
                          const reason = store.learnFromRecording(item.id, item.measurement);
                          setProblem(reason ? `Not learned from: ${reason.toLowerCase()}.` : '');
                        }}
                        className="link-button shrink-0"
                      >
                        Learn from this
                      </button>
                    )
                  )}
                </div>
                {deleting === item.id && (
                  <Confirm
                    question={`Delete “${item.name}” and what was learned from it?${item.sentTo ? ' The copy already sent to ElevenLabs stays there.' : ''} This cannot be undone.`}
                    action="Delete"
                    onCancel={() => setDeleting(null)}
                    onConfirm={() => {
                      if (playing === item.id) stopPlaying.current();
                      setDeleting(null);
                      void recordings.remove(item.id).then(() => {
                        store.forgetRecording(item.id);
                        return onChange();
                      });
                    }}
                  />
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
};

export default RecordingsView;
