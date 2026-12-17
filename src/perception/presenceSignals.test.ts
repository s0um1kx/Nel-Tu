import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { LandmarkPoint } from './faceMapper.ts';
import {
  INITIAL_PRESENCE_STATE,
  detectStaticHandGesture,
  updatePresenceSignals,
  type BlendshapeCategory,
} from './presenceSignals.ts';

function fakeFace(opts: {
  cx?: number;
  cy?: number;
  span?: number;
  yawOffset?: number;
} = {}): LandmarkPoint[] {
  const cx = opts.cx ?? 0.5;
  const cy = opts.cy ?? 0.45;
  const span = opts.span ?? 0.22;
  const yaw = opts.yawOffset ?? 0;
  const pts: LandmarkPoint[] = Array.from({ length: 270 }, () => ({ x: cx, y: cy }));
  pts[0] = { x: cx - span / 2, y: cy - span / 2 };
  pts[1] = { x: cx + yaw * span * 0.25, y: cy };
  pts[13] = { x: cx, y: cy + span * 0.11 };
  pts[33] = { x: cx - span * 0.24, y: cy - span * 0.1 };
  pts[168] = { x: cx, y: cy - span * 0.18 };
  pts[263] = { x: cx + span * 0.24, y: cy - span * 0.1 };
  pts[2] = { x: cx + span / 2, y: cy + span / 2 };
  return pts;
}

function fakeBlendshapes(smile = 0, jaw = 0, blink = 0): BlendshapeCategory[] {
  return [
    { categoryName: 'mouthSmileLeft', score: smile },
    { categoryName: 'mouthSmileRight', score: smile },
    { categoryName: 'jawOpen', score: jaw },
    { categoryName: 'eyeBlinkLeft', score: blink },
    { categoryName: 'eyeBlinkRight', score: blink },
  ];
}

function fakeFingerHeart(): LandmarkPoint[] {
  const pts: LandmarkPoint[] = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.6 }));
  pts[0] = { x: 0.5, y: 0.7 };
  pts[2] = { x: 0.47, y: 0.62 };
  pts[4] = { x: 0.5, y: 0.5 };
  pts[5] = { x: 0.54, y: 0.58 };
  pts[6] = { x: 0.53, y: 0.53 };
  pts[8] = { x: 0.51, y: 0.51 };
  pts[10] = { x: 0.52, y: 0.6 };
  pts[12] = { x: 0.52, y: 0.66 };
  pts[14] = { x: 0.5, y: 0.62 };
  pts[16] = { x: 0.5, y: 0.68 };
  pts[18] = { x: 0.48, y: 0.63 };
  pts[20] = { x: 0.48, y: 0.69 };
  return pts;
}

function fakeThumbsUp(): LandmarkPoint[] {
  const pts: LandmarkPoint[] = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.55 }));
  pts[0] = { x: 0.45, y: 0.6 };
  pts[2] = { x: 0.48, y: 0.52 };
  pts[4] = { x: 0.49, y: 0.38 };
  pts[5] = { x: 0.54, y: 0.54 };
  pts[6] = { x: 0.59, y: 0.54 };
  pts[8] = { x: 0.51, y: 0.56 };
  pts[10] = { x: 0.59, y: 0.58 };
  pts[12] = { x: 0.51, y: 0.6 };
  return pts;
}

describe('presenceSignals', () => {
  it('rejects a single noisy frame and fires only on sustained smile', () => {
    let state = INITIAL_PRESENCE_STATE;
    const face = fakeFace();

    // Enter over 250ms
    for (let t = 1000; t <= 1300; t += 100) {
      const res = updatePresenceSignals(
        { faceLandmarks: [face], faceBlendshapes: [fakeBlendshapes(0, 0, 0)] },
        state,
        t,
      );
      state = res.nextState;
    }
    assert.equal(state.hasEntered, true);

    // Single noisy smile frame does not emit user_smiled
    const spike = updatePresenceSignals(
      { faceLandmarks: [face], faceBlendshapes: [fakeBlendshapes(0.95, 0, 0)] },
      state,
      1400,
    );
    assert.equal(spike.events.some((e) => e.type === 'user_smiled'), false);
    state = spike.nextState;

    // Sustained smile over ~600ms emits user_smiled
    let smiled = false;
    for (let t = 1500; t <= 2200; t += 100) {
      const res = updatePresenceSignals(
        { faceLandmarks: [face], faceBlendshapes: [fakeBlendshapes(0.85, 0, 0)] },
        state,
        t,
      );
      state = res.nextState;
      if (res.events.some((e) => e.type === 'user_smiled')) smiled = true;
    }
    assert.equal(smiled, true);
  });

  it('detects finger_heart and thumbs_up static hand gestures', () => {
    assert.equal(detectStaticHandGesture([fakeFingerHeart()]), 'finger_heart');
    assert.equal(detectStaticHandGesture([fakeThumbsUp()]), 'thumbs_up');

    let state = INITIAL_PRESENCE_STATE;
    let heartFired = false;
    for (let t = 1000; t <= 1400; t += 100) {
      const res = updatePresenceSignals(
        { faceLandmarks: [fakeFace()], handLandmarks: [fakeFingerHeart()] },
        state,
        t,
      );
      state = res.nextState;
      if (res.events.some((e) => e.type === 'user_finger_heart')) heartFired = true;
    }
    assert.equal(heartFired, true);
  });

  it('detects look-away long and looked-back recovery', () => {
    let state = INITIAL_PRESENCE_STATE;
    for (let t = 1000; t <= 1300; t += 100) {
      state = updatePresenceSignals({ faceLandmarks: [fakeFace()] }, state, t).nextState;
    }

    let lookedAway = false;
    for (let t = 1400; t <= 8200; t += 200) {
      const res = updatePresenceSignals(
        { faceLandmarks: [fakeFace({ yawOffset: 1.5 })] },
        state,
        t,
      );
      state = res.nextState;
      if (res.events.some((e) => e.type === 'user_looked_away_long')) lookedAway = true;
    }
    assert.equal(lookedAway, true);

    let lookedBack = false;
    for (let t = 8300; t <= 9200; t += 150) {
      const res = updatePresenceSignals(
        { faceLandmarks: [fakeFace({ yawOffset: 0 })] },
        state,
        t,
      );
      state = res.nextState;
      if (res.events.some((e) => e.type === 'user_looked_back')) lookedBack = true;
    }
    assert.equal(lookedBack, true);
  });
});
