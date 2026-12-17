import { useEffect, useRef, useState } from 'react';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

function getSpeechCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function useSpeechInput(
  enabled: boolean,
  paused: boolean,
  onFinalTranscript: (text: string) => void,
) {
  const [interim, setInterim] = useState('');
  const supported = getSpeechCtor() !== null;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const onFinalRef = useRef(onFinalTranscript);
  onFinalRef.current = onFinalTranscript;

  useEffect(() => {
    const Ctor = getSpeechCtor();
    if (!enabled || !Ctor) {
      setInterim('');
      return;
    }

    let disposed = false;
    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = 'en-US';

    rec.onresult = (ev) => {
      if (pausedRef.current) return;
      let partial = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const res = ev.results[i];
        const text = res[0]?.transcript ?? '';
        if (res.isFinal) {
          const clean = text.trim();
          setInterim('');
          if (clean) onFinalRef.current(clean);
        } else {
          partial += text;
        }
      }
      if (partial) setInterim(partial.trim());
    };

    rec.onerror = () => {
      // Transient no-speech errors trigger onend; let onend restart safely.
    };

    rec.onend = () => {
      if (disposed) return;
      try {
        rec.start();
      } catch {
        // Ignore restart race if mic toggled off.
      }
    };

    try {
      rec.start();
    } catch {
      // Ignore already-started state.
    }

    return () => {
      disposed = true;
      setInterim('');
      try {
        rec.stop();
      } catch {
        // Ignore stop errors.
      }
    };
  }, [enabled]);

  return { supported, interim };
}
