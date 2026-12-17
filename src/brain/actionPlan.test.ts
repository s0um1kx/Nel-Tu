import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCompanionSystemPrompt,
  buildFallbackPlan,
  parseActionPlan,
  type BrainContext,
} from './actionPlan.ts';

const SAMPLE_CONTEXT: BrainContext = {
  mood: 0.2,
  energy: 0.8,
  affection: 0.5,
  present: true,
  expression: 'Neutral',
  recentEvents: ['User waved'],
};

describe('actionPlan', () => {
  it('parses fenced LLM JSON with snake_case keys and clamps bounds', () => {
    const raw = [
      'Sure, here is the response:',
      '```json',
      '{"say":"Hey! Caught you staring.","emotion":"shy","emotion_strength":1.9,"gaze":"down","head_tilt":-2.5,"gesture":"small_wave","mood_change":"shy"}',
      '```',
    ].join('\n');

    const plan = parseActionPlan(raw);
    assert.equal(plan.say, 'Hey! Caught you staring.');
    assert.equal(plan.emotion, 'Shy');
    assert.equal(plan.emotionStrength, 1);
    assert.equal(plan.gaze, 'down');
    assert.equal(plan.headTilt, -1);
    assert.equal(plan.gesture, 'small_wave');
    assert.equal(plan.moodChange, 'shy');
  });

  it('falls back safely when LLM output is plain text', () => {
    const plan = parseActionPlan('Just a plain reply.');
    assert.equal(plan.say, 'Just a plain reply.');
    assert.equal(plan.emotion, 'Neutral');
    assert.equal(plan.gesture, 'nod');
  });

  it('builds system prompt with vision rule and reactive local fallback plans', () => {
    const promptNoCam = buildCompanionSystemPrompt(SAMPLE_CONTEXT, false);
    assert.ok(promptNoCam.includes('User waved'));
    assert.ok(promptNoCam.includes('camera eye is currently OFF'));

    const promptWithEye = buildCompanionSystemPrompt({ ...SAMPLE_CONTEXT, cameraActive: true }, true);
    assert.ok(promptWithEye.includes('live webcam photo'));

    const greeting = buildFallbackPlan('Hey Nel-Tu!', SAMPLE_CONTEXT);
    assert.equal(greeting.emotion, 'Happy');
    assert.equal(greeting.gesture, 'small_wave');

    const compliment = buildFallbackPlan('You are cute', SAMPLE_CONTEXT);
    assert.equal(compliment.emotion, 'Shy');
  });
});
