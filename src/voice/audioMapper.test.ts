import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_VAD_STATE,
  computeRms,
  mapVolumeToMouth,
  updateVadState,
} from './audioMapper.ts';

describe('audioMapper', () => {
  it('computes RMS volume from waveform samples', () => {
    assert.equal(computeRms([]), 0);
    assert.equal(computeRms([0, 0, 0]), 0);
    assert.ok(Math.abs(computeRms([0.5, -0.5, 0.5, -0.5]) - 0.5) < 1e-6);
  });

  it('maps silence and volume bands to mouth visemes', () => {
    assert.equal(mapVolumeToMouth(0.01, 0).mouth, 'closed');
    assert.equal(mapVolumeToMouth(0.08, 0).mouth, 'U');
    assert.equal(mapVolumeToMouth(0.18, 0).mouth, 'O');
    assert.equal(mapVolumeToMouth(0.4, 0).mouth, 'A');
    assert.ok(mapVolumeToMouth(0.5, 0).scaleY > 1);
  });

  it('debounces speech onset and silence end in VAD', () => {
    let state = INITIAL_VAD_STATE;

    // Brief transient spike under 90ms should not trigger speech
    const spike = updateVadState(0.2, state, 1000);
    assert.equal(spike.started, false);
    assert.equal(spike.speaking, false);
    state = spike.nextState;

    // Sustained speech past 90ms triggers started once
    const onset = updateVadState(0.2, state, 1120);
    assert.equal(onset.started, true);
    assert.equal(onset.speaking, true);
    state = onset.nextState;

    // Brief drop under 850ms stays speaking
    const pause = updateVadState(0, state, 1500);
    assert.equal(pause.ended, false);
    assert.equal(pause.speaking, true);
    state = pause.nextState;

    // Feed silence past 850ms threshold to settle smoothedRms below stop threshold
    let ended = false;
    for (let t = 1600; t <= 2800; t += 100) {
      const res = updateVadState(0, state, t);
      state = res.nextState;
      if (res.ended) ended = true;
    }
    assert.equal(ended, true);
    assert.equal(state.speaking, false);
  });
});
