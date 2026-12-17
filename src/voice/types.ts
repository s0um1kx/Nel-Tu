import type { ExprName } from '../rig/types';

export type MicState =
  | { kind: 'off' }
  | { kind: 'requesting' }
  | { kind: 'active'; stream: MediaStream; label: string }
  | { kind: 'error'; reason: 'denied' | 'unavailable'; message: string };

export type VoicePhase = 'idle' | 'listening' | 'thinking' | 'speaking';

export interface ActionPlan {
  say: string;
  emotion: ExprName;
  emotionStrength: number;
  gaze: 'user_face' | 'away' | 'down';
  headTilt: number;
  gesture: 'none' | 'nod' | 'small_wave';
  moodChange: 'none' | 'happier' | 'annoyed' | 'shy';
}
