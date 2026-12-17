export type PerceptionEventKind =
  | 'user_present'
  | 'user_left'
  | 'user_returned'
  | 'face_position'
  | 'looking_at_screen'
  | 'second_person'
  | 'hand_wave'
  | 'long_silence';

export interface PerceptionEvent {
  event: PerceptionEventKind;
  face_position: [number, number];
  looking_at_screen: boolean;
  second_person: boolean;
  hand_wave: boolean;
  at: number;
}

export type PresenceEventType =
  | 'user_entered'
  | 'user_returned'
  | 'user_left'
  | 'user_waved'
  | 'user_finger_heart'
  | 'user_thumbs_up'
  | 'user_smiled'
  | 'user_laughing'
  | 'user_tired'
  | 'user_looked_away_long'
  | 'user_looked_back'
  | 'user_came_close'
  | 'user_moved_away'
  | 'user_sudden_movement'
  | 'second_person_entered'
  | 'long_silence';

export interface PresenceEvent {
  type: PresenceEventType;
  confidence: number;
  startedAt: number;
  durationMs: number;
  intensity: number;
  context: Record<string, string | number | boolean>;
}

export type DistanceBand = 'near' | 'medium' | 'far';
export type HandGestureKind = 'none' | 'wave' | 'finger_heart' | 'thumbs_up';

export interface SmoothedSignals {
  facePresent: boolean;
  absenceDurationMs: number;
  distance: DistanceBand;
  headYaw: number;
  headPitch: number;
  gazeAtCamera: boolean;
  smileScore: number;
  mouthOpen: number;
  eyesClosedDurationMs: number;
  tiredScore: number;
  handPresent: boolean;
  handGesture: HandGestureKind;
  secondPerson: boolean;
  lightingDark: boolean;
  confidence: number;
}

export const INITIAL_SIGNALS: SmoothedSignals = {
  facePresent: false,
  absenceDurationMs: 0,
  distance: 'medium',
  headYaw: 0,
  headPitch: 0,
  gazeAtCamera: true,
  smileScore: 0,
  mouthOpen: 0,
  eyesClosedDurationMs: 0,
  tiredScore: 0,
  handPresent: false,
  handGesture: 'none',
  secondPerson: false,
  lightingDark: false,
  confidence: 0,
};

export type CameraState =
  | { kind: 'off' }
  | { kind: 'requesting' }
  | { kind: 'active'; stream: MediaStream; label: string }
  | { kind: 'error'; reason: 'denied' | 'unavailable'; message: string };

export interface PerceptionInput {
  source: 'pointer' | 'camera';
  present: boolean;
  gazeX: number;
  gazeY: number;
  proximity: number;
  secondPerson: boolean;
  waving: boolean;
}
