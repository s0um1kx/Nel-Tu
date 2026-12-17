import type { PresenceEvent, PresenceEventType, SmoothedSignals } from '../perception/types.ts';
import type { ExprName } from '../rig/types.ts';

export type DecisionBand = 'silent' | 'react' | 'speak';

export type CooldownReason =
  | 'none'
  | 'user_speaking'
  | 'quiet_mode'
  | 'low_score'
  | 'nonverbal_only_event'
  | 'post_speech_cooldown'
  | 'greeted_once'
  | 'return_cooldown'
  | 'wave_cooldown'
  | 'smile_cooldown'
  | 'tired_cooldown'
  | 'small_talk_cooldown'
  | 'look_away_cooldown';

export interface NonverbalReaction {
  emotion?: ExprName;
  gaze: 'user' | 'away' | 'down' | 'search';
  headTilt: number;
  nod: boolean;
  browRaise: boolean;
  blushBoost: number;
  microHappyMs: number;
  blink: boolean;
  brainDelta: {
    mood: number;
    energy: number;
    affection: number;
    attention: number;
  };
  reasonLabel: string;
}

export interface InitiativeBreakdown {
  baseImportance: number;
  affectionBonus: number;
  moodMatch: number;
  novelty: number;
  repetitionPenalty: number;
  userBusyPenalty: number;
  recentSpeechPenalty: number;
  total: number;
}

export interface InitiativeState {
  greetedOnEnter: boolean;
  lastGreetingAt: number;
  lastWaveReplyAt: number;
  lastSmileCommentAt: number;
  lastTiredCommentAt: number;
  lastSmallTalkAt: number;
  lastLookAwayCheckAt: number;
  lastSpokenAt: number;
  lastEventType: PresenceEventType | null;
  lastEventAt: number;
  recentCounts: Partial<Record<PresenceEventType, number>>;
}

export interface InitiativeDecision {
  event: PresenceEvent;
  band: DecisionBand;
  blockedBy: CooldownReason;
  breakdown: InitiativeBreakdown;
  reaction: NonverbalReaction;
  evaluatedAt: number;
  cooldownUntil: number;
}

export interface InitiativeInput {
  event: PresenceEvent;
  signals: SmoothedSignals;
  brain: { mood: number; energy: number; affection: number; attention: number };
  userSpeaking: boolean;
  quietMode: boolean;
  now: number;
}

export const INITIAL_INITIATIVE_STATE: InitiativeState = {
  greetedOnEnter: false,
  lastGreetingAt: -Infinity,
  lastWaveReplyAt: -Infinity,
  lastSmileCommentAt: -Infinity,
  lastTiredCommentAt: -Infinity,
  lastSmallTalkAt: -Infinity,
  lastLookAwayCheckAt: -Infinity,
  lastSpokenAt: -Infinity,
  lastEventType: null,
  lastEventAt: -Infinity,
  recentCounts: {},
};

const GESTURE_EVENTS = new Set<PresenceEventType>([
  'user_waved',
  'user_finger_heart',
  'user_thumbs_up',
]);

const NONVERBAL_ONLY_EVENTS = new Set<PresenceEventType>([
  'user_left',
  'user_moved_away',
  'user_thumbs_up',
]);

