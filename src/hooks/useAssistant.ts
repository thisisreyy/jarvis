import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { audioEngine } from '../audio/AudioEngine';
import { watchForVoice } from '../audio/VoiceGate';
import { MemoryStore } from '../memory/MemoryStore';
import { localDay, looksSecret, openTasks } from '../memory/records';
import { describeOutcome, parseRememberCommand } from '../memory/rememberCommand';
import { activityLog } from '../services/activityLog';
import { AssistantService, type ServerStatus } from '../services/AssistantService';
import { ConversationMemoryService } from '../services/ConversationMemoryService';
import { composeGreeting } from '../services/greeting';
import { buildHistory } from '../services/history';
import type { Preferences } from '../services/preferences';
import { SpeechService } from '../voice/SpeechService';
import { understood } from '../voice/understood';
import { MicrophoneTap, type MicCapture } from '../voiceprofile/MicrophoneTap';
import { withoutCues } from '../voiceprofile/delivery';
import { applyPronunciations, personalDelivery, styleNote } from '../voiceprofile/personalise';
import { interpretStyle, mayUsePersonalVoice } from '../voiceprofile/voiceApi';
import { matchesSpeaker } from '../voiceprofile/speakerCheck';
import { VoiceProfileStore } from '../voiceprofile/VoiceProfileStore';
import type { AssistantState, Message } from '../types/assistant';
import { useSpeechRecognition } from './useSpeechRecognition';

/** configured: a key exists but is untested. live: a real reply has arrived. */
export type ModelLink = 'checking' | 'none' | 'configured' | 'live' | 'failing';
export type MicState = 'off' | 'analysing' | 'recognition-only';

/** Visual only: longer or more analytical requests run the entity warmer. */
const estimateLoad = (text: string) =>
  /\b(complex|analy[sz]e|compare|explain|plan|design)\b/i.test(text) ? 0.95 : text.length > 80 ? 0.8 : 0.5;

/** Phones rarely let recognition and capture share the microphone; recognition matters more. */
export const canAnalyseMic = () => !/Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

/** Hands-free: how long to wait for words after a voice, for a phrase to be settled, and for more to follow. */
const FIRST_WORD_MS = 5000;
const UNSETTLED_MS = 3500;
const MORE_MS = 500;

let messageId = 0;
const createMessage = (text: string, isUser: boolean): Message => ({
  id: `message-${++messageId}`,
  text,
  isUser,
  timestamp: new Date(),
});

