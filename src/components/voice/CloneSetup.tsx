import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { ServerStatus } from '../../services/AssistantService';
import { judge, recordings, toFile, toHostedFiles, toWav, type Recording } from '../../voiceprofile/recordings';
import { getVisitorKey, isReady, mayUsePersonalVoice, setPasscode, setVisitorKey, voiceApi, type CloneStatus } from '../../voiceprofile/voiceApi';
import type { Clone, VoiceProfileStore, VoiceState } from '../../voiceprofile/VoiceProfileStore';
import { VoiceRecorder } from '../../voiceprofile/VoiceRecorder';
import Confirm from '../hud/Confirm';
import StatusRow from '../hud/StatusRow';
import VisitorKey from './VisitorKey';
import { LiveWaveform } from './Waveform';

interface CloneSetupProps {
  store: VoiceProfileStore;
  state: VoiceState;
  server: ServerStatus | null;
  items: Recording[];
  onChange: () => Promise<void>;
  onQuiet: () => void;
}

const TRAINING: Record<string, string> = {
  not_started: 'Not trained yet',
  queued: 'Waiting to train',
  fine_tuning: 'Training',
  fine_tuned: 'Trained',
  failed: 'Training failed',
  delayed: 'Training delayed',
};
const KIND: Record<Clone['kind'], string> = { instant: 'Instant clone', professional: 'Professional clone', existing: 'Voice from your account' };
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}`;

const CloneSetup: React.FC<CloneSetupProps> = ({ store, state, server, items, onChange, onQuiet }) => {
  const { clone } = state;
  const [status, setStatus] = useState<CloneStatus | null>(null);
  const [busy, setBusy] = useState('');
  const [problem, setProblem] = useState('');
  const [code, setCode] = useState('');
  const [name, setName] = useState('My voice');
  const [language, setLanguage] = useState('en');
  const [voiceId, setVoiceId] = useState('');
  const [consent, setConsent] = useState(false);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [captcha, setCaptcha] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [live, setLive] = useState<AnalyserNode | null>(null);
  const [disconnecting, setDisconnecting] = useState(false);
  const recorder = useRef<VoiceRecorder | null>(null);
  const allowed = mayUsePersonalVoice(server);
  const visiting = getVisitorKey() !== '';

  useEffect(() => () => recorder.current?.cancel(), []);
  useEffect(() => () => void (captcha && URL.revokeObjectURL(captcha)), [captcha]);

  const attempt = async (label: string, act: () => Promise<void>) => {
    setProblem('');
    setBusy(label);
    try {
      await act();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'That step failed.');
    } finally {
      setBusy('');
    }
  };

  const check = useCallback(
    async (id: string, kind: Clone['kind'] | null) => {
      const latest = await voiceApi.status(id);
      setStatus(latest);
      const previous = store.getSnapshot().clone;
      store.update({
        clone: {
          ...(previous?.voiceId === id ? previous : {}),
          voiceId: id,
          kind: kind ?? (latest.category === 'professional' ? 'professional' : latest.category === 'cloned' ? 'instant' : 'existing'),
          ready: isReady(latest),
        },
      });
    },
    [store],
  );

  const id = clone?.voiceId;
  const kind = clone?.kind ?? null;
  useEffect(() => {
    if (!id || !allowed) return;
    let current = true;
    check(id, kind).catch((error: Error) => current && setProblem(error.message));
    return () => {
      current = false;
    };
  }, [allowed, check, id, kind]);

  if (!server) return <p className="note">The server could not be reached, so the voice service is unknown.</p>;
  if (!allowed) {
    const connect = (
      <VisitorKey
        returning={clone !== null}
        onConnect={(key) => {
          setVisitorKey(key);
          setProblem('');
          // Nothing else re-reads the key.
          store.update({});
        }}
      />
    );
    return !server.voiceKey || server.owner === 'closed' ? (
      <div className="space-y-4">
        {connect}
        {server.owner === 'local' && (
          <p className="note">Running JARVIS yourself? Put ELEVENLABS_API_KEY in the .env file instead, and restart.</p>
        )}
      </div>
    ) : (
      <div className="space-y-5">
        {connect}
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            setPasscode(code);
            // Nothing else re-reads the passcode.
            store.update({});
          }}
        >
          <input
            type="password"
            autoComplete="off"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            placeholder="Owner passcode"
            aria-label="Owner passcode"
            className="input"
          />
          <button className="text-button shrink-0" disabled={!code}>
            Unlock
          </button>
        </form>
      </div>
    );
  }

  const usable = items.filter((item) => judge(item).usable && (!clone || item.sentTo !== clone.voiceId));
  const chosen = usable.filter((item) => !skipped.includes(item.id));
  const seconds = chosen.reduce((sum, item) => sum + item.seconds, 0);
  const training = status?.training[status.model] ?? 'not_started';
  const failure = (
    <>
      {problem && (
        <p role="alert" className="note !text-signal-warn">
          {problem}
        </p>
      )}
      {visiting && (
        <button
          onClick={() => {
            setVisitorKey('');
            setStatus(null);
            setProblem('');
            store.update({});
          }}
          className="link-button -ml-2"
        >
          Forget my key
        </button>
      )}
      {!visiting && server.owner === 'passcode' && (
        <button
          onClick={() => {
            setPasscode('');
            setProblem('');
            store.update({});
          }}
          className="link-button -ml-2"
        >
          Change passcode
        </button>
      )}
    </>
  );

  const chooser = (
    <fieldset className="space-y-2">
      <legend className="label mb-2">Recordings to send ({clock(seconds)})</legend>
      {usable.length === 0 && <p className="note">No usable recordings to send. Add some in the Recordings tab.</p>}
      {usable.map((item) => (
        <label key={item.id} className="label flex items-center gap-2.5">
          <input
            type="checkbox"
            className="checkbox"
            checked={!skipped.includes(item.id)}
            onChange={() => setSkipped((ids) => (ids.includes(item.id) ? ids.filter((other) => other !== item.id) : [...ids, item.id]))}
          />
          <span className="min-w-0 flex-1 truncate">{item.name}</span>
          <span className="readout">{clock(item.seconds)}</span>
        </label>
      ))}
    </fieldset>
  );

  const sendSamples = async (target: string) => {
    for (const [i, item] of chosen.entries()) {
      setBusy(`Sending ${i + 1} of ${chosen.length}`);
      await voiceApi.addSample(target, toFile(item));
      // Marked one by one, so trying again after a failure does not send duplicates.
      await recordings.save({ ...item, sentTo: target });
    }
    await onChange();
  };

  if (!clone) {
    return (
      <div className="space-y-5">
        <dl className="space-y-2.5">
          <StatusRow label="Provider" value="ElevenLabs" tone="ok" />
          <StatusRow label="Clone" value="Not created" tone="idle" />
        </dl>
        <div className="space-y-3">
          {chooser}
          <label className="field">
            <span className="label">Name for the voice</span>
            <input value={name} maxLength={60} onChange={(event) => setName(event.target.value)} className="input" />
          </label>
          <label className="label flex items-start gap-2.5">
            <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} className="checkbox mt-0.5" />
            This is my own voice. Recordings I send go to ElevenLabs to clone it.
          </label>
          <div className="space-y-2">
            <button
              disabled={!consent || !name.trim() || seconds < 30 || busy !== ''}
              onClick={() =>
                void attempt('Creating your voice', async () => {
                  const made = await voiceApi.createInstant(name, server.owner === 'local' ? chosen.map(toFile) : await toHostedFiles(chosen));
                  store.update({ clone: { voiceId: made.voiceId, kind: 'instant', ready: !made.needsVerification } });
                })
              }
              className="text-button disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy || 'Create an instant clone'}
            </button>
            <p className="note">
              Ready within moments. Needs at least 30 seconds here; {server.owner === 'local' ? 'one to two minutes sounds better' : 'about 80 seconds is ideal, and anything past that is left out'}.
            </p>
          </div>
          {!visiting && (
          <div className="space-y-2">
            <div className="flex items-center gap-3">
              <button
                disabled={!consent || !name.trim() || chosen.length === 0 || busy !== ''}
                onClick={() =>
                  void attempt('Creating your voice', async () => {
                    const made = await voiceApi.createProfessional(name, language);
                    store.update({ clone: { voiceId: made.voiceId, kind: 'professional', ready: false } });
                    await sendSamples(made.voiceId);
                    await check(made.voiceId, 'professional');
                  })
                }
                className="text-button disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy || 'Start a professional clone'}
              </button>
              <label className="label flex items-center gap-2">
                Language
                <input value={language} maxLength={3} onChange={(event) => setLanguage(event.target.value)} className="input !w-14" />
              </label>
            </div>
            <p className="note">
              Closest to you. Needs the ElevenLabs Creator plan or above, at least 30 minutes of audio, a spoken
              verification, and usually three to six hours of training.
            </p>
          </div>
          )}
        </div>
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            void attempt('Checking', () => check(voiceId.trim(), null));
          }}
        >
          <label className="field">
            <span className="label">Or use a voice of yours that is already in ElevenLabs</span>
            <div className="flex gap-2">
              <input value={voiceId} onChange={(event) => setVoiceId(event.target.value)} placeholder="Voice ID" className="input" />
              <button disabled={!voiceId.trim() || !consent || busy !== ''} className="text-button shrink-0 disabled:opacity-50">
                Use it
              </button>
            </div>
          </label>
        </form>
        {failure}
      </div>
    );
  }

  const cloneRow = !status
    ? { value: 'Not checked', tone: 'idle' as const }
    : clone.ready
      ? { value: 'Ready', tone: 'ok' as const }
      : clone.kind === 'professional'
        ? { value: TRAINING[training] ?? training, tone: training === 'failed' ? ('warn' as const) : ('active' as const) }
        : { value: 'Needs verification', tone: 'warn' as const };

  return (
    <div className="space-y-4">
      <dl className="space-y-2.5">
        <StatusRow label="Provider" value="ElevenLabs" tone="ok" />
        <StatusRow label="Kind" value={KIND[clone.kind]} tone="active" />
        <StatusRow label="Clone" {...cloneRow} />
        <StatusRow label="Voice ID" value={`Saved, ends in ${clone.voiceId.slice(-4)}`} tone="ok" />
      </dl>

      {status && !clone.ready && clone.kind !== 'professional' && (
        <p className="note">ElevenLabs asks you to verify this voice. Open it under Voices on elevenlabs.io, then check again here.</p>
      )}
      {status && clone.kind === 'professional' && !clone.ready && !['queued', 'fine_tuning'].includes(training) && (
        <ol className="space-y-4">
          <li className="space-y-2">
            <h4 className="label !text-ink">1. Recordings: {status.samples} sent</h4>
            {usable.length > 0 && (
              <>
                {chooser}
                <button
                  disabled={busy !== '' || chosen.length === 0}
                  onClick={() => void attempt('Sending', () => sendSamples(clone.voiceId).then(() => check(clone.voiceId, clone.kind)))}
                  className="text-button disabled:opacity-50"
                >
                  {busy || 'Send these too'}
                </button>
              </>
            )}
          </li>
          <li className="space-y-2">
            <h4 className="label !text-ink">2. Verification{status.verified || submitted ? ': done' : ''}</h4>
            {!status.verified && !submitted && (
              <>
                <p className="note">ElevenLabs shows a short text. Read it aloud to prove the voice is yours.</p>
                {captcha && <img src={captcha} alt="Verification text from ElevenLabs, to be read aloud" className="w-full rounded-md bg-white" />}
                {live && <LiveWaveform analyser={live} />}
                <button
                  disabled={busy !== ''}
                  onClick={() =>
                    void attempt('One moment', async () => {
                      if (!captcha) return setCaptcha(URL.createObjectURL(await voiceApi.captcha(clone.voiceId)));
                      if (!live) {
                        onQuiet();
                        recorder.current = new VoiceRecorder();
                        await recorder.current.start();
                        return setLive(recorder.current.analyser);
                      }
                      setLive(null);
                      const samples = await recorder.current!.stop();
                      await voiceApi.submitCaptcha(clone.voiceId, toFile({ name: 'verification', blob: toWav(samples) }));
                      setSubmitted(true);
                    })
                  }
                  className="text-button disabled:opacity-50"
                >
                  {busy || (!captcha ? 'Show the text' : live ? 'Finish and send' : 'Record myself reading it')}
                </button>
                <p className="note">After several failed attempts ElevenLabs makes you wait a day.</p>
              </>
            )}
          </li>
          <li className="space-y-2">
            <h4 className="label !text-ink">3. Training</h4>
            <button
              disabled={busy !== '' || !(status.verified || submitted)}
              onClick={() => void attempt('Starting', () => voiceApi.train(clone.voiceId).then(() => check(clone.voiceId, clone.kind)))}
              className="text-button disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy || 'Start training'}
            </button>
          </li>
        </ol>
      )}
      {['queued', 'fine_tuning'].includes(training) && (
        <p className="note">This usually takes three to six hours, and can take a day. You can close JARVIS meanwhile.</p>
      )}
      {failure}
      {disconnecting ? (
        <Confirm
          question="Stop using this voice in JARVIS? It stays in your ElevenLabs account, and you can reconnect it with its voice ID."
          action="Disconnect"
          onCancel={() => setDisconnecting(false)}
          onConfirm={() => {
            store.update({ clone: null });
            setStatus(null);
            setDisconnecting(false);
          }}
        />
      ) : (
        <div className="-ml-2 flex">
          <button onClick={() => void attempt('Checking', () => check(clone.voiceId, clone.kind))} disabled={busy !== ''} className="link-button">
            Check again
          </button>
          <button onClick={() => setDisconnecting(true)} className="link-button">
            Disconnect
          </button>
        </div>
      )}
    </div>
  );
};

export default CloneSetup;
