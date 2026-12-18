import type { ExprName } from '../rig/types';
import type { ActionPlan } from '../voice/types';
import type { ProactiveEventPayload } from './proactiveSpeech';

export interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface BrainContext {
  mood: number;
  energy: number;
  affection: number;
  present: boolean;
  cameraActive?: boolean;
  distance?: string;
  secondPerson?: boolean;
  expression: ExprName;
  recentEvents: string[];
  memorySummary?: string;
  userName?: string;
}

export interface BrainRequest {
  text: string;
  history: ChatTurn[];
  context: BrainContext;
  imageBase64?: string;
  proactive?: ProactiveEventPayload;
}

export type BrainProvider = 'local-sidecar' | 'ollama' | 'local-fallback';

export interface LocalStackHealth {
  sidecarOnline: boolean;
  ollamaReachable: boolean;
  textModel: string;
  visionModel: string;
  sttAvailable: boolean;
  ttsAvailable: boolean;
  ttsBackend: string;
  voiceCloneReady: boolean;
}

export interface BrainResponse {
  source: BrainProvider;
  model: string;
  plan: ActionPlan;
  warning?: string;
}

const VALID_EMOTIONS: readonly ExprName[] = [
  'Neutral',
  'Happy',
  'Sleepy',
  'Annoyed',
  'Surprised',
  'Shy',
];
const VALID_GAZE = new Set<ActionPlan['gaze']>(['user_face', 'away', 'down']);
const VALID_GESTURE = new Set<ActionPlan['gesture']>(['none', 'nod', 'small_wave']);
const VALID_MOOD = new Set<ActionPlan['moodChange']>(['none', 'happier', 'annoyed', 'shy']);

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function normalizeEmotion(raw: unknown): ExprName {
  if (typeof raw !== 'string') return 'Neutral';
  const lowered = raw.trim().toLowerCase();
  const match = VALID_EMOTIONS.find((e) => e.toLowerCase() === lowered);
  return match ?? 'Neutral';
}

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    const parsed: unknown = JSON.parse(candidate.slice(start, end + 1));
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export function parseActionPlan(raw: unknown, fallbackSay = 'Hmm? Say that again.'): ActionPlan {
  const obj =
    typeof raw === 'string'
      ? extractJsonObject(raw)
      : typeof raw === 'object' && raw !== null && !Array.isArray(raw)
        ? (raw as Record<string, unknown>)
        : null;

  if (!obj) {
    const plain = typeof raw === 'string' && raw.trim() ? raw.trim().slice(0, 220) : fallbackSay;
    return {
      say: plain,
      emotion: 'Neutral',
      emotionStrength: 0.75,
      gaze: 'user_face',
      headTilt: 0,
      gesture: 'nod',
      moodChange: 'none',
    };
  }

  const say = typeof obj.say === 'string' && obj.say.trim() ? obj.say.trim() : fallbackSay;
  const emotion = normalizeEmotion(obj.emotion);
  const rawStrength = typeof obj.emotionStrength === 'number'
    ? obj.emotionStrength
    : typeof obj.emotion_strength === 'number'
      ? obj.emotion_strength
      : 0.85;
  const rawGaze = obj.gaze;
  const gaze: ActionPlan['gaze'] =
    typeof rawGaze === 'string' && VALID_GAZE.has(rawGaze as ActionPlan['gaze'])
      ? (rawGaze as ActionPlan['gaze'])
      : 'user_face';
  const rawTilt = typeof obj.headTilt === 'number'
    ? obj.headTilt
    : typeof obj.head_tilt === 'number'
      ? obj.head_tilt
      : 0;
  const rawGesture = obj.gesture === 'wave' ? 'small_wave' : obj.gesture;
  const gesture: ActionPlan['gesture'] =
    typeof rawGesture === 'string' && VALID_GESTURE.has(rawGesture as ActionPlan['gesture'])
      ? (rawGesture as ActionPlan['gesture'])
      : 'none';
  const rawMood = obj.moodChange ?? obj.mood_change;
  const moodChange: ActionPlan['moodChange'] =
    typeof rawMood === 'string' && VALID_MOOD.has(rawMood as ActionPlan['moodChange'])
      ? (rawMood as ActionPlan['moodChange'])
      : 'none';

  return {
    say,
    emotion,
    emotionStrength: clamp(rawStrength, 0, 1),
    gaze,
    headTilt: clamp(rawTilt, -1, 1),
    gesture,
    moodChange,
  };
}

