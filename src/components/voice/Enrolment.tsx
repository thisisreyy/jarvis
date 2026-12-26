import React, { useEffect, useRef, useState } from 'react';
import { audioEngine } from '../../audio/AudioEngine';
import { MicrophoneTap } from '../../voiceprofile/MicrophoneTap';
import { ENROLMENT_PASSAGE } from '../../voiceprofile/scripts';
import type { VoiceProfileStore } from '../../voiceprofile/VoiceProfileStore';
import { LiveWaveform } from './Waveform';

/** Uses the listening microphone, with its processing, because that is what will be compared with it later. */
const Enrolment: React.FC<{ store: VoiceProfileStore; onQuiet: () => void; onDone: () => void }> = ({ store, onQuiet, onDone }) => {
  const [live, setLive] = useState<AnalyserNode | null>(null);
  const [problem, setProblem] = useState('');
  const opened = useRef(false);
  const session = useRef<{ tap: MicrophoneTap; disconnect: () => void } | null>(null);

  const end = () => {
    session.current?.tap.discard();
    session.current?.disconnect();
    // Also cancels a permission prompt that is still open.
    if (opened.current) audioEngine.stopMicrophone();
    opened.current = false;
    session.current = null;
    setLive(null);
  };
  useEffect(() => end, []);

  const begin = async () => {
    onQuiet();
    setProblem('');
    opened.current = true;
    if (!(await audioEngine.startMicrophone())) return setProblem('The microphone is unavailable, or permission was refused.');
    const tap = new MicrophoneTap();
    const view = audioEngine.tapMicrophone();
    if (!tap.start() || !view) {
      end();
      return setProblem('The microphone could not be measured.');
    }
    session.current = { tap, disconnect: view.disconnect };
    setLive(view.node);
  };

  const finish = () => {
    const capture = session.current?.tap.finish();
    end();
    if (!capture) return;
    if (capture.overlapped) return setProblem('JARVIS made a sound while you were reading. Please try again.');
    if (store.enrol(capture)) onDone();
    else setProblem('Not enough clear speech was heard. Read the whole passage at your normal volume.');
  };

  return (
    <div className="panel-inset space-y-3 p-4">
      <p className="note">Read this aloud as you would to a friend. Only measurements are kept, not the sound.</p>
      <p className="text-sm leading-relaxed text-ink">{ENROLMENT_PASSAGE}</p>
      {live && <LiveWaveform analyser={live} />}
      {problem && (
        <p role="alert" className="note !text-signal-warn">
          {problem}
        </p>
      )}
      <div className="flex gap-2">
        <button onClick={live ? finish : () => void begin()} className="text-button">
          {live ? 'I have finished' : 'Start reading'}
        </button>
        <button onClick={onDone} className="link-button">
          Cancel
        </button>
      </div>
    </div>
  );
};

export default Enrolment;
