import { useCallback, useEffect, useRef, useState } from 'react';
import { audioEngine } from '../audio/AudioEngine';
import { MemoryStore } from '../memory/MemoryStore';
import { localDay, looksSecret, openTasks } from '../memory/records';
import { describeOutcome, parseRememberCommand } from '../memory/rememberCommand';
import { activityLog } from '../services/activityLog';
import { AssistantService } from '../services/AssistantService';
import { ConversationMemoryService } from '../services/ConversationMemoryService';
import { composeGreeting } from '../services/greeting';
import { buildHistory } from '../services/history';
import type { Preferences } from '../services/preferences';
import { SpeechService } from '../voice/SpeechService';
import type { AssistantState, Message } from '../types/assistant';
import { useSpeechRecognition } from './useSpeechRecognition';

/** configured: a key exists but is untested. live: a real reply has arrived. */
export type ModelLink = 'checking' | 'none' | 'configured' | 'live' | 'failing';
export type MicState = 'off' | 'analysing' | 'recognition-only';

/** Visual only: longer or more analytical requests run the entity warmer. */
const estimateLoad = (text: string) =>
  /\b(complex|analy[sz]e|compare|explain|plan|design)\b/i.test(text) ? 0.95 : text.length > 80 ? 0.8 : 0.5;

/** Phones rarely let recognition and capture share the microphone; recognition matters more. */
const canAnalyseMic = () => !/Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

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
    };
  });
  const { assistant, memory, records, speech } = services;

  const [messages, setMessages] = useState<Message[]>([]);
  const [state, setState] = useState<AssistantState>('idle');
  const [load, setLoad] = useState(0);
  const [interim, setInterim] = useState('');
  const [notice, setNotice] = useState('');
  const [mic, setMic] = useState<MicState>('off');
  const [modelLink, setModelLink] = useState<ModelLink>('checking');
  const [voiceConfigured, setVoiceConfigured] = useState(false);

  // Each exchange takes a number. Anything finishing under an old one is
  // stale, and must not touch state that now belongs to its successor.
  const run = useRef(0);
  const request = useRef<AbortController | null>(null);
  const statusRequest = useRef<Promise<boolean>>();
  const settings = useRef({ preferences, voiceConfigured });
  useEffect(() => {
    settings.current = { preferences, voiceConfigured };
  });

  const checkStatus = useCallback((): Promise<boolean> => {
    statusRequest.current ??= assistant.getStatus().then((status) => {
      setModelLink(status?.model ? 'configured' : 'none');
      setVoiceConfigured(status?.voice ?? false);
      return status?.model ?? false;
    });
    return statusRequest.current;
  }, [assistant]);

  useEffect(() => {
    void checkStatus();
    return () => {
      speech.stop();
      audioEngine.stopMicrophone();
    };
  }, [checkStatus, speech]);

  const claim = useCallback((): number => {
    request.current?.abort();
    request.current = null;
    speech.stop();
    audioEngine.stopMicrophone();
    setMic('off');
    setInterim('');
    setNotice('');
    return ++run.current;
  }, [speech]);

  const settle = useCallback((token: number) => {
    if (token !== run.current) return;
    setState('idle');
    setLoad(0);
  }, []);

  const speak = useCallback(
    async (text: string, token: number) => {
      const { preferences: current, voiceConfigured: streamed } = settings.current;
      if (!current.speak) return;
      setState('speaking');
      const finish = activityLog.start('Speaking');
      const outcome = await speech.speak(text, {
        rate: current.rate,
        browserVoice: current.browserVoice,
        useStreamed: streamed && current.preferStreamed,
      });
      finish(outcome === 'failed' ? 'failed' : outcome === 'cancelled' ? 'cancelled' : 'done');
      if (token !== run.current) return;
      if (outcome === 'failed') setNotice('Speech output is unavailable in this browser.');
      else if (outcome === 'browser' && streamed && current.preferStreamed) {
        setNotice('The ElevenLabs voice could not be reached, so the browser voice was used.');
      }
    },
    [speech],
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
        const { turns, recalled } = buildHistory(memory, records.getSnapshot(), text);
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

        let answer = reply.text;
        const { settings: retention } = records.getSnapshot();
        if (reply.memory) records.apply(reply.memory);
        else if (reply.source === 'demo') {
          const draft = parseRememberCommand(text);
          if (draft) answer = describeOutcome(records.apply({ remember: [draft], forget: [] }), retention.learn);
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
        await speak(answer, token);
      } catch (error) {
        finish('cancelled');
        if (!controller.signal.aborted) console.error('Exchange failed:', error);
      } finally {
        settle(token);
      }
    },
    [assistant, claim, memory, records, settle, speak],
  );

  /** Stops whatever is in progress: a reply being composed, spoken, or listened for. */
  const interrupt = useCallback(() => settle(claim()), [claim, settle]);

  const toggleListening = useCallback(async () => {
    const wasListening = state === 'listening';
    const token = claim();
    if (wasListening) return settle(token);

    setLoad(0);
    setState('listening');
    if (!canAnalyseMic()) return setMic('recognition-only');
    const analysing = await audioEngine.startMicrophone();
    if (token === run.current) setMic(analysing ? 'analysing' : 'recognition-only');
  }, [claim, settle, state]);

  const { supported: voiceInputSupported } = useSpeechRecognition({
    active: state === 'listening',
    onInterim: setInterim,
    onFinal: (text) => void send(text),
    onError: (message) => {
      interrupt();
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
    voiceConfigured,
    voiceInputSupported,
    memory,
    records,
    send,
    interrupt,
    toggleListening,
    greet,
    checkStatus,
  };
}
