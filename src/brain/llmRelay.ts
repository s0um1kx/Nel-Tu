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
} from './actionPlan';
import {
  buildProactiveFallbackPlan,
  buildProactiveSystemPrompt,
  isPresenceEventType,
  type ProactiveEventPayload,
} from './proactiveSpeech';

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
    expression: typeof c.expression === 'string' ? (c.expression as BrainContext['expression']) : 'Neutral',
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

function selectSystemPrompt(req: BrainRequest): string {
  return req.proactive
    ? buildProactiveSystemPrompt(req.proactive, req.context)
    : buildCompanionSystemPrompt(req.context, Boolean(req.imageBase64));
}

async function callGroq(
  apiKey: string,
  model: string,
  req: BrainRequest,
): Promise<BrainResponse> {
  const messages = [
    { role: 'system', content: selectSystemPrompt(req) },
    ...req.history.map((h) => ({ role: h.role, content: h.text })),
    { role: 'user', content: req.text },
  ];
  const resp = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    signal: AbortSignal.timeout(15000),
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.7,
      max_tokens: 600,
    }),
  });
  if (!resp.ok) {
    const detail = await resp.text().catch(() => '');
    throw new Error(`Groq HTTP ${resp.status}${detail ? `: ${detail.slice(0, 120)}` : ''}`);
  }
  const data = (await resp.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  const content = data.choices?.[0]?.message?.content ?? '';
  return { source: 'groq', model, plan: parseActionPlan(content) };
}

async function callGemini(
  apiKey: string,
  model: string,
  req: BrainRequest,
): Promise<BrainResponse> {
  const userParts: (
    | { text: string }
    | { inlineData: { mimeType: 'image/jpeg'; data: string } }
  )[] = [{ text: req.text }];
  if (req.imageBase64) {
    userParts.push({ inlineData: { mimeType: 'image/jpeg', data: req.imageBase64 } });
  }

  const contents = [
    ...req.history.map((h) => ({
      role: h.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: h.text }],
    })),
    { role: 'user', parts: userParts },
  ];
  const resp = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: 'POST',
      signal: AbortSignal.timeout(15000),
      headers: {
        'x-goog-api-key': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: selectSystemPrompt(req) }],
        },
        contents,
        generationConfig: {
          temperature: 0.7,
          maxOutputTokens: 600,
          responseMimeType: 'application/json',
        },
      }),
    },
  );
  if (!resp.ok) {
    const detail = await resp.text().catch(() => '');
    throw new Error(`Gemini HTTP ${resp.status}${detail ? `: ${detail.slice(0, 120)}` : ''}`);
  }
  const data = (await resp.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  const content = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
  return { source: 'gemini', model, plan: parseActionPlan(content) };
}

async function callOllama(
  baseUrl: string,
  model: string,
  req: BrainRequest,
): Promise<BrainResponse> {
  const messages = [
    { role: 'system', content: selectSystemPrompt(req) },
    ...req.history.map((h) => ({ role: h.role, content: h.text })),
    { role: 'user', content: req.text },
  ];
  const resp = await fetch(`${baseUrl.replace(/\/$/, '')}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      messages,
      stream: false,
      format: 'json',
    }),
  });
  if (!resp.ok) throw new Error(`Ollama HTTP ${resp.status}`);
  const data = (await resp.json()) as { message?: { content?: string } };
  return { source: 'ollama', model, plan: parseActionPlan(data.message?.content ?? '') };
}

async function routeBrainRequest(rootDir: string, req: BrainRequest): Promise<BrainResponse> {
  const env = loadLocalEnv(rootDir);
  const explicit = (env.LLM_PROVIDER ?? '').toLowerCase();
  const groqKey = env.GROQ_API_KEY ?? (explicit === 'groq' ? env.LLM_API_KEY : '');
  const geminiKey = env.GEMINI_API_KEY ?? (explicit === 'gemini' ? env.LLM_API_KEY : '');
  const ollamaUrl = env.OLLAMA_URL || 'http://127.0.0.1:11434';

  const candidates: ('groq' | 'gemini' | 'ollama')[] = [];
  const push = (p: 'groq' | 'gemini' | 'ollama') => {
    if (!candidates.includes(p)) candidates.push(p);
  };
  // When a live webcam snapshot is attached, prefer multimodal Gemini first.
  if (req.imageBase64 && geminiKey && explicit !== 'ollama') {
    push('gemini');
  }
  if (explicit === 'groq' || explicit === 'gemini' || explicit === 'ollama') push(explicit);
  if (groqKey) push('groq');
  if (geminiKey) push('gemini');
  if (explicit === 'ollama' || env.OLLAMA_MODEL) push('ollama');

  const errors: string[] = [];
  for (const p of candidates) {
    try {
      if (p === 'groq' && groqKey) {
        return await callGroq(groqKey, env.LLM_MODEL || 'openai/gpt-oss-20b', req);
      }
      if (p === 'gemini' && geminiKey) {
        return await callGemini(geminiKey, env.LLM_MODEL || 'gemini-flash-lite-latest', req);
      }
      if (p === 'ollama') {
        return await callOllama(ollamaUrl, env.LLM_MODEL || env.OLLAMA_MODEL || 'llama3.2', req);
      }
    } catch (err) {
      errors.push(`${p}: ${err instanceof Error ? err.message : String(err)}`);
    }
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
