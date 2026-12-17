import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_SIGNALS, type PresenceEvent, type PresenceEventType } from '../perception/types.ts';
import { evaluateInitiative, INITIAL_INITIATIVE_STATE } from './initiativeBrain.ts';

function makeEvent(
  type: PresenceEventType,
  now: number,
  context: Record<string, string | number | boolean> = {},
): PresenceEvent {
  return {
    type,
    confidence: 0.92,
    startedAt: now,
    durationMs: 500,
    intensity: 0.85,
    context,
  };
}

const DEFAULT_BRAIN = { mood: 0.25, energy: 0.8, affection: 0.5, attention: 0.7 };

describe('initiativeBrain', () => {
  it('stays completely silent while user is speaking', () => {
    const { decision, nextState } = evaluateInitiative(
      {
        event: makeEvent('user_waved', 10_000),
        signals: { ...INITIAL_SIGNALS, facePresent: true },
        brain: DEFAULT_BRAIN,
        userSpeaking: true,
        quietMode: false,
        now: 10_000,
      },
      INITIAL_INITIATIVE_STATE,
    );

    assert.equal(decision.band, 'silent');
    assert.equal(decision.blockedBy, 'user_speaking');
    assert.equal(decision.breakdown.total, 0);
    assert.equal(nextState, INITIAL_INITIATIVE_STATE);
  });

  it('downgrades high-score events to nonverbal react in quiet mode', () => {
    const { decision } = evaluateInitiative(
      {
        event: makeEvent('user_finger_heart', 10_000),
        signals: { ...INITIAL_SIGNALS, facePresent: true, handPresent: true, handGesture: 'finger_heart' },
        brain: DEFAULT_BRAIN,
        userSpeaking: false,
        quietMode: true,
        now: 10_000,
      },
      INITIAL_INITIATIVE_STATE,
    );

    assert.equal(decision.band, 'react');
    assert.equal(decision.blockedBy, 'quiet_mode');
    assert.equal(decision.reaction.emotion, 'Shy');
    assert.ok(decision.reaction.blushBoost >= 0.8);
  });

  it('enforces mandatory cooldowns and allows gestures during post-speech window', () => {
    let state = INITIAL_INITIATIVE_STATE;

    // Enter greeting fires once per session.
    const enter1 = evaluateInitiative(
      {
        event: makeEvent('user_entered', 1000),
        signals: { ...INITIAL_SIGNALS, facePresent: true },
        brain: DEFAULT_BRAIN,
        userSpeaking: false,
        quietMode: false,
        now: 1000,
      },
      state,
    );
    state = enter1.nextState;
    assert.equal(enter1.decision.band, 'speak');

    const enter2 = evaluateInitiative(
      {
        event: makeEvent('user_entered', 90_000),
        signals: { ...INITIAL_SIGNALS, facePresent: true },
        brain: DEFAULT_BRAIN,
        userSpeaking: false,
        quietMode: false,
        now: 90_000,
      },
      state,
    );
    assert.equal(enter2.decision.band, 'react');
    assert.equal(enter2.decision.blockedBy, 'greeted_once');

    // Wave within 8s post-speech is allowed after initial wave cooldown clears (6s).
    const wave1 = evaluateInitiative(
      {
        event: makeEvent('user_waved', 3000),
        signals: { ...INITIAL_SIGNALS, facePresent: true, handPresent: true },
        brain: DEFAULT_BRAIN,
        userSpeaking: false,
        quietMode: false,
        now: 3000,
      },
      state,
    );
    state = wave1.nextState;
    assert.equal(wave1.decision.band, 'speak');

    const waveSoon = evaluateInitiative(
      {
        event: makeEvent('user_waved', 7000),
        signals: { ...INITIAL_SIGNALS, facePresent: true, handPresent: true },
        brain: DEFAULT_BRAIN,
        userSpeaking: false,
        quietMode: false,
        now: 7000,
      },
      state,
    );
    assert.equal(waveSoon.decision.band, 'react');
    assert.equal(waveSoon.decision.blockedBy, 'wave_cooldown');

    const waveAfter6s = evaluateInitiative(
      {
        event: makeEvent('user_waved', 9500),
        signals: { ...INITIAL_SIGNALS, facePresent: true, handPresent: true },
        brain: DEFAULT_BRAIN,
        userSpeaking: false,
        quietMode: false,
        now: 9500,
      },
      state,
    );
    state = waveAfter6s.nextState;
    assert.equal(waveAfter6s.decision.band, 'speak');

    // Non-gesture small talk within 8s of speaking is held back.
    const smallTalkSoon = evaluateInitiative(
      {
        event: makeEvent('long_silence', 12_000),
        signals: { ...INITIAL_SIGNALS, facePresent: true },
        brain: DEFAULT_BRAIN,
        userSpeaking: false,
        quietMode: false,
        now: 12_000,
      },
      state,
    );
    assert.equal(smallTalkSoon.decision.band, 'react');
    assert.equal(smallTalkSoon.decision.blockedBy, 'post_speech_cooldown');
  });

  it('caps repeated smile comments to once per 3 minutes while allowing silent smiles', () => {
    let state = INITIAL_INITIATIVE_STATE;
    const first = evaluateInitiative(
      {
        event: makeEvent('user_smiled', 30_000),
        signals: { ...INITIAL_SIGNALS, facePresent: true, smileScore: 0.7 },
        brain: { ...DEFAULT_BRAIN, affection: 0.9, mood: 0.5 },
        userSpeaking: false,
        quietMode: false,
        now: 30_000,
      },
      state,
    );
    state = first.nextState;
    assert.equal(first.decision.band, 'speak');

    const second = evaluateInitiative(
      {
        event: makeEvent('user_smiled', 120_000),
        signals: { ...INITIAL_SIGNALS, facePresent: true, smileScore: 0.7 },
        brain: { ...DEFAULT_BRAIN, affection: 0.9, mood: 0.5 },
        userSpeaking: false,
        quietMode: false,
        now: 120_000,
      },
      state,
    );
    assert.equal(second.decision.band, 'react');
    assert.ok(second.decision.reaction.microHappyMs > 0);
  });

  it('applies user busy penalty when user is not looking at the screen', () => {
    const busy = evaluateInitiative(
      {
        event: makeEvent('long_silence', 100_000),
        signals: { ...INITIAL_SIGNALS, facePresent: true, gazeAtCamera: false },
        brain: DEFAULT_BRAIN,
        userSpeaking: false,
        quietMode: false,
        now: 100_000,
      },
      INITIAL_INITIATIVE_STATE,
    );
    assert.ok(busy.decision.breakdown.userBusyPenalty > 0);
    assert.notEqual(busy.decision.band, 'speak');
  });
});
