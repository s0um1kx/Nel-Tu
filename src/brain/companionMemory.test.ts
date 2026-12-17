import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_MEMORY_STORE,
  appendEpisode,
  appendSpokenLine,
  deleteMemoryById,
  episodeFromEvent,
  extractFactsFromUserText,
  getUserName,
  mergeFacts,
  parseMemoryStoreJson,
  summarizeMemory,
  type CompanionMemoryStore,
} from './companionMemory.ts';

describe('companionMemory', () => {
  it('extracts clear user facts, merges updates, and deletes by id', () => {
    const f1 = extractFactsFromUserText('My name is Alex and I like iced coffee.', 1000);
    assert.equal(f1.length, 2);

    let store: CompanionMemoryStore = {
      ...EMPTY_MEMORY_STORE,
      facts: mergeFacts([], f1),
    };
    assert.equal(getUserName(store), 'Alex');

    const f2 = extractFactsFromUserText('Actually call me Sam.', 2000);
    store = { ...store, facts: mergeFacts(store.facts, f2) };
    assert.equal(getUserName(store), 'Sam');
    assert.equal(store.facts.filter((f) => f.category === 'name').length, 1);

    const coffeeFact = store.facts.find((f) => f.category === 'like');
    assert.ok(coffeeFact);
    store = deleteMemoryById(store, coffeeFact.id);
    assert.equal(store.facts.some((f) => f.category === 'like'), false);
  });

  it('summarizes facts, episodes, and spoken line avoidance', () => {
    let store: CompanionMemoryStore = {
      ...EMPTY_MEMORY_STORE,
      facts: extractFactsFromUserText('My name is Priya and I study robotics.', 500),
    };
    const ep = episodeFromEvent({
      type: 'user_finger_heart',
      confidence: 0.9,
      startedAt: 1000,
      durationMs: 400,
      intensity: 0.95,
      context: {},
    });
    assert.ok(ep);
    store = appendEpisode(store, ep);
    store = appendSpokenLine(store, 'Hey Priya, ready to build something?');

    const summary = summarizeMemory(store, 'robotics');
    assert.match(summary, /Priya/);
    assert.match(summary, /robotics/i);
    assert.match(summary, /finger heart/i);
    assert.match(summary, /Avoid repeating|Recent lines/i);
  });

  it('handles malformed json safely and skips short returns for episodes', () => {
    const parsed = parseMemoryStoreJson('{not valid json');
    assert.deepEqual(parsed, EMPTY_MEMORY_STORE);

    const shortReturn = episodeFromEvent({
      type: 'user_returned',
      confidence: 0.9,
      startedAt: 5000,
      durationMs: 500,
      intensity: 0.6,
      context: { absenceDurationMs: 30_000 },
    });
    assert.equal(shortReturn, null);
  });
});
