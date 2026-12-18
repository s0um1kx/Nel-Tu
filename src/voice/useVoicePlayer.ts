import { useCallback, useEffect, useRef, useState } from 'react';
import type { ExprName } from '../rig/types';
import { computeRms } from './audioMapper';

function pickPreferredVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  const english = voices.filter((v) => v.lang.toLowerCase().startsWith('en'));
  const preferred = english.find((v) =>
    /aria|jenny|zira|samantha|victoria|karen|serena|natural|google/i.test(v.name),
  );
  return preferred ?? english[0] ?? voices[0] ?? null;
}

function voiceTuningFor(emotion: ExprName): { rate: number; pitch: number } {
  switch (emotion) {
    case 'Happy':
      return { rate: 1.08, pitch: 1.16 };
    case 'Sleepy':
      return { rate: 0.86, pitch: 0.94 };
    case 'Annoyed':
      return { rate: 1.04, pitch: 0.98 };
    case 'Surprised':
      return { rate: 1.12, pitch: 1.2 };
    case 'Shy':
      return { rate: 0.95, pitch: 1.1 };
    case 'Neutral':
    default:
      return { rate: 1.02, pitch: 1.08 };
  }
}

export function useVoicePlayer(onFinish?: () => void, preferLocalTts = false) {
  const [speaking, setSpeaking] = useState(false);

  const speechLevelRef = useRef(0);
  const speakingRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof globalThis.setInterval> | null>(null);
  const fallbackTimerRef = useRef<ReturnType<typeof globalThis.setTimeout> | null>(null);
  const watchdogTimerRef = useRef<ReturnType<typeof globalThis.setTimeout> | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const blobUrlRef = useRef<string | null>(null);
  const pulseUntilRef = useRef(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const preferLocalRef = useRef(preferLocalTts);
  preferLocalRef.current = preferLocalTts;
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;

  const clearTimers = useCallback(() => {
    if (timerRef.current !== null) globalThis.clearInterval(timerRef.current);
    if (fallbackTimerRef.current !== null) globalThis.clearTimeout(fallbackTimerRef.current);
    if (watchdogTimerRef.current !== null) globalThis.clearTimeout(watchdogTimerRef.current);
    timerRef.current = null;
    fallbackTimerRef.current = null;
    watchdogTimerRef.current = null;
  }, []);

  const stop = useCallback(() => {
    clearTimers();
    if (ttsAbortRef.current) {
      ttsAbortRef.current.abort();
      ttsAbortRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
      audioRef.current = null;
    }
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
    speechLevelRef.current = 0;
    speakingRef.current = false;
    pulseUntilRef.current = 0;
    setSpeaking(false);
  }, [clearTimers]);

  const speakBrowser = useCallback(
    (text: string, emotion: ExprName = 'Neutral') => {
      speakingRef.current = true;
      setSpeaking(true);
      const startedAt = performance.now();

      // Drive smooth syllable peaks alongside speechSynthesis word boundaries.
      timerRef.current = globalThis.setInterval(() => {
        const now = performance.now();
        if (!speakingRef.current) {
          speechLevelRef.current = 0;
          return;
        }
        const wave = 0.22 + 0.16 * Math.abs(Math.sin((now - startedAt) / 85));
        const burst = now < pulseUntilRef.current ? 0.36 : wave;
        speechLevelRef.current = speechLevelRef.current * 0.45 + burst * 0.55;
      }, 35);

      const fallbackMs = Math.min(3600, Math.max(1400, text.length * 55));
      const scheduleEnvelopeFallback = () => {
        if (fallbackTimerRef.current) return;
        fallbackTimerRef.current = globalThis.setTimeout(() => {
          if (!speakingRef.current) return;
          stop();
          onFinishRef.current?.();
        }, fallbackMs);
      };

      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        scheduleEnvelopeFallback();
        return;
      }

      let speechStarted = false;
      const utt = new SpeechSynthesisUtterance(text);
      const voice = pickPreferredVoice();
      if (voice) utt.voice = voice;
      const tuning = voiceTuningFor(emotion);
      utt.rate = tuning.rate;
      utt.pitch = tuning.pitch;

      utt.onstart = () => {
        speechStarted = true;
      };
      utt.onboundary = () => {
        pulseUntilRef.current = performance.now() + 130;
      };
      utt.onend = () => {
        if (!speakingRef.current) return;
        if (!speechStarted && performance.now() - startedAt < 250) {
          scheduleEnvelopeFallback();
          return;
        }
        stop();
        onFinishRef.current?.();
      };
      utt.onerror = () => {
        if (!speakingRef.current) return;
        if (!speechStarted) {
          scheduleEnvelopeFallback();
          return;
        }
        stop();
        onFinishRef.current?.();
      };

      // If speechSynthesis neither starts nor errors within 250ms, run the timed lip-sync fallback.
      watchdogTimerRef.current = globalThis.setTimeout(() => {
        if (speakingRef.current && !speechStarted) {
          scheduleEnvelopeFallback();
        }
      }, 250);

      window.speechSynthesis.speak(utt);
    },
    [stop],
  );

  const playAudioUrl = useCallback(
    async (url: string, revokeBlobOnStop = false) => {
      stop();
      if (revokeBlobOnStop) blobUrlRef.current = url;
      const audio = new Audio(url);
      audio.crossOrigin = 'anonymous';
      audioRef.current = audio;

      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const audioCtx = ctxRef.current ?? new AudioCtx();
      ctxRef.current = audioCtx;
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume();
      }

      const source = audioCtx.createMediaElementSource(audio);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      analyser.connect(audioCtx.destination);
      const buf = new Float32Array(analyser.fftSize);

      speakingRef.current = true;
      setSpeaking(true);

      timerRef.current = globalThis.setInterval(() => {
        analyser.getFloatTimeDomainData(buf);
        const rms = computeRms(buf);
        speechLevelRef.current = Math.min(1, rms * 3.2);
      }, 30);

      audio.onended = () => {
        stop();
        onFinishRef.current?.();
      };
      audio.onerror = () => {
        stop();
        onFinishRef.current?.();
      };

      await audio.play();
    },
    [stop],
  );

  const speakText = useCallback(
    (text: string, emotion: ExprName = 'Neutral') => {
      stop();
      if (!text.trim()) return;
      if (!preferLocalRef.current) {
        speakBrowser(text, emotion);
        return;
      }

      const ctrl = new AbortController();
      ttsAbortRef.current = ctrl;
      speakingRef.current = true;
      setSpeaking(true);

      void fetch('/api/local/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: ctrl.signal,
        body: JSON.stringify({ text, emotion }),
      })
        .then(async (resp) => {
          if (!resp.ok) throw new Error(`TTS HTTP ${resp.status}`);
          const blob = await resp.blob();
          if (ctrl.signal.aborted) return;
          const url = URL.createObjectURL(blob);
          await playAudioUrl(url, true);
        })
        .catch(() => {
          if (ctrl.signal.aborted) return;
          speakBrowser(text, emotion);
        })
        .finally(() => {
          if (ttsAbortRef.current === ctrl) ttsAbortRef.current = null;
        });
    },
    [playAudioUrl, speakBrowser, stop],
  );

  useEffect(() => {
    return () => {
      stop();
      if (ctxRef.current) {
        void ctxRef.current.close().catch(() => {});
        ctxRef.current = null;
      }
    };
  }, [stop]);

  return { speaking, speechLevelRef, speakingRef, speakText, playAudioUrl, stop };
}
