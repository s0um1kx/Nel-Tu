import baseImg from '../assets/rig/00_base.png';
import hairWeightImg from '../assets/rig/hair_weight.png';
import chestWeightImg from '../assets/rig/chest_weight.png';
import headWeightImg from '../assets/rig/head_weight.png';
import irisLeft from '../assets/rig/05_iris_left.png';
import irisRight from '../assets/rig/05_iris_right.png';
import mouthClosed from '../assets/rig/07_mouth_closed.png';
import mouthA from '../assets/rig/07_mouth_A.png';
import mouthE from '../assets/rig/07_mouth_E.png';
import mouthI from '../assets/rig/07_mouth_I.png';
import mouthO from '../assets/rig/07_mouth_O.png';
import mouthU from '../assets/rig/07_mouth_U.png';

export type Mouth = 'closed' | 'A' | 'E' | 'I' | 'O' | 'U';
export type ExprName = 'Neutral' | 'Happy' | 'Sleepy' | 'Annoyed' | 'Surprised' | 'Shy';
export type Mode = 'Idle' | 'Listening' | 'Talking';

export interface Preset {
  irisX: number;
  irisY: number;
  irisScale: number;
  browY: number;
  browLeftRotate: number;
  browRightRotate: number;
  eyelid: number;
  mouth: Mouth;
  mouthSX: number;
  mouthSY: number;
  blush: number;
}

export interface Sliders {
  pupilX: number;
  pupilY: number;
  browY: number;
  eyelid: number;
  sway: number;
  breathing: number;
  headMotion: number;
  emotion: number;
}

export interface Frame {
  irisScale: number;
  browY: number;
  browLeftRotate: number;
  browRightRotate: number;
  eyelid: number;
  blush: number;
  blink: number;
  gazeX: number;
  gazeY: number;
  headAngle: number;
  headNod: number;
  breath: number;
  hairAmp: number;
  hairPhase: number;
  mouth: Mouth;
  mouthSX: number;
  mouthSY: number;
  browExtra: number;
}

export interface MemoryEvent {
  label: string;
  at: number;
}

export interface Snapshot {
  present: boolean;
  distance: string;
  pointerState: string;
  sudden: boolean;
  mood: number;
  energy: number;
  affection: number;
  attention: number;
  memory: MemoryEvent[];
  now: number;
}

export const RIG_ASSETS = {
  baseImg,
  hairWeightImg,
  chestWeightImg,
  headWeightImg,
  irisLeft,
  irisRight,
};

export const PRESETS: Record<ExprName, Preset> = {
  Neutral:   { irisX: 0,  irisY: 0,  irisScale: 1,    browY: 0,   browLeftRotate: 0,  browRightRotate: 0,  eyelid: 0,    mouth: 'closed', mouthSX: 1,    mouthSY: 1,    blush: 0 },
  Happy:     { irisX: 0,  irisY: -2, irisScale: 1.03, browY: -10, browLeftRotate: -4, browRightRotate: 4,  eyelid: 0.06, mouth: 'A',      mouthSX: 1.04, mouthSY: 0.88, blush: 0.42 },
  Sleepy:    { irisX: 0,  irisY: 7,  irisScale: 0.96, browY: 6,   browLeftRotate: 3,  browRightRotate: -3, eyelid: 0.72, mouth: 'O',      mouthSX: 0.72, mouthSY: 0.78, blush: 0 },
  Annoyed:   { irisX: 10, irisY: 2,  irisScale: 0.98, browY: 8,   browLeftRotate: 9,  browRightRotate: -9, eyelid: 0.38, mouth: 'I',      mouthSX: 0.92, mouthSY: 0.78, blush: 0 },
  Surprised: { irisX: 0,  irisY: -2, irisScale: 0.88, browY: -15, browLeftRotate: -4, browRightRotate: 4,  eyelid: 0,    mouth: 'O',      mouthSX: 0.94, mouthSY: 1.04, blush: 0.15 },
  Shy:       { irisX: -9, irisY: 6,  irisScale: 0.98, browY: -6,  browLeftRotate: -8, browRightRotate: 8,  eyelid: 0.38, mouth: 'U',      mouthSX: 0.88, mouthSY: 0.88, blush: 0.85 },
};

export const VALENCE: Record<ExprName, number> = {
  Neutral: 0,
  Happy: 0.8,
  Sleepy: -0.2,
  Annoyed: -0.7,
  Surprised: 0.3,
  Shy: 0.4,
};

export const EXPRESSIONS: ExprName[] = ['Neutral', 'Happy', 'Sleepy', 'Annoyed', 'Surprised', 'Shy'];

export const MOUTHS: { id: Mouth; label: string; src: string }[] = [
  { id: 'closed', label: 'Closed', src: mouthClosed },
  { id: 'A', label: 'A', src: mouthA },
  { id: 'E', label: 'E', src: mouthE },
  { id: 'I', label: 'I', src: mouthI },
  { id: 'O', label: 'O', src: mouthO },
  { id: 'U', label: 'U', src: mouthU },
];

export const DEFAULT_SLIDERS: Sliders = {
  pupilX: 0,
  pupilY: 0,
  browY: 0,
  eyelid: 0,
  sway: 1.0,
  breathing: 1.0,
  headMotion: 1.0,
  emotion: 1.0,
};

export const BRAIN_DEFAULT = { mood: 0, energy: 0.75, affection: 0.3, attention: 0.5 };

export const FRAME0: Frame = {
  irisScale: 1,
  browY: 0,
  browLeftRotate: 0,
  browRightRotate: 0,
  eyelid: 0,
  blush: 0,
  blink: 0,
  gazeX: 0,
  gazeY: 0,
  headAngle: 0,
  headNod: 0,
  breath: 0,
  hairAmp: 0,
  hairPhase: 0,
  mouth: 'closed',
  mouthSX: 1,
  mouthSY: 1,
  browExtra: 0,
};

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const rand = (lo: number, hi: number) => lo + Math.random() * (hi - lo);
export const smooth = (t: number) => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};
