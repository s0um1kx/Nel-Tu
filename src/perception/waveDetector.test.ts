import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_WAVE_STATE, updateWaveDetector } from './waveDetector.ts';
import type { LandmarkPoint } from './faceMapper.ts';

function fakeHand(x: number, y = 0.5): LandmarkPoint[][] {
  return [[{ x, y }, { x, y: y - 0.05 }, { x, y: y - 0.08 }, { x, y: y - 0.1 }, { x, y: y - 0.12 }, { x, y: y - 0.1 }, { x, y: y - 0.11 }, { x, y: y - 0.12 }, { x, y: y - 0.13 }, { x, y: y - 0.06 }]];
}

describe('waveDetector', () => {
  it('triggers once on side-to-side hand oscillation and respects cooldown', () => {
    let state = INITIAL_WAVE_STATE;
    const xs = [0.35, 0.42, 0.5, 0.43, 0.34, 0.44, 0.52, 0.41];
    let fired = 0;

    xs.forEach((x, idx) => {
      const res = updateWaveDetector(fakeHand(x), state, 1000 + idx * 80);
      if (res.waved) fired += 1;
      state = res.nextState;
    });

    assert.equal(fired, 1);

    // Immediate follow-up oscillation inside 2500ms cooldown should not re-trigger
    let firedDuringCooldown = 0;
    xs.forEach((x, idx) => {
      const res = updateWaveDetector(fakeHand(x), state, 1700 + idx * 80);
      if (res.waved) firedDuringCooldown += 1;
      state = res.nextState;
    });
    assert.equal(firedDuringCooldown, 0);
  });

  it('ignores tiny jitter without horizontal span', () => {
    let state = INITIAL_WAVE_STATE;
    const xs = [0.5, 0.51, 0.495, 0.51, 0.498, 0.505, 0.499];
    let fired = 0;

    xs.forEach((x, idx) => {
      const res = updateWaveDetector(fakeHand(x), state, 1000 + idx * 80);
      if (res.waved) fired += 1;
      state = res.nextState;
    });

    assert.equal(fired, 0);
  });
});
