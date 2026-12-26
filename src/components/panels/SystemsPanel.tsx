import React, { useEffect, useState } from 'react';
import type { AudioSource } from '../../audio/AudioEngine';
import { audioEngine } from '../../audio/AudioEngine';
import { canAnalyseMic, type MicState, type ModelLink } from '../../hooks/useAssistant';
import { renderStats } from '../../scene/drive';
import type { Preferences } from '../../services/preferences';
import type { AssistantState } from '../../types/assistant';
import { browserVoiceAvailable } from '../../voice/browserVoice';
import ActivityList from '../hud/ActivityList';
import { micRow, modelRow, STATE_ROW } from '../hud/labels';
import StatusRow from '../hud/StatusRow';
import Switch from '../hud/Switch';
import DockPanel from './DockPanel';

interface SystemsPanelProps {
  state: AssistantState;
  modelLink: ModelLink;
  online: boolean;
  mic: MicState;
  voiceInputSupported: boolean;
  voiceConfigured: boolean;
  personalVoice: boolean;
  /** JARVIS has been taught to recognise the user. */
  enrolled: boolean;
  preferences: Preferences;
  onChange: (change: Partial<Preferences>) => void;
  onClose: () => void;
}

const SOURCE_LABEL: Record<AudioSource, string> = {
  none: 'Silent',
  microphone: 'Microphone spectrum',
  'voice-stream': 'Output spectrum',
  'word-timing': 'Word timing',
};

function useTelemetry() {
  const read = () => ({ ...renderStats, source: audioEngine.source });
  const [telemetry, setTelemetry] = useState(read);
  useEffect(() => {
    const id = setInterval(() => setTelemetry(read()), 500);
    return () => clearInterval(id);
  }, []);
  return telemetry;
}

function useBrowserVoices(): SpeechSynthesisVoice[] {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  useEffect(() => {
    if (!browserVoiceAvailable()) return;
    // The list loads asynchronously and is often empty at first.
    const update = () => setVoices(speechSynthesis.getVoices().filter((voice) => voice.lang.startsWith('en')));
    update();
    speechSynthesis.addEventListener('voiceschanged', update);
    return () => speechSynthesis.removeEventListener('voiceschanged', update);
  }, []);
  return voices;
}

const SystemsPanel: React.FC<SystemsPanelProps> = ({
  state,
  modelLink,
  online,
  mic,
  voiceInputSupported,
  voiceConfigured,
  personalVoice,
  enrolled,
  preferences,
  onChange,
  onClose,
}) => {
  const telemetry = useTelemetry();
  const voices = useBrowserVoices();
  const streamed = voiceConfigured && preferences.preferStreamed;

  return (
    <DockPanel title="Systems" side="left" onClose={onClose}>
      <div className="flex-1 space-y-7 overflow-y-auto px-5 pb-6 pt-1">
        <section>
          <h3 className="heading">Telemetry</h3>
          <dl className="space-y-2.5">
            <StatusRow label="Assistant" {...STATE_ROW[state]} />
            <StatusRow label="Language model" {...modelRow(modelLink, online)} />
            <StatusRow
              label="Voice"
              value={!preferences.speak ? 'Muted' : streamed ? (personalVoice ? 'Your voice' : 'ElevenLabs') : browserVoiceAvailable() ? 'Browser' : 'Unsupported'}
              tone={preferences.speak ? 'active' : 'idle'}
            />
            <StatusRow label="Microphone" {...micRow(mic, voiceInputSupported)} />
            <StatusRow
              label="Entity follows"
              value={SOURCE_LABEL[telemetry.source]}
              tone={telemetry.source === 'none' ? 'idle' : 'active'}
            />
            {telemetry.fps > 0 && (
              <StatusRow
                label="Rendering"
                value={`${telemetry.fps} fps, ${telemetry.drawCalls} draws`}
                tone={telemetry.fps >= 50 ? 'ok' : 'warn'}
              />
            )}
          </dl>
        </section>

        <section>
          <h3 className="heading">Voice</h3>
          <div className="space-y-3.5">
            <Switch label="Speak replies" checked={preferences.speak} onChange={(speak) => onChange({ speak })} />
            {voiceConfigured ? (
              <Switch
                label="Use ElevenLabs voice"
                checked={preferences.preferStreamed}
                onChange={(preferStreamed) => onChange({ preferStreamed })}
              />
            ) : (
              <p className="note">
                Using the browser’s built-in voice. For a natural one, add your ElevenLabs key to the .env file and restart.
                Then clone your own in the Voice panel, or add a voice ID to .env as well.
              </p>
            )}
            {!streamed && voices.length > 0 && (
              <label className="flex items-center justify-between gap-4">
                <span className="label shrink-0">Browser voice</span>
                <select
                  value={preferences.browserVoice}
                  onChange={(event) => onChange({ browserVoice: event.target.value })}
                  className="select"
                >
                  <option value="">Automatic (British)</option>
                  {voices.map((voice) => (
                    <option key={voice.voiceURI} value={voice.name}>
                      {voice.name} ({voice.lang})
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="flex items-center justify-between gap-4">
              <span className="label shrink-0">Speaking rate</span>
              <input
                type="range"
                min={0.7}
                max={1.2}
                step={0.05}
                value={preferences.rate}
                onChange={(event) => onChange({ rate: Number(event.target.value) })}
                className="slider"
              />
              <span className="readout w-10 text-right">{preferences.rate.toFixed(2)}</span>
            </label>
          </div>
        </section>

        {voiceInputSupported && canAnalyseMic() && (
          <section>
            <h3 className="heading">Microphone</h3>
            <div className="space-y-3.5">
              <Switch label="Stay on after I press it" checked={preferences.handsFree} onChange={(handsFree) => onChange({ handsFree })} />
              {preferences.handsFree && enrolled && (
                <Switch label="Ignore other voices" checked={preferences.onlyMyVoice} onChange={(onlyMyVoice) => onChange({ onlyMyVoice })} />
              )}
              <p className="note">
                {preferences.handsFree
                  ? `Sound stays on this computer until it seems to be a voice. Your browser’s speech service then turns it into text, and anything unclear is dropped.${enrolled ? '' : ' To have other voices ignored, teach JARVIS yours in the Voice panel.'}`
                  : 'Each press takes one message.'}
              </p>
            </div>
          </section>
        )}

        <section>
          <h3 className="heading">Startup</h3>
          <div className="space-y-3.5">
            <Switch
              label="Play startup sequence"
              checked={preferences.startup}
              onChange={(startup) => onChange({ startup })}
            />
            <Switch label="Startup sound" checked={preferences.sound} onChange={(sound) => onChange({ sound })} />
          </div>
        </section>

        <section>
          <h3 className="heading">Connected applications</h3>
          <p className="note">None yet.</p>
        </section>

        <section>
          <h3 className="heading">Activity this session</h3>
          <ActivityList limit={12} />
        </section>
      </div>
    </DockPanel>
  );
};

export default SystemsPanel;
