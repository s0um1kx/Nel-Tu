import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { BrainContext } from './actionPlan.ts';
import {
  buildProactiveFallbackPlan,
  buildProactiveSystemPrompt,
} from './proactiveSpeech.ts';

const BASE_CTX: BrainContext = {
  mood: 0.3,
  energy: 0.8,
  affection: 0.6,
  present: true,
  cameraActive: true,
  distance: 'medium',
  secondPerson: false,
  expression: 'Neutral',
  recentEvents: ['User waved'],
  memorySummary: 'Facts: Name is Sam; Likes ramen',
  userName: 'Sam',
};

describe('proactiveSpeech', () => {
  it('builds companion prompt with anti-robotic rule and memory summary', () => {
    const prompt = buildProactiveSystemPrompt(
      {
        eventType: 'user_waved',
        lastLines: ['Hey, that was a wave, right? Hi!'],
        timeOfDay: 'evening',
      },
      BASE_CTX,
    );

    assert.match(prompt, /Never say "I detect"/i);
    assert.match(prompt, /Likes ramen/i);
    assert.match(prompt, /user_waved/);
    assert.match(prompt, /Hey, that was a wave, right\? Hi!/);
  });

  it('picks non-repeating lines and matches event emotion', () => {
    const first = buildProactiveFallbackPlan({ eventType: 'user_entered' }, BASE_CTX);
    assert.equal(first.emotion, 'Happy');
    assert.match(first.say, /Sam/);

    const second = buildProactiveFallbackPlan(
      { eventType: 'user_entered', lastLines: [first.say] },
      BASE_CTX,
    );
    assert.notEqual(second.say, first.say);

    const heart = buildProactiveFallbackPlan({ eventType: 'user_finger_heart' }, BASE_CTX);
    assert.equal(heart.emotion, 'Shy');

    const close = buildProactiveFallbackPlan({ eventType: 'user_came_close' }, BASE_CTX);
    assert.equal(close.emotion, 'Surprised');
  });
});
