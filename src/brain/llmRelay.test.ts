import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildLocalRoutePlan } from './llmRelay.ts';

describe('llmRelay', () => {
  it('defaults to 4 GB VRAM tuned local Ollama models without requiring API keys', () => {
    const plan = buildLocalRoutePlan({}, false);
    assert.equal(plan.sidecarUrl, null);
    assert.equal(plan.ollamaUrl, 'http://127.0.0.1:11434');
    assert.equal(plan.textModel, 'qwen2.5:3b');
    assert.equal(plan.visionModel, null);
    assert.equal(plan.useTwoStageVision, false);
  });

  it('uses two-stage local vision description when webcam model differs from text model', () => {
    const plan = buildLocalRoutePlan({}, true);
    assert.equal(plan.textModel, 'qwen2.5:3b');
    assert.equal(plan.visionModel, 'moondream');
    assert.equal(plan.useTwoStageVision, true);
  });

  it('skips two-stage captioning when vision and text point to one multimodal model', () => {
    const plan = buildLocalRoutePlan(
      {
        OLLAMA_MODEL: 'qwen3-vl:8b',
        OLLAMA_VISION_MODEL: 'qwen3-vl:8b',
        LOCAL_ASSISTANT_URL: 'http://127.0.0.1:8765/',
      },
      true,
    );
    assert.equal(plan.sidecarUrl, 'http://127.0.0.1:8765');
    assert.equal(plan.useTwoStageVision, false);
  });
});
