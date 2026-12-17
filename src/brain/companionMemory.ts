import type { PresenceEvent } from '../perception/types.ts';

export type FactCategory =
  | 'name'
  | 'like'
  | 'dislike'
  | 'routine'
  | 'work'
  | 'person'
  | 'preference';

export interface MemoryFact {
  id: string;
  category: FactCategory;
  fact: string;
  addedAt: number;
}

export type EpisodeKind =
  | 'return'
  | 'compliment'
  | 'tease'
  | 'tired'
  | 'finger_heart'
  | 'sad'
  | 'wave';

export interface MemoryEpisode {
  id: string;
  kind: EpisodeKind;
  summary: string;
  at: number;
}

export interface CompanionMemoryStore {
  recentEvents: string[];
  lastLines: string[];
  facts: MemoryFact[];
  episodes: MemoryEpisode[];
}

export const MEMORY_STORAGE_KEY = 'nel-tu.companion-memory.v1';

export const EMPTY_MEMORY_STORE: CompanionMemoryStore = {
  recentEvents: [],
  lastLines: [],
  facts: [],
  episodes: [],
};

const VALID_FACT_CATS = new Set<FactCategory>([
  'name',
  'like',
  'dislike',
  'routine',
  'work',
  'person',
  'preference',
]);

const VALID_EPISODE_KINDS = new Set<EpisodeKind>([
  'return',
  'compliment',
  'tease',
  'tired',
  'finger_heart',
  'sad',
  'wave',
]);

function makeId(prefix: string, now: number, text: string): string {
  const slug = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 24);
  return `${prefix}-${now}-${slug || 'item'}`;
}

