import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildProviderCandidates } from './llmRelay.ts';

describe('llmRelay', () => {
  it('routes zai text primary with glm-4.5-flash fallback ahead of groq and openrouter', () => {
    const queue = buildProviderCandidates(
      {
        ZAI_API_KEY: 'zai-test',
        GROQ_API_KEY: 'groq-test',
        OPENROUTER_API_KEY: 'or-test',
      },
      false,
    );

    assert.deepEqual(
      queue.map((c) => `${c.provider}:${c.model}`),
      [
        'zai:glm-4.7-flash',
        'zai:glm-4.5-flash',
        'groq:openai/gpt-oss-20b',
        'openrouter:deepseek/deepseek-chat-v3-0324:free',
      ],
    );
  });

  it('prioritizes vision models for webcam snapshots without sending images to text-only providers', () => {
    const queue = buildProviderCandidates(
      {
        ZAI_API_KEY: 'zai-test',
        GROQ_API_KEY: 'groq-test',
        GEMINI_API_KEY: 'gem-test',
      },
      true,
    );

    assert.equal(queue[0].provider, 'zai');
    assert.equal(queue[0].model, 'glm-4.6v-flash');
    assert.equal(queue[0].sendImage, true);
    assert.equal(queue[1].provider, 'gemini');
    assert.equal(queue[1].sendImage, true);
    const groqEntry = queue.find((c) => c.provider === 'groq');
    assert.ok(groqEntry);
    assert.equal(groqEntry.sendImage, false);
  });

  it('supports siliconflow, modelscope, and custom OpenAI-compatible base urls', () => {
    const queue = buildProviderCandidates(
      {
        LLM_PROVIDER: 'custom',
        LLM_BASE_URL: 'https://example.invalid/v1',
        LLM_API_KEY: 'custom-key',
        LLM_MODEL: 'my-fast-model',
        SILICONFLOW_API_KEY: 'sf-key',
        MODELSCOPE_API_KEY: 'ms-key',
      },
      false,
    );

    assert.equal(queue[0].provider, 'custom');
    assert.equal(queue[0].model, 'my-fast-model');
    assert.equal(queue[1].provider, 'siliconflow');
    assert.equal(queue[2].provider, 'modelscope');
  });
});
