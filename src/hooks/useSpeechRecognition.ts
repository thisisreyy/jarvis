import { useEffect, useRef, useState } from 'react';

interface Options {
  active: boolean;
  /** Confidence runs from 0 to 1, and is 0 where the browser does not give one. */
  onFinal: (text: string, confidence: number) => void;
  onInterim: (text: string) => void;
  onError: (message: string) => void;
  /** Audio to recognise instead of opening the microphone, where the browser allows it. */
  track?: () => MediaStreamTrack | null;
}

const getRecognitionCtor = () =>
  typeof window === 'undefined' ? undefined : window.SpeechRecognition || window.webkitSpeechRecognition;

const ERROR_TEXT: Record<string, string> = {
  'not-allowed': 'Microphone access is blocked. Allow it in the browser’s site settings.',
  'service-not-allowed': 'Speech recognition is blocked by this browser.',
  'audio-capture': 'No microphone was found.',
  network: 'Speech recognition needs a network connection.',
};

function begin(recognition: SpeechRecognition, track?: MediaStreamTrack | null): void {
  try {
    if (track) recognition.start(track);
    else recognition.start();
  } catch {
    // Still stopping or already running: onend starts it again if it is wanted.
  }
}

export function useSpeechRecognition(options: Options): { supported: boolean } {
  const { active } = options;
  const recognitionRef = useRef<SpeechRecognition | null>(null);
  const [supported] = useState(() => Boolean(getRecognitionCtor()));

  // The recognition object is built once, but its handlers fire long after
  // that render. Routing them through a ref keeps them reading current values.
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });

  useEffect(() => {
    const Ctor = getRecognitionCtor();
    if (!Ctor) return;

    const recognition = new Ctor();
    recognitionRef.current = recognition;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = navigator.language || 'en-GB';

    recognition.onresult = (event) => {
      // Results still in flight when listening was cancelled are not wanted.
      if (!latest.current.active) return;
      const last = event.results[event.results.length - 1];
      if (last.isFinal) return latest.current.onFinal(last[0].transcript.trim(), last[0].confidence || 0);
      // Unsettled speech arrives in several pieces, of which the last is only the newest.
      let unsettled = '';
      for (let i = event.results.length - 1; i >= 0 && !event.results[i].isFinal; i--) {
        unsettled = `${event.results[i][0].transcript.trim()} ${unsettled}`;
      }
      latest.current.onInterim(unsettled.trim());
    };

    recognition.onerror = (event) => {
      if (event.error === 'no-speech' || event.error === 'aborted') return;
      if (latest.current.active) {
        latest.current.onError(ERROR_TEXT[event.error] ?? 'Speech recognition stopped unexpectedly.');
      }
    };

    recognition.onend = () => {
      if (latest.current.active) begin(recognition, latest.current.track?.());
    };

    return () => {
      recognition.onend = null;
      recognition.abort();
      recognitionRef.current = null;
    };
  }, []);

  useEffect(() => {
    const recognition = recognitionRef.current;
    if (!recognition) return;
    if (active) begin(recognition, latest.current.track?.());
    else recognition.abort();
  }, [active]);

  return { supported };
}
