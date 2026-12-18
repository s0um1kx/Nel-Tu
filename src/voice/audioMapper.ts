import type { Mouth } from '../rig/types';

export interface VadState {
  speaking: boolean;
  smoothedRms: number;
  aboveSince: number;
  belowSince: number;
}

export const INITIAL_VAD_STATE: VadState = {
  speaking: false,
  smoothedRms: 0,
  aboveSince: 0,
  belowSince: 0,
};

const START_THRESHOLD = 0.038;
const STOP_THRESHOLD = 0.024;
const ONSET_MS = 90;
const SILENCE_MS = 850;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function computeRms(samples: ArrayLike<number>): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    sum += s * s;
  }
  return Math.sqrt(sum / samples.length);
}

export function mapVolumeToMouth(
  level: number,
  timeMs: number,
): { mouth: Mouth; scaleX: number; scaleY: number } {
  const v = clamp(level, 0, 1);
  if (v < 0.04) {
    return { mouth: 'closed', scaleX: 1, scaleY: 1 };
  }
  if (v < 0.12) {
    return { mouth: 'U', scaleX: 0.94, scaleY: 0.92 };
  }
  const slot = Math.floor(timeMs / 135) % 3;
  if (v < 0.24) {
    const mouth: Mouth = slot === 0 ? 'O' : slot === 1 ? 'E' : 'I';
    return { mouth, scaleX: 0.98, scaleY: 0.98 };
  }
  const mouth: Mouth = slot === 1 ? 'O' : slot === 2 ? 'E' : 'A';
  return {
    mouth,
    scaleX: 1,
    scaleY: clamp(0.96 + (v - 0.24) * 0.26, 0.96, 1.12),
  };
}

export function updateVadState(
  rawRms: number,
  prev: VadState,
  now: number,
): {
  nextState: VadState;
  started: boolean;
  ended: boolean;
  speaking: boolean;
  level: number;
} {
  const smoothedRms = prev.smoothedRms * 0.65 + clamp(rawRms, 0, 1) * 0.35;
  let speaking = prev.speaking;
  let aboveSince = prev.aboveSince;
  let belowSince = prev.belowSince;
  let started = false;
  let ended = false;

  if (!speaking) {
    if (smoothedRms >= START_THRESHOLD) {
      if (aboveSince === 0) aboveSince = now;
      if (now - aboveSince >= ONSET_MS) {
        speaking = true;
        belowSince = 0;
        started = true;
      }
    } else {
      aboveSince = 0;
    }
  } else {
    if (smoothedRms < STOP_THRESHOLD) {
      if (belowSince === 0) belowSince = now;
      if (now - belowSince >= SILENCE_MS) {
        speaking = false;
        aboveSince = 0;
        ended = true;
      }
    } else {
      belowSince = 0;
    }
  }

  return {
    nextState: { speaking, smoothedRms, aboveSince, belowSince },
    started,
    ended,
    speaking,
    level: clamp(smoothedRms * 2.8, 0, 1),
  };
}

export function encodeWavPcm16(chunks: readonly Float32Array[], sampleRate: number): ArrayBuffer {
  let totalSamples = 0;
  for (const c of chunks) totalSamples += c.length;
  const dataBytes = totalSamples * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (const chunk of chunks) {
    for (let i = 0; i < chunk.length; i++) {
      const clamped = Math.max(-1, Math.min(1, chunk[i]));
      view.setInt16(offset, Math.round(clamped * 32767), true);
      offset += 2;
    }
  }
  return buffer;
}
