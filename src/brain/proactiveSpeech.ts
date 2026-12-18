import type { PresenceEventType } from '../perception/types.ts';
import type { ActionPlan } from '../voice/types.ts';
import type { BrainContext } from './actionPlan.ts';

export interface ProactiveEventPayload {
  eventType: PresenceEventType;
  absenceDurationMs?: number;
  lastLines?: string[];
  timeOfDay?: string;
}

const VALID_PRESENCE_TYPES = new Set<PresenceEventType>([
  'user_entered',
  'user_returned',
  'user_left',
  'user_waved',
  'user_finger_heart',
  'user_thumbs_up',
  'user_smiled',
  'user_laughing',
  'user_tired',
  'user_looked_away_long',
  'user_looked_back',
  'user_came_close',
  'user_moved_away',
  'user_sudden_movement',
  'second_person_entered',
  'long_silence',
]);

export function isPresenceEventType(raw: unknown): raw is PresenceEventType {
  return typeof raw === 'string' && VALID_PRESENCE_TYPES.has(raw as PresenceEventType);
}

export function buildProactiveSystemPrompt(
  payload: ProactiveEventPayload,
  context: BrainContext,
): string {
  const avoid = (payload.lastLines ?? []).slice(-4).join(' | ') || 'none';
  const awayMin = Math.round((payload.absenceDurationMs ?? 0) / 60_000);
  return [
    'You are Nel-Tu, a close virtual companion on a video call, not an assistant.',
    'Keep proactive speech warm, natural, and ultra-short: 1 to 2 short sentences maximum, spoken out loud cleanly without markdown or emojis.',
    'Never say "I detect", "your face", "emotion score", or "As an AI". Speak like a real friend on a call.',
    'Ask at most one gentle question, then leave room for them to reply. Never repeat recent lines.',
    `Trigger event: ${payload.eventType}${awayMin >= 1 ? ` (away ~${awayMin} minutes)` : ''}${payload.timeOfDay ? `, time=${payload.timeOfDay}` : ''}.`,
    `Companion brain state: mood=${context.mood.toFixed(2)}, energy=${Math.round(context.energy * 100)}%, affection=${Math.round(context.affection * 100)}%, user_name=${context.userName ?? 'unknown'}.`,
    ...(context.memorySummary ? [`Remembered context:\n${context.memorySummary}`] : []),
    `Recent spoken lines (do NOT repeat these exact phrasings): ${avoid}.`,
    'Reply ONLY with valid JSON using these exact keys:',
    '{"say":"string","emotion":"Neutral|Happy|Sleepy|Annoyed|Surprised|Shy","emotion_strength":0.0-1.0,"gaze":"user_face|away|down","head_tilt":-1.0-1.0,"gesture":"none|nod|small_wave","mood_change":"none|happier|annoyed|shy"}',
  ].join('\n');
}

function pickNonRepeating(candidates: readonly string[], lastLines: readonly string[]): string {
  const recent = new Set(lastLines.map((s) => s.trim().toLowerCase()));
  return candidates.find((c) => !recent.has(c.trim().toLowerCase())) ?? candidates[0];
}

