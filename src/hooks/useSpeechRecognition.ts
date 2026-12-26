import { useEffect, useRef, useState } from 'react';

interface Options {
  active: boolean;
  /** Confidence runs from 0 to 1, and is 0 where the browser does not give one. */
  onFinal: (text: string, confidence: number) => void;
  onInterim: (text: string) => void;
  onError: (message: string) => void;
}

const getRecognitionCtor = () =>
  typeof window === 'undefined' ? undefined : window.SpeechRecognition || window.webkitSpeechRecognition;

const ERROR_TEXT: Record<string, string> = {
  'not-allowed': 'Microphone access is blocked. Allow it in the browser’s site settings.',
  'service-not-allowed': 'Speech recognition is blocked by this browser.',
  'audio-capture': 'No microphone was found.',
  network: 'Speech recognition needs a network connection.',
};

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
      const transcript = last[0].transcript.trim();
      if (last.isFinal) latest.current.onFinal(transcript, last[0].confidence || 0);
      else latest.current.onInterim(transcript);
    };

    recognition.onerror = (event) => {
      if (event.error === 'no-speech' || event.error === 'aborted') return;
      if (latest.current.active) {
        latest.current.onError(ERROR_TEXT[event.error] ?? 'Speech recognition stopped unexpectedly.');
      }
    };

    recognition.onend = () => {
      if (!latest.current.active) return;
      try {
        recognition.start();
      } catch {
        // Already restarting; the next onend will settle it.
      }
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
    if (active) {
      try {
        recognition.start();
      } catch {
        // start() throws if it is already running, which is harmless.
      }
    } else {
      recognition.stop();
    }
  }, [active]);

  return { supported };
}