export function useAssistant(preferences: Preferences) {
  // These own persistent state (storage, audio), so they must survive renders.
  const [services] = useState(() => {
    const memory = new ConversationMemoryService();
    return {
      assistant: new AssistantService(),
      memory,
      records: new MemoryStore(memory.getCurrentUserId()),
      speech: new SpeechService(),
      voice: new VoiceProfileStore(memory.getCurrentUserId()),
      tap: new MicrophoneTap(),
    };
  });
  const { assistant, memory, records, speech, voice, tap } = services;

  const [messages, setMessages] = useState<Message[]>([]);
  const [state, setState] = useState<AssistantState>('idle');
  const [load, setLoad] = useState(0);
  const [interim, setInterim] = useState('');
  const [notice, setNotice] = useState('');
  const [mic, setMic] = useState<MicState>('off');
  const [modelLink, setModelLink] = useState<ModelLink>('checking');
  const [voiceConfigured, setVoiceConfigured] = useState(false);
  const [server, setServer] = useState<ServerStatus | null>(null);

  const { clone: currentClone, usePersonalVoice: wantsPersonal } = useSyncExternalStore(voice.subscribe, voice.getSnapshot);
  const personalVoice = Boolean(currentClone?.ready) && wantsPersonal && mayUsePersonalVoice(server);

  /** Hands-free: the microphone stays on between messages. The ref is for code that outlives a render. */
  const [armed, setArmed] = useState(false);
  const armedRef = useRef(false);
  const heard = useRef({ text: '', confidence: 0 });
  const lull = useRef<ReturnType<typeof setTimeout>>();

  const arm = useCallback((on: boolean) => {
    armedRef.current = on;
    setArmed(on);
  }, []);

  // Each exchange takes a number. Anything finishing under an old one is
  // stale, and must not touch state that now belongs to its successor.
  const run = useRef(0);
  const request = useRef<AbortController | null>(null);
  const statusRequest = useRef<Promise<boolean>>();
  const settings = useRef({ preferences, voiceConfigured, server });
  useEffect(() => {
    settings.current = { preferences, voiceConfigured, server };
  });

  const checkStatus = useCallback((): Promise<boolean> => {
    statusRequest.current ??= assistant.getStatus().then((status) => {
      setModelLink(status?.model ? 'configured' : 'none');
      setVoiceConfigured(status?.voice ?? false);
      setServer(status);
      return status?.model ?? false;
    });
    return statusRequest.current;
  }, [assistant]);

  useEffect(() => {
    void checkStatus();
    return () => {
      clearTimeout(lull.current);
      speech.stop();
      tap.discard();
      audioEngine.stopMicrophone();
    };
  }, [checkStatus, speech, tap]);

  const claim = useCallback((): number => {
    request.current?.abort();
    request.current = null;
    speech.stop();
    tap.discard();
    clearTimeout(lull.current);
    heard.current = { text: '', confidence: 0 };
    if (!armedRef.current) {
      audioEngine.stopMicrophone();
      setMic('off');
    }
    setInterim('');
    setNotice('');
    return ++run.current;
  }, [speech, tap]);

  const settle = useCallback((token: number) => {
    if (token !== run.current) return;
    setState('idle');
    setLoad(0);
  }, []);

  const speak = useCallback(
    async (text: string, token: number) => {
      const { preferences: current, voiceConfigured: hasDefault, server: status } = settings.current;
      if (!current.speak) return;
      const snapshot = voice.getSnapshot();
      const { clone, usePersonalVoice, pronunciations } = snapshot;
      const personal = clone?.ready && usePersonalVoice && mayUsePersonalVoice(status) ? clone : null;
      const streamed = hasDefault || personal !== null;
      const wording = applyPronunciations(text, pronunciations);
      voice.noteSpoken(withoutCues(text));
      setState('speaking');
      const finish = activityLog.start('Speaking');
      const outcome = await speech.speak(wording, {
        rate: current.rate,
        browserVoice: current.browserVoice,
        useStreamed: streamed && current.preferStreamed,
        personal: personal
          ? {
              ...personalDelivery(snapshot, personal),
              onPace: (pace) => voice.noteClonePace(personal.voiceId, pace),
            }
          : undefined,
      });
      finish(outcome === 'failed' ? 'failed' : outcome === 'cancelled' ? 'cancelled' : 'done');
      if (token !== run.current) return;
      if (outcome === 'failed') setNotice('Speech output is unavailable in this browser.');
      else if (outcome === 'browser' && streamed && current.preferStreamed) {
        setNotice('The ElevenLabs voice could not be reached, so the browser voice was used.');
      }
    },
    [speech, voice],
  );

  const send = useCallback(
    async (raw: string) => {
      const text = raw.trim();
      if (!text) return;
      const token = claim();
      // Unlocks audio while still inside the gesture that sent the message.
      void audioEngine.unlock();
      const controller = new AbortController();
      request.current = controller;

      setMessages((previous) => [...previous, createMessage(text, true)]);
      setState('thinking');
      const weight = estimateLoad(text);
      setLoad(weight);

      const finish = activityLog.start('Composing a reply');
      try {
        const own = voice.getSnapshot();
        const { preferences: current, server: status } = settings.current;
        const performs =
          current.speak && current.preferStreamed && own.usePersonalVoice && own.clone?.ready && own.clone.kind !== 'professional' && mayUsePersonalVoice(status);
        const style = [styleNote(own), performs ? 'Sound cues work.' : ''].filter(Boolean).join(' ');
        const { turns, recalled } = buildHistory(memory, records.getSnapshot(), text, new Date(), style);
        const reply = await assistant.getChatResponse(text, turns, controller.signal);
        if (token !== run.current) return finish('cancelled');

        finish(
          reply.source === 'limited' ? 'failed' : 'done',
          { model: recalled ? `Replied, ${recalled} recalled` : 'Composed a reply', demo: 'Answered from the demo script', limited: 'Rate limit reached' }[
            reply.source
          ],
        );
        if (reply.source !== 'limited') {
          setModelLink((link) => (reply.source === 'model' ? 'live' : link === 'none' ? 'none' : 'failing'));
        }

        // Cues are heard, not read: the screen and memory get the words alone.
        let answer = withoutCues(reply.text);
        let spoken = reply.text;
        const { settings: retention } = records.getSnapshot();
        if (reply.memory) records.apply(reply.memory);
        else if (reply.source === 'demo') {
          const draft = parseRememberCommand(text);
          if (draft) spoken = answer = describeOutcome(records.apply({ remember: [draft], forget: [] }), retention.learn);
        }

        if (reply.source !== 'limited') {
          const secret = looksSecret(text);
          memory.addConversation(
            text,
            answer,
            { importance: weight > 0.7 ? 'high' : 'medium', mood: /please|thank/i.test(text) ? 'formal' : 'casual' },
            { keep: retention.keepHistory && !secret, learn: retention.learn && !secret },
          );
        }
        setMessages((previous) => [...previous, createMessage(answer, false)]);
        await speak(spoken, token);
      } catch (error) {
        finish('cancelled');
        if (!controller.signal.aborted) console.error('Exchange failed:', error);
      } finally {
        settle(token);
      }
    },
    [assistant, claim, memory, records, settle, speak, voice],
  );

  /** Stops whatever is in progress: a reply being composed, spoken, or listened for. */
  const interrupt = useCallback(() => settle(claim()), [claim, settle]);

  /** Stops everything and switches the microphone off, for when something else needs it or silence. */
  const quiet = useCallback(() => {
    arm(false);
    interrupt();
  }, [arm, interrupt]);

  /** Listens for one message, whether the user pressed the button or was heard to speak. */
  const listen = useCallback(async () => {
    const token = claim();
    setLoad(0);
    setState('listening');
    if (!canAnalyseMic()) return setMic('recognition-only');
    const analysing = await audioEngine.startMicrophone();
    if (token !== run.current) return;
    setMic(analysing ? 'analysing' : 'recognition-only');
    if (analysing && (voice.getSnapshot().learning || (armedRef.current && settings.current.preferences.onlyMyVoice))) tap.start();
  }, [claim, tap, voice]);

  /** Returns whether the microphone was left on. */
  const toggleListening = useCallback((): boolean => {
    if (armedRef.current || state === 'listening') {
      quiet();
      return false;
    }
    const stays = settings.current.preferences.handsFree && canAnalyseMic();
    if (!stays) {
      void listen();
      return false;
    }
    void audioEngine.unlock();
    arm(true);
    interrupt();
    return true;
  }, [arm, interrupt, listen, quiet, state]);

  /** Switches the microphone on without cutting short whatever is being said. */
  const keepListening = useCallback(() => {
    if (canAnalyseMic()) arm(true);
  }, [arm]);

  useEffect(() => {
    if (armed && !preferences.handsFree) quiet();
  }, [armed, preferences.handsFree, quiet]);

  // While on and idle, sound is only watched, in this browser. A voice starts recognition.
  useEffect(() => {
    if (!armed || state !== 'idle') return;
    let current = true;
    let stop = () => {};
    // Without a gesture the browser holds audio back until the first one.
    const wake = () => void audioEngine.unlock();
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', wake);
    void audioEngine.startMicrophone().then((ready) => {
      if (!current) return;
      if (!ready) {
        quiet();
        return setNotice('The microphone could not be used. Allow it in the browser’s site settings.');
      }
      setMic('analysing');
      audioEngine.delayedMicrophone();
      stop = watchForVoice(() => {
        void listen();
        lull.current = setTimeout(interrupt, FIRST_WORD_MS);
      });
    });
    return () => {
      current = false;
      stop();
      window.removeEventListener('pointerdown', wake);
      window.removeEventListener('keydown', wake);
    };
  }, [armed, interrupt, listen, quiet, state]);

  /** Acts on what was said, and learns from it if that is on. */
  const deliver = useCallback(
    (text: string, confidence: number, capture: MicCapture | null) => {
      const learned = capture !== null && voice.observe(capture, text, confidence);
      void send(text);
      const due = learned && settings.current.server?.model ? voice.dueForInterpretation() : null;
      if (due) {
        void interpretStyle(due).then((result) => {
          if (result && voice.getSnapshot().learning) voice.addInterpretation(result);
        });
      }
    },
    [send, voice],
  );

  /** Hands-free: anything unclear, or not from the user if they asked for that, is dropped without a word. */
  const conclude = useCallback(() => {
    const { text, confidence } = heard.current;
    const capture = tap.finish();
    const { speaker } = voice.getSnapshot();
    const stranger =
      settings.current.preferences.onlyMyVoice &&
      speaker !== null &&
      capture !== null &&
      capture.prints.length > 0 &&
      !matchesSpeaker(speaker, capture.prints);
    if (stranger || !understood(text, confidence)) return interrupt();
    deliver(text, confidence, capture);
  }, [deliver, interrupt, tap, voice]);

  const waitThenConclude = useCallback(
    (milliseconds: number) => {
      clearTimeout(lull.current);
      lull.current = setTimeout(conclude, milliseconds);
    },
    [conclude],
  );

  const hear = useCallback(
    (text: string, confidence: number) => {
      // The capture must be taken before sending, which may switch the microphone off.
      if (!armedRef.current) return deliver(text, confidence, tap.finish());
      // People pause mid-thought, so a phrase waits a moment for the next one.
      const before = heard.current;
      heard.current = {
        text: `${before.text} ${text}`.trim(),
        confidence: Math.min(before.confidence || confidence, confidence || before.confidence),
      };
      setInterim(heard.current.text);
      waitThenConclude(MORE_MS);
    },
    [deliver, tap, waitThenConclude],
  );

  const { supported: voiceInputSupported } = useSpeechRecognition({
    active: state === 'listening',
    onInterim: (text) => {
      setInterim(`${heard.current.text} ${text}`.trim());
      if (armedRef.current) waitThenConclude(UNSETTLED_MS);
    },
    onFinal: hear,
    track: () => (armedRef.current ? audioEngine.delayedMicrophone() : null),
    onError: (message) => {
      // Left on, it would fail again at the next sound.
      quiet();
      setNotice(message);
    },
  });

  const greet = useCallback(
    async (aloud: boolean) => {
      const token = run.current;
      const modelConfigured = await checkStatus();
      // The user may already have started talking.
      if (token !== run.current) return;
      const text = composeGreeting({
        hour: new Date().getHours(),
        name: memory.getUserProfile().name,
        modelConfigured,
        returning: memory.getRecentConversations(1).length > 0,
        due: openTasks(records.getSnapshot().records)
          .filter((task) => task.date && task.date <= localDay())
          .map((task) => task.label),
      });
      setMessages((previous) => [...previous, createMessage(text, false)]);
      if (aloud) await speak(text, token);
      settle(token);
    },
    [checkStatus, memory, records, settle, speak],
  );

  return {
    messages,
    state,
    load,
    interim,
    notice,
    mic,
    modelLink,
    voiceConfigured: voiceConfigured || personalVoice,
    personalVoice,
    voiceInputSupported,
    memory,
    records,
    voice,
    server,
    send,
    interrupt,
    toggleListening,
    keepListening,
    armed,
    quiet,
    greet,
    checkStatus,
  };
}