export function buildProactiveFallbackPlan(
  payload: ProactiveEventPayload,
  context: BrainContext,
): ActionPlan {
  const name = context.userName;
  const avoid = payload.lastLines ?? [];
  const awayMs = payload.absenceDurationMs ?? 0;

  switch (payload.eventType) {
    case 'user_entered': {
      const options = name
        ? [
            `Oh, hey ${name}! Good to see you here.`,
            `There you are, ${name}. Ready to hang out?`,
          ]
        : [
            'Oh, hey there! What should I call you?',
            'Hi! Good to finally see you. Do you have a name I should remember?',
          ];
      return {
        say: pickNonRepeating(options, avoid),
        emotion: 'Happy',
        emotionStrength: 0.9,
        gaze: 'user_face',
        headTilt: 0.28,
        gesture: 'small_wave',
        moodChange: 'happier',
      };
    }
    case 'user_returned': {
      const longAway = awayMs >= 1_200_000;
      const options = longAway
        ? [
            name ? `Welcome back, ${name}! You were gone for a bit.` : 'Hey, you came back! That felt like a long break.',
            'Oh, there you are again! Everything go alright while you stepped out?',
          ]
        : [
            'Back already?',
            'Oh, speedy return. Missed something?',
          ];
      return {
        say: pickNonRepeating(options, avoid),
        emotion: 'Happy',
        emotionStrength: longAway ? 0.9 : 0.65,
        gaze: 'user_face',
        headTilt: 0.22,
        gesture: longAway ? 'small_wave' : 'nod',
        moodChange: 'happier',
      };
    }
    case 'user_waved':
      return {
        say: pickNonRepeating(
          ['Hey, that was a wave, right? Hi!', 'Hey! Waving back at you.'],
          avoid,
        ),
        emotion: 'Happy',
        emotionStrength: 0.88,
        gaze: 'user_face',
        headTilt: -0.3,
        gesture: 'small_wave',
        moodChange: 'happier',
      };
    case 'user_finger_heart':
      return {
        say: pickNonRepeating(
          ['W-wait, a finger heart? That caught me off guard.', 'Okay, that is pretty sweet of you.'],
          avoid,
        ),
        emotion: 'Shy',
        emotionStrength: 0.92,
        gaze: 'down',
        headTilt: -0.3,
        gesture: 'nod',
        moodChange: 'shy',
      };
    case 'user_smiled':
      return {
        say: pickNonRepeating(
          ['Someone looks in a good mood today.', 'Hold on, why that sudden smile?'],
          avoid,
        ),
        emotion: 'Happy',
        emotionStrength: 0.72,
        gaze: 'user_face',
        headTilt: 0.18,
        gesture: 'nod',
        moodChange: 'happier',
      };
    case 'user_laughing':
      return {
        say: pickNonRepeating(
          ['Wait, what happened? You are cracking up.', 'Okay, now I want to know what is so funny.'],
          avoid,
        ),
        emotion: 'Happy',
        emotionStrength: 0.9,
        gaze: 'user_face',
        headTilt: 0.25,
        gesture: 'nod',
        moodChange: 'happier',
      };
    case 'user_tired':
      return {
        say: pickNonRepeating(
          ['You look pretty sleepy. Want to take a quick breather?', 'Long day? Take it easy for a minute if you need to.'],
          avoid,
        ),
        emotion: 'Sleepy',
        emotionStrength: 0.78,
        gaze: 'user_face',
        headTilt: 0.24,
        gesture: 'nod',
        moodChange: 'none',
      };
    case 'user_looked_away_long':
      return {
        say: pickNonRepeating(
          ['Still with me over there?', 'Looks like something got your focus.'],
          avoid,
        ),
        emotion: 'Neutral',
        emotionStrength: 0.5,
        gaze: 'away',
        headTilt: 0.2,
        gesture: 'none',
        moodChange: 'none',
      };
    case 'user_came_close':
      return {
        say: pickNonRepeating(
          ['Whoa, that is super close!', 'Okay, checking something up close there?'],
          avoid,
        ),
        emotion: 'Surprised',
        emotionStrength: 0.85,
        gaze: 'user_face',
        headTilt: -0.32,
        gesture: 'none',
        moodChange: 'none',
      };
    case 'second_person_entered':
      return {
        say: pickNonRepeating(
          ['Oh! Looks like you have company.', 'Wait, did someone else just walk in?'],
          avoid,
        ),
        emotion: 'Surprised',
        emotionStrength: 0.82,
        gaze: 'away',
        headTilt: 0.25,
        gesture: 'none',
        moodChange: 'none',
      };
    case 'long_silence':
      return {
        say: pickNonRepeating(
          [
            name ? `Nice and quiet today, huh ${name}?` : 'Pretty quiet right now. How is your day treating you?',
            'Still keeping you company over here. Working on anything fun?',
          ],
          avoid,
        ),
        emotion: 'Neutral',
        emotionStrength: 0.55,
        gaze: 'user_face',
        headTilt: 0.16,
        gesture: 'nod',
        moodChange: 'none',
      };
    default:
      return {
        say: pickNonRepeating(['Still here with you.', 'Good to have you nearby.'], avoid),
        emotion: 'Neutral',
        emotionStrength: 0.55,
        gaze: 'user_face',
        headTilt: 0.15,
        gesture: 'nod',
        moodChange: 'none',
      };
  }
}
