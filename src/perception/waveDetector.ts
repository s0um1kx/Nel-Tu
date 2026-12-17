import type { LandmarkPoint } from './faceMapper';

export interface WaveSample {
  x: number;
  at: number;
}

export interface WaveTrackerState {
  samples: WaveSample[];
  cooldownUntil: number;
}

export const INITIAL_WAVE_STATE: WaveTrackerState = {
  samples: [],
  cooldownUntil: 0,
};

const WINDOW_MS = 1100;
const COOLDOWN_MS = 2500;
const MIN_STEP = 0.02;
const MIN_SPAN = 0.08;
const MIN_REVERSALS = 3;

export function updateWaveDetector(
  handLandmarks: readonly (readonly LandmarkPoint[])[],
  state: WaveTrackerState,
  now: number,
): { waved: boolean; nextState: WaveTrackerState } {
  const recent = state.samples.filter((s) => now - s.at <= WINDOW_MS);

  if (handLandmarks.length === 0) {
    return {
      waved: false,
      nextState: { samples: recent, cooldownUntil: state.cooldownUntil },
    };
  }

  const hand = handLandmarks[0];
  const wrist = hand[0];
  const palm = hand[9] ?? wrist;
  if (!wrist || !palm || palm.y > 0.85) {
    return {
      waved: false,
      nextState: { samples: recent, cooldownUntil: state.cooldownUntil },
    };
  }

  const mirroredX = 1 - (wrist.x + palm.x) / 2;
  const samples = [...recent, { x: mirroredX, at: now }];

  if (now < state.cooldownUntil || samples.length < 5) {
    return {
      waved: false,
      nextState: { samples, cooldownUntil: state.cooldownUntil },
    };
  }

  let minX = 1;
  let maxX = 0;
  let lastDir = 0;
  let anchorX = samples[0].x;
  let reversals = 0;

  for (let i = 1; i < samples.length; i++) {
    const x = samples[i].x;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    const dx = x - anchorX;
    if (Math.abs(dx) >= MIN_STEP) {
      const dir = dx > 0 ? 1 : -1;
      if (lastDir !== 0 && dir !== lastDir) {
        reversals += 1;
      }
      lastDir = dir;
      anchorX = x;
    }
  }
  if (samples[0].x < minX) minX = samples[0].x;
  if (samples[0].x > maxX) maxX = samples[0].x;

  const span = maxX - minX;
  if (span >= MIN_SPAN && reversals >= MIN_REVERSALS) {
    return {
      waved: true,
      nextState: {
        samples: [],
        cooldownUntil: now + COOLDOWN_MS,
      },
    };
  }

  return {
    waved: false,
    nextState: { samples, cooldownUntil: state.cooldownUntil },
  };
}