const TARGET_MOOD: Record<PresenceEventType, number> = {
  user_entered: 0.4,
  user_returned: 0.4,
  user_left: -0.2,
  user_waved: 0.55,
  user_finger_heart: 0.65,
  user_thumbs_up: 0.45,
  user_smiled: 0.5,
  user_laughing: 0.65,
  user_tired: -0.25,
  user_looked_away_long: -0.1,
  user_looked_back: 0.2,
  user_came_close: 0.3,
  user_moved_away: 0,
  user_sudden_movement: 0.1,
  second_person_entered: 0.15,
  long_silence: 0.05,
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function eventImportance(ev: PresenceEvent): number {
  switch (ev.type) {
    case 'user_finger_heart':
      return 0.92;
    case 'user_entered':
      return 0.9;
    case 'user_waved':
      return 0.85;
    case 'user_returned': {
      const awayMs = Number(ev.context.absenceDurationMs ?? 0);
      if (awayMs >= 1_200_000) return 0.9;
      if (awayMs >= 120_000) return 0.72;
      return 0.56;
    }
    case 'second_person_entered':
      return 0.76;
    case 'user_came_close':
      return 0.75;
    case 'user_tired':
      return 0.72;
    case 'user_laughing':
      return 0.7;
    case 'long_silence':
      return 0.66;
    case 'user_thumbs_up':
      return 0.66;
    case 'user_looked_away_long':
      return 0.62;
    case 'user_sudden_movement':
      return 0.54;
    case 'user_smiled':
      return 0.44;
    case 'user_looked_back': {
      const awayMs = Number(ev.context.absenceDurationMs ?? 0);
      return awayMs >= 120_000 ? 0.68 : 0.44;
    }
    case 'user_left':
      return 0.38;
    case 'user_moved_away':
      return 0.3;
  }
}

export function reactionForEvent(ev: PresenceEvent, band: DecisionBand): NonverbalReaction {
  const dir = Math.random() < 0.5 ? -1 : 1;
  switch (ev.type) {
    case 'user_entered':
      return {
        emotion: 'Happy',
        gaze: 'user',
        headTilt: 0.25,
        nod: true,
        browRaise: true,
        blushBoost: 0.35,
        microHappyMs: 2200,
        blink: true,
        brainDelta: { mood: 0.08, energy: 0.08, affection: 0.03, attention: 0.25 },
        reasonLabel: 'User entered view',
      };
    case 'user_returned': {
      const awayMs = Number(ev.context.absenceDurationMs ?? 0);
      const longAway = awayMs >= 1_200_000;
      const shortAway = awayMs < 120_000;
      return {
        emotion: longAway ? 'Happy' : undefined,
        gaze: 'user',
        headTilt: longAway ? 0.35 : 0.15,
        nod: !shortAway,
        browRaise: longAway,
        blushBoost: longAway ? 0.45 : 0.2,
        microHappyMs: longAway ? 2400 : 1400,
        blink: true,
        brainDelta: {
          mood: longAway ? 0.1 : 0.04,
          energy: longAway ? 0.12 : 0.05,
          affection: longAway ? 0.07 : 0.02,
          attention: longAway ? 0.3 : 0.15,
        },
        reasonLabel: longAway ? 'Returned after long break' : 'Returned quickly',
      };
    }
    case 'user_waved':
      return {
        emotion: 'Happy',
        gaze: 'user',
        headTilt: -0.35 * dir,
        nod: true,
        browRaise: true,
        blushBoost: 0.55,
        microHappyMs: 1800,
        blink: true,
        brainDelta: { mood: 0.08, energy: 0.04, affection: 0.05, attention: 0.2 },
        reasonLabel: 'User waved',
      };
    case 'user_finger_heart':
      return {
        emotion: 'Shy',
        gaze: 'down',
        headTilt: -0.3,
        nod: true,
        browRaise: false,
        blushBoost: 0.9,
        microHappyMs: 1200,
        blink: true,
        brainDelta: { mood: 0.12, energy: 0.04, affection: 0.1, attention: 0.22 },
        reasonLabel: 'Finger heart gesture',
      };
    case 'user_thumbs_up':
      return {
        emotion: band === 'react' ? undefined : 'Happy',
        gaze: 'user',
        headTilt: 0.2,
        nod: true,
        browRaise: false,
        blushBoost: 0.25,
        microHappyMs: 1400,
        blink: false,
        brainDelta: { mood: 0.05, energy: 0.02, affection: 0.03, attention: 0.1 },
        reasonLabel: 'Thumbs up',
      };
    case 'user_smiled':
      return {
        emotion: band === 'speak' ? 'Happy' : undefined,
        gaze: 'user',
        headTilt: 0.15,
        nod: false,
        browRaise: false,
        blushBoost: 0.25,
        microHappyMs: 1600,
        blink: false,
        brainDelta: { mood: 0.05, energy: 0.02, affection: 0.02, attention: 0.08 },
        reasonLabel: 'User smiled',
      };
    case 'user_laughing':
      return {
        emotion: 'Happy',
        gaze: 'user',
        headTilt: 0.28,
        nod: true,
        browRaise: true,
        blushBoost: 0.4,
        microHappyMs: 2000,
        blink: true,
        brainDelta: { mood: 0.1, energy: 0.06, affection: 0.04, attention: 0.15 },
        reasonLabel: 'User laughing',
      };
    case 'user_tired':
      return {
        emotion: 'Sleepy',
        gaze: 'user',
        headTilt: 0.25,
        nod: true,
        browRaise: false,
        blushBoost: 0,
        microHappyMs: 0,
        blink: true,
        brainDelta: { mood: -0.03, energy: -0.04, affection: 0.04, attention: 0.12 },
        reasonLabel: 'User looks tired',
      };
    case 'user_looked_away_long':
      return {
        gaze: 'away',
        headTilt: 0.18 * dir,
        nod: false,
        browRaise: false,
        blushBoost: 0,
        microHappyMs: 0,
        blink: false,
        brainDelta: { mood: 0, energy: -0.02, affection: 0, attention: -0.1 },
        reasonLabel: 'User looked away',
      };
    case 'user_looked_back':
      return {
        gaze: 'user',
        headTilt: 0.12,
        nod: false,
        browRaise: false,
        blushBoost: 0.15,
        microHappyMs: 1300,
        blink: false,
        brainDelta: { mood: 0.03, energy: 0.02, affection: 0.01, attention: 0.18 },
        reasonLabel: 'Eye contact resumed',
      };
    case 'user_came_close':
      return {
        emotion: 'Surprised',
        gaze: 'user',
        headTilt: -0.32,
        nod: false,
        browRaise: true,
        blushBoost: 0.42,
        microHappyMs: 0,
        blink: true,
        brainDelta: { mood: 0.02, energy: 0.05, affection: 0.03, attention: 0.2 },
        reasonLabel: 'User leaned close',
      };
    case 'user_moved_away':
      return {
        gaze: 'user',
        headTilt: 0,
        nod: false,
        browRaise: false,
        blushBoost: 0,
        microHappyMs: 0,
        blink: false,
        brainDelta: { mood: 0, energy: -0.01, affection: 0, attention: -0.06 },
        reasonLabel: 'User leaned back',
      };
    case 'user_left':
      return {
        emotion: 'Sleepy',
        gaze: 'search',
        headTilt: 0,
        nod: false,
        browRaise: false,
        blushBoost: 0,
        microHappyMs: 0,
        blink: false,
        brainDelta: { mood: -0.04, energy: -0.06, affection: 0, attention: -0.22 },
        reasonLabel: 'User stepped away',
      };
    case 'second_person_entered':
      return {
        emotion: 'Surprised',
        gaze: 'away',
        headTilt: 0.25,
        nod: false,
        browRaise: true,
        blushBoost: 0.3,
        microHappyMs: 0,
        blink: true,
        brainDelta: { mood: 0.02, energy: 0.04, affection: 0, attention: 0.22 },
        reasonLabel: 'Second person spotted',
      };
    case 'user_sudden_movement':
      return {
        emotion: 'Surprised',
        gaze: 'user',
        headTilt: -0.2,
        nod: false,
        browRaise: true,
        blushBoost: 0,
        microHappyMs: 0,
        blink: true,
        brainDelta: { mood: 0, energy: 0.04, affection: 0, attention: 0.18 },
        reasonLabel: 'Sudden movement',
      };
    case 'long_silence':
      return {
        gaze: 'user',
        headTilt: 0.16,
        nod: false,
        browRaise: false,
        blushBoost: 0.1,
        microHappyMs: 900,
        blink: false,
        brainDelta: { mood: 0, energy: -0.01, affection: 0.01, attention: 0.08 },
        reasonLabel: 'Quiet moment together',
      };
  }
}

function checkSpeechCooldown(
  ev: PresenceEvent,
  state: InitiativeState,
  now: number,
  quietMode: boolean,
): { blockedBy: CooldownReason; cooldownUntil: number } {
  if (quietMode) {
    return { blockedBy: 'quiet_mode', cooldownUntil: Infinity };
  }
  if (NONVERBAL_ONLY_EVENTS.has(ev.type)) {
    return { blockedBy: 'nonverbal_only_event', cooldownUntil: 0 };
  }
  if (ev.type === 'user_looked_back' && Number(ev.context.absenceDurationMs ?? 0) < 120_000) {
    return { blockedBy: 'nonverbal_only_event', cooldownUntil: 0 };
  }
  if (!GESTURE_EVENTS.has(ev.type) && now - state.lastSpokenAt < 8000) {
    return { blockedBy: 'post_speech_cooldown', cooldownUntil: state.lastSpokenAt + 8000 };
  }
  if (ev.type === 'user_entered' && state.greetedOnEnter) {
    return { blockedBy: 'greeted_once', cooldownUntil: Infinity };
  }
  if (ev.type === 'user_returned' && now - state.lastGreetingAt < 15_000) {
    return { blockedBy: 'return_cooldown', cooldownUntil: state.lastGreetingAt + 15_000 };
  }
  if (ev.type === 'user_waved' && now - state.lastWaveReplyAt < 6000) {
    return { blockedBy: 'wave_cooldown', cooldownUntil: state.lastWaveReplyAt + 6000 };
  }
  if (
    (ev.type === 'user_smiled' || ev.type === 'user_laughing') &&
    now - state.lastSmileCommentAt < 180_000
  ) {
    return { blockedBy: 'smile_cooldown', cooldownUntil: state.lastSmileCommentAt + 180_000 };
  }
  if (ev.type === 'user_tired' && now - state.lastTiredCommentAt < 600_000) {
    return { blockedBy: 'tired_cooldown', cooldownUntil: state.lastTiredCommentAt + 600_000 };
  }
  if (ev.type === 'long_silence' && now - state.lastSmallTalkAt < 60_000) {
    return { blockedBy: 'small_talk_cooldown', cooldownUntil: state.lastSmallTalkAt + 60_000 };
  }
  if (ev.type === 'user_looked_away_long' && now - state.lastLookAwayCheckAt < 120_000) {
    return { blockedBy: 'look_away_cooldown', cooldownUntil: state.lastLookAwayCheckAt + 120_000 };
  }
  return { blockedBy: 'none', cooldownUntil: 0 };
}

export function markInitiativeSpoken(
  state: InitiativeState,
  eventType: PresenceEventType,
  now: number,
): InitiativeState {
  const next: InitiativeState = {
    ...state,
    lastSpokenAt: now,
  };
  if (eventType === 'user_entered') {
    next.greetedOnEnter = true;
    next.lastGreetingAt = now;
  } else if (eventType === 'user_returned') {
    next.lastGreetingAt = now;
  } else if (eventType === 'user_waved') {
    next.lastWaveReplyAt = now;
  } else if (eventType === 'user_smiled' || eventType === 'user_laughing') {
    next.lastSmileCommentAt = now;
  } else if (eventType === 'user_tired') {
    next.lastTiredCommentAt = now;
  } else if (eventType === 'long_silence') {
    next.lastSmallTalkAt = now;
  } else if (eventType === 'user_looked_away_long') {
    next.lastLookAwayCheckAt = now;
  }
  return next;
}

export function evaluateInitiative(
  input: InitiativeInput,
  prev: InitiativeState,
): { decision: InitiativeDecision; nextState: InitiativeState } {
  const { event, signals, brain, userSpeaking, quietMode, now } = input;

  if (userSpeaking) {
    const breakdown: InitiativeBreakdown = {
      baseImportance: 0,
      affectionBonus: 0,
      moodMatch: 0,
      novelty: 0,
      repetitionPenalty: 0,
      userBusyPenalty: 0,
      recentSpeechPenalty: 0,
      total: 0,
    };
    return {
      decision: {
        event,
        band: 'silent',
        blockedBy: 'user_speaking',
        breakdown,
        reaction: reactionForEvent(event, 'silent'),
        evaluatedAt: now,
        cooldownUntil: 0,
      },
      nextState: prev,
    };
  }

  const baseImportance = eventImportance(event) * clamp(event.confidence, 0, 1);
  const affectionBonus = clamp(brain.affection, 0, 1) * 0.16;
  const moodDiff = Math.abs(clamp(brain.mood, -1, 1) - TARGET_MOOD[event.type]);
  const moodMatch = (1 - clamp(moodDiff / 2, 0, 1)) * 0.08;
  const priorCount = prev.recentCounts[event.type] ?? 0;
  const novelty = priorCount === 0 ? 0.14 : 0;
  const sameAsLast = prev.lastEventType === event.type && now - prev.lastEventAt < 3_500;
  const repetitionPenalty = (sameAsLast ? 0.35 : 0) + Math.min(0.2, Math.max(0, priorCount - 1) * 0.05);
  const userBusyPenalty =
    !signals.gazeAtCamera &&
    event.type !== 'user_looked_away_long' &&
    event.type !== 'user_left' &&
    !GESTURE_EVENTS.has(event.type)
      ? 0.32
      : 0;
  const recentSpeechPenalty =
    !GESTURE_EVENTS.has(event.type) && now - prev.lastSpokenAt < 20_000 ? 0.22 : 0;

  const total = clamp(
    baseImportance +
      affectionBonus +
      moodMatch +
      novelty -
      repetitionPenalty -
      userBusyPenalty -
      recentSpeechPenalty,
    0,
    1.5,
  );

  const breakdown: InitiativeBreakdown = {
    baseImportance,
    affectionBonus,
    moodMatch,
    novelty,
    repetitionPenalty,
    userBusyPenalty,
    recentSpeechPenalty,
    total,
  };

  let band: DecisionBand = total >= 0.72 ? 'speak' : total >= 0.35 ? 'react' : 'silent';
  let blockedBy: CooldownReason = band === 'silent' ? 'low_score' : 'none';
  let cooldownUntil = 0;

  if (band !== 'silent') {
    const check = checkSpeechCooldown(event, prev, now, quietMode);
    if (check.blockedBy !== 'none') {
      band = 'react';
      blockedBy = check.blockedBy;
      cooldownUntil = check.cooldownUntil;
    }
  }

  let nextState: InitiativeState = {
    ...prev,
    lastEventType: event.type,
    lastEventAt: now,
    recentCounts: {
      ...prev.recentCounts,
      [event.type]: priorCount + 1,
    },
  };
  if (band === 'speak') {
    nextState = markInitiativeSpoken(nextState, event.type, now);
  }

  return {
    decision: {
      event,
      band,
      blockedBy,
      breakdown,
      reaction: reactionForEvent(event, band),
      evaluatedAt: now,
      cooldownUntil,
    },
    nextState,
  };
}