export function extractFactsFromUserText(text: string, now: number): MemoryFact[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  const out: MemoryFact[] = [];

  const cleanClause = (raw: string) =>
    raw
      .replace(/[.!?]+.*$/, '')
      .trim()
      .slice(0, 64);

  const nameMatch = trimmed.match(/\b(?:my name is|call me|i am called)\s+([A-Za-z][A-Za-z'-]{1,24})/i);
  if (nameMatch) {
    const name = nameMatch[1].trim();
    out.push({
      id: makeId('name', now, name),
      category: 'name',
      fact: `Name is ${name}`,
      addedAt: now,
    });
  }

  const likeMatch = trimmed.match(/\bi (?:really )?(?:like|love|enjoy)\s+([^.!?\n]{2,50})/i);
  if (likeMatch) {
    const item = cleanClause(likeMatch[1]);
    if (item && !/^(you|it|that|this)$/i.test(item)) {
      out.push({
        id: makeId('like', now, item),
        category: 'like',
        fact: `Likes ${item}`,
        addedAt: now,
      });
    }
  }

  const dislikeMatch = trimmed.match(/\bi (?:really )?(?:hate|dislike|cannot stand|don't like|do not like)\s+([^.!?\n]{2,50})/i);
  if (dislikeMatch) {
    const item = cleanClause(dislikeMatch[1]);
    if (item) {
      out.push({
        id: makeId('dislike', now, item),
        category: 'dislike',
        fact: `Dislikes ${item}`,
        addedAt: now,
      });
    }
  }

  const workMatch = trimmed.match(/\b(?:i work as|my job is|i study|my major is)\s+([^.!?\n]{2,50})/i);
  if (workMatch) {
    const item = cleanClause(workMatch[1]);
    if (item) {
      out.push({
        id: makeId('work', now, item),
        category: 'work',
        fact: `Work or study: ${item}`,
        addedAt: now,
      });
    }
  }

  const routineMatch = trimmed.match(/\b(?:i usually|every morning i|every night i)\s+([^.!?\n]{3,55})/i);
  if (routineMatch) {
    const item = cleanClause(routineMatch[1]);
    if (item) {
      out.push({
        id: makeId('routine', now, item),
        category: 'routine',
        fact: `Routine: ${item}`,
        addedAt: now,
      });
    }
  }

  const personMatch = trimmed.match(/\bmy (?:friend|brother|sister|partner|mom|dad)\s+([A-Za-z][A-Za-z'-]{1,24})/i);
  if (personMatch) {
    const who = cleanClause(personMatch[0]);
    if (who) {
      out.push({
        id: makeId('person', now, who),
        category: 'person',
        fact: who[0].toUpperCase() + who.slice(1),
        addedAt: now,
      });
    }
  }

  return out;
}

export function mergeFacts(
  existing: readonly MemoryFact[],
  incoming: readonly MemoryFact[],
): MemoryFact[] {
  if (incoming.length === 0) return [...existing];
  let next = [...existing];
  for (const fact of incoming) {
    if (fact.category === 'name') {
      next = next.filter((f) => f.category !== 'name');
    } else {
      const key = fact.fact.toLowerCase();
      next = next.filter((f) => f.fact.toLowerCase() !== key);
    }
    next.push(fact);
  }
  return next.slice(-24);
}

export function episodeFromEvent(ev: PresenceEvent): MemoryEpisode | null {
  switch (ev.type) {
    case 'user_finger_heart':
      return {
        id: makeId('ep-heart', ev.startedAt, 'heart'),
        kind: 'finger_heart',
        summary: 'Sent a finger heart',
        at: ev.startedAt,
      };
    case 'user_tired':
      return {
        id: makeId('ep-tired', ev.startedAt, 'tired'),
        kind: 'tired',
        summary: 'Looked tired on call',
        at: ev.startedAt,
      };
    case 'user_waved':
      return {
        id: makeId('ep-wave', ev.startedAt, 'wave'),
        kind: 'wave',
        summary: 'Waved on camera',
        at: ev.startedAt,
      };
    case 'user_returned': {
      const awayMin = Math.round(Number(ev.context.absenceDurationMs ?? 0) / 60_000);
      if (awayMin < 2) return null;
      return {
        id: makeId('ep-ret', ev.startedAt, 'return'),
        kind: 'return',
        summary: `Came back after ${awayMin}m away`,
        at: ev.startedAt,
      };
    }
    default:
      return null;
  }
}

export function appendShortTermEvent(
  store: CompanionMemoryStore,
  label: string,
): CompanionMemoryStore {
  return {
    ...store,
    recentEvents: [...store.recentEvents.slice(-11), label],
  };
}

export function appendSpokenLine(
  store: CompanionMemoryStore,
  line: string,
): CompanionMemoryStore {
  const clean = line.trim();
  if (!clean) return store;
  return {
    ...store,
    lastLines: [...store.lastLines.slice(-11), clean],
  };
}

export function appendEpisode(
  store: CompanionMemoryStore,
  episode: MemoryEpisode,
): CompanionMemoryStore {
  const prev = store.episodes[store.episodes.length - 1];
  if (prev && prev.kind === episode.kind && Math.abs(episode.at - prev.at) < 15_000) {
    return store;
  }
  return {
    ...store,
    episodes: [...store.episodes.slice(-29), episode],
  };
}

export function deleteMemoryById(
  store: CompanionMemoryStore,
  id: string,
): CompanionMemoryStore {
  return {
    ...store,
    facts: store.facts.filter((f) => f.id !== id),
    episodes: store.episodes.filter((e) => e.id !== id),
  };
}

export function getUserName(store: CompanionMemoryStore): string | undefined {
  const nameFact = store.facts.find((f) => f.category === 'name');
  if (!nameFact) return undefined;
  return nameFact.fact.replace(/^Name is\s+/i, '').trim() || undefined;
}

export function searchMemory(
  store: CompanionMemoryStore,
  query: string,
  limit = 4,
): { facts: MemoryFact[]; episodes: MemoryEpisode[] } {
  const tokens = query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3);

  const scoreText = (txt: string, recencyRank: number) => {
    const low = txt.toLowerCase();
    let hits = 0;
    for (const tok of tokens) {
      if (low.includes(tok)) hits += 2;
    }
    return hits + recencyRank * 0.01;
  };

  const rankedFacts = [...store.facts]
    .map((f, i) => ({
      item: f,
      score: scoreText(f.fact, i) + (f.category === 'name' ? 5 : 0),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.item);

  const rankedEpisodes = [...store.episodes]
    .map((e, i) => ({ item: e, score: scoreText(e.summary, i) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.item);

  return { facts: rankedFacts, episodes: rankedEpisodes };
}

export function summarizeMemory(store: CompanionMemoryStore, query = ''): string {
  const found = searchMemory(store, query, 4);
  const parts: string[] = [];
  if (found.facts.length > 0) {
    parts.push(`Facts: ${found.facts.map((f) => f.fact).join('; ')}`);
  }
  if (found.episodes.length > 0) {
    parts.push(`Episodes: ${found.episodes.map((e) => e.summary).join('; ')}`);
  }
  if (store.lastLines.length > 0) {
    parts.push(`Recent lines to avoid repeating: ${store.lastLines.slice(-3).join(' | ')}`);
  }
  return parts.join('\n');
}

export function parseMemoryStoreJson(raw: string | null): CompanionMemoryStore {
  if (!raw) return EMPTY_MEMORY_STORE;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return EMPTY_MEMORY_STORE;
    const obj = parsed as Record<string, unknown>;

    const recentEvents = Array.isArray(obj.recentEvents)
      ? obj.recentEvents.filter((x): x is string => typeof x === 'string').slice(-12)
      : [];
    const lastLines = Array.isArray(obj.lastLines)
      ? obj.lastLines.filter((x): x is string => typeof x === 'string').slice(-12)
      : [];

    const facts: MemoryFact[] = Array.isArray(obj.facts)
      ? obj.facts
          .filter((x): x is MemoryFact => {
            if (!x || typeof x !== 'object') return false;
            const r = x as Record<string, unknown>;
            return (
              typeof r.id === 'string' &&
              typeof r.fact === 'string' &&
              typeof r.addedAt === 'number' &&
              typeof r.category === 'string' &&
              VALID_FACT_CATS.has(r.category as FactCategory)
            );
          })
          .slice(-24)
      : [];

    const episodes: MemoryEpisode[] = Array.isArray(obj.episodes)
      ? obj.episodes
          .filter((x): x is MemoryEpisode => {
            if (!x || typeof x !== 'object') return false;
            const r = x as Record<string, unknown>;
            return (
              typeof r.id === 'string' &&
              typeof r.summary === 'string' &&
              typeof r.at === 'number' &&
              typeof r.kind === 'string' &&
              VALID_EPISODE_KINDS.has(r.kind as EpisodeKind)
            );
          })
          .slice(-30)
      : [];

    return { recentEvents, lastLines, facts, episodes };
  } catch {
    return EMPTY_MEMORY_STORE;
  }
}

export function loadMemoryStore(storage?: Pick<Storage, 'getItem'>): CompanionMemoryStore {
  try {
    const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    return store ? parseMemoryStoreJson(store.getItem(MEMORY_STORAGE_KEY)) : EMPTY_MEMORY_STORE;
  } catch {
    return EMPTY_MEMORY_STORE;
  }
}

export function saveMemoryStore(
  store: CompanionMemoryStore,
  storage?: Pick<Storage, 'setItem'>,
): void {
  try {
    const target = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    if (target) {
      target.setItem(MEMORY_STORAGE_KEY, JSON.stringify(store));
    }
  } catch {
    // Ignore storage quota or private browsing errors.
  }
}

export function clearMemoryStorage(storage?: Pick<Storage, 'removeItem'>): CompanionMemoryStore {
  try {
    const target = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    if (target) target.removeItem(MEMORY_STORAGE_KEY);
  } catch {
    // Ignore storage access errors.
  }
  return EMPTY_MEMORY_STORE;
}
