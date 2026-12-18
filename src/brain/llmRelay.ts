import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  buildCompanionSystemPrompt,
  buildFallbackPlan,
  parseActionPlan,
  type BrainContext,
  type BrainRequest,
  type BrainResponse,
  type ChatTurn,
} from './actionPlan.ts';
import {
  buildProactiveFallbackPlan,
  buildProactiveSystemPrompt,
  isPresenceEventType,
  type ProactiveEventPayload,
} from './proactiveSpeech.ts';

export interface LocalRoutePlan {
  sidecarUrl: string | null;
  ollamaUrl: string;
  textModel: string;
  visionModel: string | null;
  useTwoStageVision: boolean;
}

const DEFAULT_OLLAMA_URL = 'http://127.0.0.1:11434';
const DEFAULT_TEXT_MODEL = 'qwen2.5:3b';
const DEFAULT_VISION_MODEL = 'moondream';

function loadLocalEnv(rootDir: string): Record<string, string> {
  const merged: Record<string, string> = {};
  for (const name of ['.env', '.env.local']) {
    const filePath = path.join(rootDir, name);
    if (!fs.existsSync(filePath)) continue;
    const raw = fs.readFileSync(filePath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (val) merged[key] = val;
    }
  }
  for (const [k, v] of Object.entries(process.env)) {
    if (typeof v === 'string' && v) merged[k] = v;
  }
  return merged;
}

function validateBrainRequest(raw: unknown): BrainRequest | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.text !== 'string' || !obj.text.trim()) return null;

  const historyRaw = Array.isArray(obj.history) ? obj.history : [];
  const history: ChatTurn[] = [];
  for (const item of historyRaw.slice(-8)) {
    if (typeof item !== 'object' || item === null) continue;
    const t = item as Record<string, unknown>;
    if ((t.role === 'user' || t.role === 'assistant') && typeof t.text === 'string') {
      history.push({ role: t.role, text: t.text.slice(0, 400) });
    }
  }

  const c =
    typeof obj.context === 'object' && obj.context !== null
      ? (obj.context as Record<string, unknown>)
      : {};
  const context: BrainContext = {
    mood: typeof c.mood === 'number' ? c.mood : 0,
    energy: typeof c.energy === 'number' ? c.energy : 0.75,
    affection: typeof c.affection === 'number' ? c.affection : 0.3,
    present: typeof c.present === 'boolean' ? c.present : true,
    cameraActive: typeof c.cameraActive === 'boolean' ? c.cameraActive : false,
    distance: typeof c.distance === 'string' ? c.distance.slice(0, 24) : 'Medium',
    secondPerson: typeof c.secondPerson === 'boolean' ? c.secondPerson : false,
    expression:
      typeof c.expression === 'string' ? (c.expression as BrainContext['expression']) : 'Neutral',
    recentEvents: Array.isArray(c.recentEvents)
      ? c.recentEvents.filter((e): e is string => typeof e === 'string').slice(0, 5)
      : [],
    memorySummary: typeof c.memorySummary === 'string' ? c.memorySummary.slice(0, 600) : undefined,
    userName: typeof c.userName === 'string' ? c.userName.slice(0, 40) : undefined,
  };

  let proactive: ProactiveEventPayload | undefined;
  if (typeof obj.proactive === 'object' && obj.proactive !== null && !Array.isArray(obj.proactive)) {
    const p = obj.proactive as Record<string, unknown>;
    if (isPresenceEventType(p.eventType)) {
      proactive = {
        eventType: p.eventType,
        absenceDurationMs:
          typeof p.absenceDurationMs === 'number' && Number.isFinite(p.absenceDurationMs)
            ? p.absenceDurationMs
            : undefined,
        lastLines: Array.isArray(p.lastLines)
          ? p.lastLines.filter((l): l is string => typeof l === 'string').slice(-6)
          : undefined,
        timeOfDay: typeof p.timeOfDay === 'string' ? p.timeOfDay.slice(0, 24) : undefined,
      };
    }
  }

  let imageBase64: string | undefined;
  if (!proactive && typeof obj.imageBase64 === 'string' && obj.imageBase64.length > 0) {
    const cleaned = obj.imageBase64.replace(/^data:image\/jpeg;base64,/i, '').trim();
    if (cleaned.length > 0 && cleaned.length <= 240_000) {
      imageBase64 = cleaned;
    }
  }

  return { text: obj.text.trim().slice(0, 600), history, context, imageBase64, proactive };
}

export function buildLocalRoutePlan(
  env: Record<string, string | undefined>,
  hasImage: boolean,
): LocalRoutePlan {
  const sidecarUrl = (env.LOCAL_ASSISTANT_URL ?? '').trim().replace(/\/$/, '') || null;
  const ollamaUrl = (env.OLLAMA_URL ?? '').trim().replace(/\/$/, '') || DEFAULT_OLLAMA_URL;
  const textModel = (env.OLLAMA_MODEL || env.LLM_MODEL || '').trim() || DEFAULT_TEXT_MODEL;
  const visionModel = hasImage
    ? (env.OLLAMA_VISION_MODEL || env.LLM_VISION_MODEL || '').trim() || DEFAULT_VISION_MODEL
    : null;
  const useTwoStageVision = Boolean(visionModel && visionModel !== textModel);

  return { sidecarUrl, ollamaUrl, textModel, visionModel, useTwoStageVision };
}