export function buildCompanionSystemPrompt(context: BrainContext, hasImage = false): string {
  const events = context.recentEvents.slice(0, 4).join(', ') || 'none';
  const visionRule = hasImage
    ? 'Your camera eye is ON and a live webcam photo of the user is attached right now. Answer directly about what you see (their face, expression, clothing, pose, objects, or room) in character without ever saying you lack camera access.'
    : context.cameraActive
      ? `Your camera eye is ON (face_visible=${context.present}, distance=${context.distance ?? 'Medium'}, second_person=${Boolean(context.secondPerson)}). You can sense their presence and gaze.`
      : 'Your camera eye is currently OFF. If the user asks you to look at them, playfully tell them to click Camera so you can see them.';
  return [
    'You are Nel-Tu, an original, playful, loyal, lightly teasing 2D virtual companion living on the user screen.',
    'Keep "say" natural for spoken voice: 1 to 2 short sentences, no markdown, no stage directions, no emojis.',
    visionRule,
    `Current state: mood=${context.mood.toFixed(2)}, energy=${Math.round(context.energy * 100)}%, affection=${Math.round(context.affection * 100)}%, user_present=${context.present}, current_expression=${context.expression}, recent_events=[${events}].`,
    ...(context.memorySummary ? [`Remembered context:\n${context.memorySummary}`] : []),
    'Reply ONLY with valid JSON using these exact keys:',
    '{"say":"string","emotion":"Neutral|Happy|Sleepy|Annoyed|Surprised|Shy","emotion_strength":0.0-1.0,"gaze":"user_face|away|down","head_tilt":-1.0-1.0,"gesture":"none|nod|small_wave","mood_change":"none|happier|annoyed|shy"}',
  ].join('\n');
}

export function buildFallbackPlan(userText: string, context: BrainContext): ActionPlan {
  const q = userText.trim().toLowerCase();

  if (/\b(hi|hello|hey|morning|evening|back)\b/.test(q)) {
    const namePart = context.userName ? `, ${context.userName}` : '';
    return {
      say: context.affection > 0.45
        ? `Hey${namePart}! Good to see you again. Did you miss me?`
        : `Oh, hey there${namePart}. I noticed you right away.`,
      emotion: 'Happy',
      emotionStrength: 0.9,
      gaze: 'user_face',
      headTilt: 0.35,
      gesture: 'small_wave',
      moodChange: 'happier',
    };
  }

  if (/\b(cute|pretty|love|awesome|amazing|smart|good job|best)\b/.test(q)) {
    return {
      say: 'W-wait, saying that out of nowhere is unfair. Thanks though.',
      emotion: 'Shy',
      emotionStrength: 0.9,
      gaze: 'down',
      headTilt: -0.3,
      gesture: 'nod',
      moodChange: 'shy',
    };
  }

  if (/\b(tired|sleepy|bored|night|bed)\b/.test(q)) {
    return {
      say: 'Mmm, yeah, it is getting quiet. Do not fall asleep on me yet.',
      emotion: 'Sleepy',
      emotionStrength: 0.85,
      gaze: 'away',
      headTilt: 0.4,
      gesture: 'nod',
      moodChange: 'none',
    };
  }

  if (/\b(annoying|stupid|shut up|dumb|useless|ignore)\b/.test(q)) {
    return {
      say: 'Excuse me? Watch it, or I will actually get annoyed with you.',
      emotion: 'Annoyed',
      emotionStrength: 0.9,
      gaze: 'user_face',
      headTilt: -0.35,
      gesture: 'none',
      moodChange: 'annoyed',
    };
  }

  if (/\b(who|what are you|name)\b/.test(q)) {
    return {
      say: 'I am Nel-Tu, your virtual companion. I can watch the room, listen when you talk, and keep you company.',
      emotion: 'Happy',
      emotionStrength: 0.75,
      gaze: 'user_face',
      headTilt: 0.25,
      gesture: 'nod',
      moodChange: 'happier',
    };
  }

  if (q.includes('?')) {
    return {
      say: 'Good question. Start Ollama locally with qwen2.5:3b and I can think way deeper about that.',
      emotion: 'Surprised',
      emotionStrength: 0.65,
      gaze: 'user_face',
      headTilt: 0.3,
      gesture: 'nod',
      moodChange: 'none',
    };
  }

  return {
    say: 'Got it, I am listening. Start local Ollama to unlock full offline AI replies.',
    emotion: 'Happy',
    emotionStrength: 0.65,
    gaze: 'user_face',
    headTilt: 0.2,
    gesture: 'nod',
    moodChange: 'happier',
  };
}
