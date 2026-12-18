import { useCallback, useEffect, useRef, useState } from 'react';
import {
  INITIAL_VAD_STATE,
  computeRms,
  encodeWavPcm16,
  updateVadState,
  type VadState,
} from './audioMapper';
import type { MicState } from './types';

function describeMicError(err: unknown): { reason: 'denied' | 'unavailable'; message: string } {
  if (err instanceof DOMException) {
    if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
      return { reason: 'denied', message: 'Microphone permission was blocked in browser settings.' };
    }
    if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
      return { reason: 'unavailable', message: 'No microphone was found on this computer.' };
    }
    if (err.name === 'NotReadableError' || err.name === 'TrackStartError') {
      return { reason: 'unavailable', message: 'Microphone is in use by another app.' };
    }
  }
  return { reason: 'unavailable', message: 'Could not start microphone capture.' };
}

export function useMicrophoneVad(callbacks: {
  onSpeechStart?: () => void;
  onSpeechEnd?: () => void;
  captureUtterance?: boolean;
  onUtteranceWav?: (wavBuffer: ArrayBuffer) => void;
}) {
  const [mic, setMic] = useState<MicState>({ kind: 'off' });
  const [userSpeaking, setUserSpeaking] = useState(false);

  const streamRef = useRef<MediaStream | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const timerRef = useRef<number>(0);
  const vadRef = useRef<VadState>(INITIAL_VAD_STATE);
  const levelRef = useRef(0);
  const utteranceChunksRef = useRef<Float32Array[]>([]);
  const utteranceSamplesRef = useRef(0);
  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;

  const stopAudio = useCallback(() => {
    window.clearInterval(timerRef.current);
    timerRef.current = 0;
    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }
    utteranceChunksRef.current = [];
    utteranceSamplesRef.current = 0;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (ctxRef.current) {
      void ctxRef.current.close().catch(() => {});
      ctxRef.current = null;
    }
    vadRef.current = INITIAL_VAD_STATE;
    levelRef.current = 0;
    setUserSpeaking(false);
  }, []);

  const disableMic = useCallback(() => {
    stopAudio();
    setMic({ kind: 'off' });
  }, [stopAudio]);

  const enableMic = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setMic({
        kind: 'error',
        reason: 'unavailable',
        message: 'This browser context does not expose microphone capture.',
      });
      return;
    }

    stopAudio();
    setMic({ kind: 'requesting' });

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      streamRef.current = stream;

      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const audioCtx = new AudioCtx();
      if (audioCtx.state === 'suspended') {
        await audioCtx.resume();
      }
      ctxRef.current = audioCtx;

      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);

      const processor = audioCtx.createScriptProcessor(2048, 1, 1);
      const silentGain = audioCtx.createGain();
      silentGain.gain.value = 0;
      const maxSamples = audioCtx.sampleRate * 12;
      processor.onaudioprocess = (ev) => {
        if (!callbacksRef.current.captureUtterance || !vadRef.current.speaking) return;
        if (utteranceSamplesRef.current >= maxSamples) return;
        const input = ev.inputBuffer.getChannelData(0);
        utteranceChunksRef.current.push(new Float32Array(input));
        utteranceSamplesRef.current += input.length;
      };
      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(audioCtx.destination);
      processorRef.current = processor;

      const buf = new Float32Array(analyser.fftSize);
      const track = stream.getAudioTracks()[0];
      const label = track?.label || 'Local microphone';
      if (track) {
        track.onended = () => {
          stopAudio();
          setMic({ kind: 'off' });
        };
      }

      timerRef.current = window.setInterval(() => {
        analyser.getFloatTimeDomainData(buf);
        const rms = computeRms(buf);
        const res = updateVadState(rms, vadRef.current, performance.now());
        vadRef.current = res.nextState;
        levelRef.current = res.level;
        if (res.started) {
          utteranceChunksRef.current = [];
          utteranceSamplesRef.current = 0;
          setUserSpeaking(true);
          callbacksRef.current.onSpeechStart?.();
        } else if (res.ended) {
          setUserSpeaking(false);
          if (callbacksRef.current.captureUtterance && utteranceChunksRef.current.length > 0) {
            const wav = encodeWavPcm16(utteranceChunksRef.current, audioCtx.sampleRate);
            callbacksRef.current.onUtteranceWav?.(wav);
          }
          utteranceChunksRef.current = [];
          utteranceSamplesRef.current = 0;
          callbacksRef.current.onSpeechEnd?.();
        }
      }, 40);

      setMic({ kind: 'active', stream, label });
    } catch (err) {
      stopAudio();
      setMic({ kind: 'error', ...describeMicError(err) });
    }
  }, [stopAudio]);

  useEffect(() => stopAudio, [stopAudio]);

  return { mic, userSpeaking, levelRef, enableMic, disableMic };
}
