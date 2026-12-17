import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_TRACKER_STATE,
  mapFaceLandmarks,
  summarizeFace,
  type LandmarkPoint,
} from './faceMapper.ts';

function fakeFace(cx: number, cy: number, width: number): LandmarkPoint[] {
  const half = width / 2;
  return [
    { x: cx - half, y: cy - half },
    { x: cx, y: cy },
    { x: cx + half, y: cy + half },
  ];
}

describe('faceMapper', () => {
  it('summarizes mirrored coordinates and face span', () => {
    const face = fakeFace(0.25, 0.45, 0.2);
    const summary = summarizeFace(face);
    if (!summary) assert.fail('expected face summary');
    assert.ok(Math.abs(summary.mirroredX - 0.75) < 1e-6);
    assert.ok(Math.abs(summary.y - 0.45) < 1e-6);
    assert.ok(Math.abs(summary.span - 0.2) < 1e-6);
  });

  it('emits user_present, debounces leave, and emits user_returned', () => {
    const s0 = INITIAL_TRACKER_STATE;
    const f1 = mapFaceLandmarks([fakeFace(0.5, 0.45, 0.22)], s0, 1000);
    assert.equal(f1.perception.present, true);
    assert.equal(f1.events[0]?.event, 'user_present');

    // Brief flicker under 700ms stays present
    const flicker = mapFaceLandmarks([], f1.nextState, 1400);
    assert.equal(flicker.perception.present, true);
    assert.equal(flicker.events.length, 0);

    // Absent past 700ms triggers user_left
    const left = mapFaceLandmarks([], flicker.nextState, 1800);
    assert.equal(left.perception.present, false);
    assert.equal(left.events[0]?.event, 'user_left');

    // Returning after > 2000ms emits user_returned
    const returned = mapFaceLandmarks([fakeFace(0.4, 0.45, 0.22)], left.nextState, 4200);
    assert.equal(returned.perception.present, true);
    assert.equal(returned.events[0]?.event, 'user_returned');
    assert.ok(returned.perception.gazeX > 0);
  });

  it('emits second_person and glances toward the second face', () => {
    const f1 = mapFaceLandmarks([fakeFace(0.5, 0.45, 0.28)], INITIAL_TRACKER_STATE, 1000);
    const f2 = mapFaceLandmarks(
      [fakeFace(0.5, 0.45, 0.28), fakeFace(0.85, 0.45, 0.16)],
      f1.nextState,
      1200,
    );
    assert.equal(f2.perception.secondPerson, true);
    assert.equal(f2.events[0]?.event, 'second_person');
    // Second face at x=0.85 mirrors to 0.15 -> negative gazeX
    assert.ok(f2.perception.gazeX < -5);
  });
});