function selectSystemPrompt(req: BrainRequest, visionSummary?: string): string {
  const base = req.proactive
    ? buildProactiveSystemPrompt(req.proactive, req.context)
    : buildCompanionSystemPrompt(req.context, Boolean(req.imageBase64));
  if (!visionSummary) return base;
  return `${base}\nLive local webcam description right now: ${visionSummary}`;
}

async function callLocalSidecar(sidecarUrl: string, req: BrainRequest): Promise<BrainResponse> {
  const resp = await fetch(`${sidecarUrl}/chat`, {
    method: 'POST',
    signal: AbortSignal.timeout(20000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
  });
  if (!resp.ok) throw new Error(`Local sidecar HTTP ${resp.status}`);
  const data = (await resp.json()) as { model?: string; plan?: unknown; say?: string };
  const rawContent =
    typeof data.plan === 'string'
      ? data.plan
      : data.plan && typeof data.plan === 'object'
        ? JSON.stringify(data.plan)
        : typeof data.say === 'string'
          ? data.say
          : '';
  return {
    source: 'local-sidecar',
    model: typeof data.model === 'string' ? data.model : 'python-local',
    plan: parseActionPlan(rawContent),
  };
}

async function describeWebcamWithOllama(
  ollamaUrl: string,
  visionModel: string,
  imageBase64: string,
): Promise<string> {
  const resp = await fetch(`${ollamaUrl}/api/chat`, {
    method: 'POST',
    signal: AbortSignal.timeout(20000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: visionModel,
      stream: false,
      messages: [
        {
          role: 'user',
          content:
            'Describe what the person on webcam is doing, their expression, pose, and visible objects in 1 to 2 short factual sentences.',
          images: [imageBase64],
        },
      ],
    }),
  });
  if (!resp.ok) throw new Error(`Ollama vision HTTP ${resp.status}`);
  const data = (await resp.json()) as { message?: { content?: string } };
  return (data.message?.content ?? '').trim().slice(0, 260);
}

async function callOllama(route: LocalRoutePlan, req: BrainRequest): Promise<BrainResponse> {
  let visionSummary: string | undefined;
  let attachImageToMain = false;

  if (req.imageBase64 && route.visionModel) {
    if (route.useTwoStageVision) {
      visionSummary = await describeWebcamWithOllama(
        route.ollamaUrl,
        route.visionModel,
        req.imageBase64,
      ).catch(() => undefined);
    } else {
      attachImageToMain = true;
    }
  }

  const messages = [
    { role: 'system', content: selectSystemPrompt(req, visionSummary) },
    ...req.history.map((h) => ({ role: h.role, content: h.text })),
    {
      role: 'user',
      content: req.text,
      ...(attachImageToMain && req.imageBase64 ? { images: [req.imageBase64] } : {}),
    },
  ];

  const resp = await fetch(`${route.ollamaUrl}/api/chat`, {
    method: 'POST',
    signal: AbortSignal.timeout(25000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: route.textModel,
      messages,
      stream: false,
      format: 'json',
    }),
  });
  if (!resp.ok) throw new Error(`Ollama HTTP ${resp.status}`);
  const data = (await resp.json()) as { message?: { content?: string } };
  return {
    source: 'ollama',
    model: route.textModel,
    plan: parseActionPlan(data.message?.content ?? ''),
  };
}

async function routeBrainRequest(rootDir: string, req: BrainRequest): Promise<BrainResponse> {
  const env = loadLocalEnv(rootDir);
  const route = buildLocalRoutePlan(env, Boolean(req.imageBase64));
  const errors: string[] = [];

  if (route.sidecarUrl) {
    try {
      return await callLocalSidecar(route.sidecarUrl, req);
    } catch (err) {
      errors.push(`sidecar: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  try {
    return await callOllama(route, req);
  } catch (err) {
    errors.push(`ollama: ${err instanceof Error ? err.message : String(err)}`);
  }

  return {
    source: 'local-fallback',
    model: 'rule-fallback',
    plan: req.proactive
      ? buildProactiveFallbackPlan(req.proactive, req.context)
      : buildFallbackPlan(req.text, req.context),
    ...(errors.length > 0 ? { warning: `${errors.join('; ')}; using local fallback.` } : {}),
  };
}

function readJsonBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let bytes = 0;
    req.on('data', (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > 300_000) {
        reject(new Error('Body too large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        resolve(null);
      }
    });
    req.on('error', reject);
  });
}

export async function handleChatApi(
  rootDir: string,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  if (req.method !== 'POST') {
    res.statusCode = 405;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'Method not allowed' }));
    return;
  }

  try {
    const raw = await readJsonBody(req);
    const parsed = validateBrainRequest(raw);
    if (!parsed) {
      res.statusCode = 400;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Expected non-empty text message' }));
      return;
    }

    const result = await routeBrainRequest(rootDir, parsed);
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(result));
  } catch (err) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'Chat error' }));
  }
}
