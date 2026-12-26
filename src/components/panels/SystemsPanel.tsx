import React, { useEffect, useState } from 'react';
import type { AudioSource } from '../../audio/AudioEngine';
import { audioEngine } from '../../audio/AudioEngine';
import type { MicState, ModelLink } from '../../hooks/useAssistant';
import { renderStats } from '../../scene/drive';
import type { Preferences } from '../../services/preferences';
import type { AssistantState } from '../../types/assistant';
import { browserVoiceAvailable } from '../../voice/browserVoice';
import ActivityList from '../hud/ActivityList';
import { micRow, modelRow, STATE_ROW } from '../hud/labels';
import StatusRow from '../hud/StatusRow';
import DockPanel from './DockPanel';

interface SystemsPanelProps {
  state: AssistantState;
  modelLink: ModelLink;
  online: boolean;
  mic: MicState;
  voiceInputSupported: boolean;
  voiceConfigured: boolean;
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

const Toggle: React.FC<{ label: string; checked: boolean; onChange: (value: boolean) => void }> = ({
  label,
  checked,
  onChange,
}) => (
  <label className="flex cursor-pointer items-center justify-between gap-4">
    <span className="label">{label}</span>
    <input
      type="checkbox"
      role="switch"
      checked={checked}
      onChange={(event) => onChange(event.target.checked)}
      className="switch"
    />
  </label>
);

const SystemsPanel: React.FC<SystemsPanelProps> = ({
  state,
  modelLink,
  online,
  mic,
  voiceInputSupported,
  voiceConfigured,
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
              value={!preferences.speak ? 'Muted' : streamed ? 'ElevenLabs' : browserVoiceAvailable() ? 'Browser' : 'Unsupported'}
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
            <Toggle label="Speak replies" checked={preferences.speak} onChange={(speak) => onChange({ speak })} />
            {voiceConfigured ? (
              <Toggle
                label="Use ElevenLabs voice"
                checked={preferences.preferStreamed}
                onChange={(preferStreamed) => onChange({ preferStreamed })}
              />
            ) : (
              <p className="note">
                ElevenLabs is not connected. Set ELEVENLABS_API_KEY and ELEVENLABS_VOICE_ID on the server for a
                streamed voice that the entity can follow by its real spectrum.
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

        <section>
          <h3 className="heading">Startup</h3>
          <div className="space-y-3.5">
            <Toggle
              label="Play startup sequence"
              checked={preferences.startup}
              onChange={(startup) => onChange({ startup })}
            />
            <Toggle label="Startup sound" checked={preferences.sound} onChange={(sound) => onChange({ sound })} />
          </div>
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
