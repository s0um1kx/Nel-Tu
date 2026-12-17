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
