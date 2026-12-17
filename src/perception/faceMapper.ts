import type { PerceptionEvent, PerceptionInput } from './types';

export interface LandmarkPoint {
  x: number;
  y: number;
  z?: number;
}

export interface FaceSummary {
  mirroredX: number;
  y: number;
  span: number;
}

export interface FaceTrackerState {
  present: boolean;
  hasSeenUser: boolean;
  lastSeenAt: number;
  absentSince: number;
  secondPersonPresent: boolean;
  secondPersonGlanceUntil: number;
  lastGazeX: number;
  lastGazeY: number;
}

export const INITIAL_TRACKER_STATE: FaceTrackerState = {
  present: false,
  hasSeenUser: false,
  lastSeenAt: 0,
  absentSince: 0,
  secondPersonPresent: false,
  secondPersonGlanceUntil: 0,
  lastGazeX: 0,
  lastGazeY: 0,
};

const ABSENCE_DEBOUNCE_MS = 700;
const RETURN_GREET_MS = 2000;
const SECOND_PERSON_GLANCE_MS = 1800;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function summarizeFace(landmarks: readonly LandmarkPoint[]): FaceSummary | null {
  if (landmarks.length === 0) return null;
  let minX = 1;
  let maxX = 0;
  let minY = 1;
  let maxY = 0;
  for (const pt of landmarks) {
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
  }
  const anchor = landmarks[1] ?? { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
  return {
    mirroredX: clamp(1 - anchor.x, 0, 1),
    y: clamp(anchor.y, 0, 1),
    span: clamp(maxX - minX, 0, 1),
  };
}

export function mapFaceLandmarks(
  faceLandmarks: readonly (readonly LandmarkPoint[])[],
  state: FaceTrackerState,
  now: number,
): {
  perception: PerceptionInput;
  nextState: FaceTrackerState;
  events: PerceptionEvent[];
} {
  const summaries = faceLandmarks
    .map(summarizeFace)
    .filter((f): f is FaceSummary => f !== null)
    .sort((a, b) => b.span - a.span);

  const events: PerceptionEvent[] = [];

  if (summaries.length === 0) {
    const missingFor = state.hasSeenUser ? now - state.lastSeenAt : 0;
    const stillPresent = state.present && missingFor < ABSENCE_DEBOUNCE_MS;

    if (state.present && !stillPresent) {
      events.push({
        event: 'user_left',
        face_position: [0.5, 0.5],
        looking_at_screen: false,
        second_person: false,
        hand_wave: false,
        at: now,
      });
    }

    return {
      perception: {
        source: 'camera',
        present: stillPresent,
        gazeX: state.lastGazeX,
        gazeY: state.lastGazeY,
        proximity: 0,
        secondPerson: false,
        waving: false,
      },
      nextState: {
        ...state,
        present: stillPresent,
        absentSince: state.present && !stillPresent ? now : state.absentSince,
        secondPersonPresent: false,
      },
      events,
    };
  }

  const primary = summaries[0];
  const secondary = summaries[1] ?? null;
  const secondPerson = secondary !== null;

  const returnedAfterAbsence =
    !state.present && state.hasSeenUser && state.absentSince > 0 && now - state.absentSince >= RETURN_GREET_MS;

  if (!state.hasSeenUser) {
    events.push({
      event: 'user_present',
      face_position: [primary.mirroredX, primary.y],
      looking_at_screen: Math.abs(primary.mirroredX - 0.5) < 0.36,
      second_person: secondPerson,
      hand_wave: false,
      at: now,
    });
  } else if (returnedAfterAbsence) {
    events.push({
      event: 'user_returned',
      face_position: [primary.mirroredX, primary.y],
      looking_at_screen: Math.abs(primary.mirroredX - 0.5) < 0.36,
      second_person: secondPerson,
      hand_wave: false,
      at: now,
    });
  }

  let glanceUntil = state.secondPersonGlanceUntil;
  if (secondPerson && !state.secondPersonPresent) {
    glanceUntil = now + SECOND_PERSON_GLANCE_MS;
    events.push({
      event: 'second_person',
      face_position: [secondary.mirroredX, secondary.y],
      looking_at_screen: true,
      second_person: true,
      hand_wave: false,
      at: now,
    });
  }

  const targetFace = secondPerson && now < glanceUntil ? secondary : primary;
  const gazeX = clamp((targetFace.mirroredX - 0.5) * 2 * 13, -13, 13);
  const gazeY = clamp((targetFace.y - 0.45) * 2 * 9, -9, 9);

  return {
    perception: {
      source: 'camera',
      present: true,
      gazeX,
      gazeY,
      proximity: primary.span,
      secondPerson,
      waving: false,
    },
    nextState: {
      present: true,
      hasSeenUser: true,
      lastSeenAt: now,
      absentSince: 0,
      secondPersonPresent: secondPerson,
      secondPersonGlanceUntil: glanceUntil,
      lastGazeX: gazeX,
      lastGazeY: gazeY,
    },
    events,
  };
}
