import React, { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { canAnalyseMic } from '../../hooks/useAssistant';
import type { ServerStatus } from '../../services/AssistantService';
import { recordings, type Recording } from '../../voiceprofile/recordings';
import type { VoiceProfileStore } from '../../voiceprofile/VoiceProfileStore';
import StatusRow from '../hud/StatusRow';
import Switch from '../hud/Switch';
import CloneSetup from '../voice/CloneSetup';
import Compare from '../voice/Compare';
import Delivery from '../voice/Delivery';
import Enrolment from '../voice/Enrolment';
import LearningHistory from '../voice/LearningHistory';
import ProfileView from '../voice/ProfileView';
import RecordingsView from '../voice/RecordingsView';
import DockPanel from './DockPanel';

interface VoicePanelProps {
  store: VoiceProfileStore;
  server: ServerStatus | null;
  /** Stops JARVIS speaking or listening, so that a recording holds only the user. */
  onQuiet: () => void;
  onClose: () => void;
}

const TABS = ['Voice', 'Recordings', 'Profile', 'History'] as const;

const VoicePanel: React.FC<VoicePanelProps> = ({ store, server, onQuiet, onClose }) => {
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const [tab, setTab] = useState<(typeof TABS)[number]>('Voice');
  const [enrolling, setEnrolling] = useState(false);
  const [items, setItems] = useState<Recording[]>([]);
  const [problem, setProblem] = useState('');
  const { learning, speaker, events, versions } = state;

  const refresh = useCallback(async () => {
    try {
      setItems(await recordings.list());
    } catch {
      setProblem('This browser does not allow recordings to be stored, for example in a private window.');
    }
  }, []);
  useEffect(() => void refresh(), [refresh]);

  const latest = events[0];
  return (
    <DockPanel title="Voice" side="left" onClose={onClose}>
      <div role="group" aria-label="Voice views" className="flex gap-1 px-4 pb-3">
        {TABS.map((name) => (
          <button key={name} aria-pressed={tab === name} onClick={() => setTab(name)} className="tab">
            {name}
          </button>
        ))}
      </div>
      {(problem || !state.saved) && (
        <p role="alert" className="note px-5 pb-3 !text-signal-warn">
          {problem || 'This browser refused to store the last change, so it will be lost when you close the page.'}
        </p>
      )}

      {tab === 'Voice' && (
        <div className="flex-1 space-y-7 overflow-y-auto px-5 pb-6 pt-1">
          <section className="space-y-3.5">
            <h3 className="heading">Learning</h3>
            {!canAnalyseMic() && (
              <p className="note">Phones do not let JARVIS measure your voice while listening, so it learns only on a computer.</p>
            )}
            {!speaker && !enrolling && (
              <>
                <p className="note">
                  First, JARVIS needs to recognise you, so that it never learns from anyone else or from itself. It takes about
                  half a minute.
                </p>
                <button onClick={() => setEnrolling(true)} className="text-button">
                  Teach JARVIS my voice
                </button>
              </>
            )}
            {enrolling && <Enrolment store={store} onQuiet={onQuiet} onDone={() => setEnrolling(false)} />}
            {speaker && !enrolling && (
              <>
                <Switch label="Learn from how I speak" checked={learning} onChange={(on) => store.setLearning(on)} />
                <Switch label="Mirror my style and pace" checked={state.mirror} onChange={(mirror) => store.update({ mirror })} />
                <dl className="space-y-2.5">
                  <StatusRow
                    label="Status"
                    value={learning ? 'Learning' : state.accepted > 0 ? 'Paused' : 'Off'}
                    tone={learning ? 'ok' : 'idle'}
                  />
                  <StatusRow label="Accepted" value={`${state.accepted} observations`} tone="active" />
                  <StatusRow label="Rejected" value={`${state.rejected} observations`} tone="idle" />
                  <StatusRow label="Profile version" value={versions[0] ? String(versions[0].number) : 'None yet'} tone="active" />
                </dl>
                {latest && (
                  <p className="note">
                    Last, at {new Date(latest.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}:{' '}
                    {latest.accepted ? 'learned' : 'ignored.'} {latest.detail}.
                  </p>
                )}
                <p className="note">
                  When this is on, spoken messages are measured in this browser. The sound is not kept; the words are, until you
                  delete them, and about every eight messages Claude reads the recent ones to describe your manner.
                </p>
                <button onClick={() => setEnrolling(true)} className="link-button -ml-2">
                  Teach JARVIS my voice again
                </button>
              </>
            )}
          </section>
          <section>
            <h3 className="heading">Voice identity</h3>
            <CloneSetup store={store} state={state} server={server} items={items} onChange={refresh} onQuiet={onQuiet} />
          </section>
          {state.clone && (
            <section className="space-y-3.5">
              <h3 className="heading">Accent and quirks</h3>
              <Delivery store={store} state={state} />
            </section>
          )}
          {state.clone && (
            <section className="space-y-3.5">
              <h3 className="heading">Test and compare</h3>
              <Switch
                label="JARVIS speaks in my voice"
                checked={state.usePersonalVoice}
                onChange={(usePersonalVoice) => store.update({ usePersonalVoice })}
              />
              <Compare store={store} state={state} items={items} onQuiet={onQuiet} />
            </section>
          )}
        </div>
      )}
      {tab === 'Recordings' && <RecordingsView store={store} state={state} items={items} onChange={refresh} onQuiet={onQuiet} />}
      {tab === 'Profile' && <ProfileView store={store} state={state} />}
      {tab === 'History' && <LearningHistory store={store} state={state} />}
    </DockPanel>
  );
};

export default VoicePanel;
