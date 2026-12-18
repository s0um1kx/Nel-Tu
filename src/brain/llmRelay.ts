import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  buildCompanionSystemPrompt,
  buildFallbackPlan,
  parseActionPlan,
  type BrainContext,
  type BrainProvider,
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

interface OpenAiMessageContentPart {
  type: 'text' | 'image_url';
  text?: string;
  image_url?: { url: string };
}

interface ProviderCandidate {
  provider: Exclude<BrainProvider, 'local-fallback'>;
  kind: 'openai' | 'gemini' | 'ollama';
  baseUrl: string;
  apiKey: string;
  model: string;
  sendImage: boolean;
  extraHeaders?: Record<string, string>;
}

interface OpenAiProviderSpec {
  id: 'zai' | 'groq' | 'openrouter' | 'siliconflow' | 'modelscope';
  defaultBaseUrl: string;
  baseUrlEnv: string;
  keyEnv: string;
  modelEnv: string;
  defaultModel: string;
  visionModelEnv?: string;
  defaultVisionModel?: string;
}

const OPENAI_PROVIDER_SPECS: readonly OpenAiProviderSpec[] = [
  {
    id: 'zai',
    defaultBaseUrl: 'https://api.z.ai/api/paas/v4',
    baseUrlEnv: 'ZAI_BASE_URL',
    keyEnv: 'ZAI_API_KEY',
    modelEnv: 'ZAI_MODEL',
    defaultModel: 'glm-4.7-flash',
    visionModelEnv: 'ZAI_VISION_MODEL',
    defaultVisionModel: 'glm-4.6v-flash',
  },
  {
    id: 'groq',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    baseUrlEnv: 'GROQ_BASE_URL',
    keyEnv: 'GROQ_API_KEY',
    modelEnv: 'GROQ_MODEL',
    defaultModel: 'openai/gpt-oss-20b',
  },
  {
    id: 'openrouter',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    baseUrlEnv: 'OPENROUTER_BASE_URL',
    keyEnv: 'OPENROUTER_API_KEY',
    modelEnv: 'OPENROUTER_MODEL',
    defaultModel: 'deepseek/deepseek-chat-v3-0324:free',
  },
  {
    id: 'siliconflow',
    defaultBaseUrl: 'https://api.siliconflow.cn/v1',
    baseUrlEnv: 'SILICONFLOW_BASE_URL',
    keyEnv: 'SILICONFLOW_API_KEY',
    modelEnv: 'SILICONFLOW_MODEL',
    defaultModel: 'Qwen/Qwen2.5-7B-Instruct',
  },
  {
    id: 'modelscope',
    defaultBaseUrl: 'https://api-inference.modelscope.cn/v1',
    baseUrlEnv: 'MODELSCOPE_BASE_URL',
    keyEnv: 'MODELSCOPE_API_KEY',
    modelEnv: 'MODELSCOPE_MODEL',
    defaultModel: 'Qwen/Qwen2.5-7B-Instruct',
  },
];

async function callOpenAiCompatible(
  candidate: ProviderCandidate,
  req: BrainRequest,
): Promise<BrainResponse> {
  const userContent: string | OpenAiMessageContentPart[] =
    candidate.sendImage && req.imageBase64
      ? [
          { type: 'text', text: req.text },
          { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${req.imageBase64}` } },
        ]
      : req.text;

  const messages = [
    { role: 'system', content: selectSystemPrompt(req) },
    ...req.history.map((h) => ({ role: h.role, content: h.text })),
    { role: 'user', content: userContent },
  ];

  const headers: Record<string, string> = {
    Authorization: `Bearer ${candidate.apiKey}`,
    'Content-Type': 'application/json',
    ...candidate.extraHeaders,
  };

  const resp = await fetch(`${candidate.baseUrl.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    signal: AbortSignal.timeout(15000),
    headers,
    body: JSON.stringify({
      model: candidate.model,
      messages,
      temperature: 0.7,
      max_tokens: 600,
    }),
  });
  if (!resp.ok) {
    const detail = await resp.text().catch(() => '');
    throw new Error(
      `${candidate.provider} HTTP ${resp.status}${detail ? `: ${detail.slice(0, 120)}` : ''}`,
    );
  }
  const data = (await resp.json()) as {
    choices?: { message?: { content?: string } }[];
  };
  const content = data.choices?.[0]?.message?.content ?? '';
  return { source: candidate.provider, model: candidate.model, plan: parseActionPlan(content) };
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

export function buildProviderCandidates(
  env: Record<string, string | undefined>,
  hasImage: boolean,
): ProviderCandidate[] {
  const explicit = (env.LLM_PROVIDER ?? '').trim().toLowerCase();
  const geminiKey = env.GEMINI_API_KEY || (explicit === 'gemini' ? env.LLM_API_KEY || '' : '');
  const ollamaUrl = env.OLLAMA_URL || 'http://127.0.0.1:11434';
  const customBaseUrl = env.LLM_BASE_URL || '';
  const customApiKey = env.LLM_API_KEY || '';

  const buildSpecCandidate = (
    spec: OpenAiProviderSpec,
    visionPass: boolean,
  ): ProviderCandidate | null => {
    const apiKey = env[spec.keyEnv] || (explicit === spec.id ? customApiKey : '');
    if (!apiKey) return null;
    if (visionPass && !spec.defaultVisionModel && !env[spec.visionModelEnv ?? '']) return null;
    const explicitModel = explicit === spec.id ? env.LLM_MODEL : undefined;
    const model = visionPass
      ? env[spec.visionModelEnv ?? ''] || (explicit === spec.id ? env.LLM_VISION_MODEL : undefined) || spec.defaultVisionModel || spec.defaultModel
      : env[spec.modelEnv] || explicitModel || spec.defaultModel;
    return {
      provider: spec.id,
      kind: 'openai',
      baseUrl: env[spec.baseUrlEnv] || spec.defaultBaseUrl,
      apiKey,
      model,
      sendImage: visionPass,
      ...(spec.id === 'openrouter' ? { extraHeaders: { 'X-Title': 'Nel-Tu Companion' } } : {}),
    };
  };

  const candidates: ProviderCandidate[] = [];
  const seen = new Set<string>();
  const push = (c: ProviderCandidate | null) => {
    if (!c) return;
    const key = `${c.provider}:${c.model}:${c.sendImage ? 'v' : 't'}`;
    if (!seen.has(key)) {
      seen.add(key);
      candidates.push(c);
    }
  };

  const pushByName = (name: string, visionPass = false) => {
    const spec = OPENAI_PROVIDER_SPECS.find((s) => s.id === name);
    if (spec) {
      const primary = buildSpecCandidate(spec, visionPass);
      push(primary);
      if (
        spec.id === 'zai' &&
        !visionPass &&
        primary &&
        !env.ZAI_MODEL &&
        !(explicit === 'zai' && env.LLM_MODEL)
      ) {
        push({ ...primary, model: 'glm-4.5-flash' });
      }
      return;
    }
    if (name === 'gemini' && geminiKey) {
      push({
        provider: 'gemini',
        kind: 'gemini',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        apiKey: geminiKey,
        model:
          (visionPass ? env.GEMINI_VISION_MODEL : undefined) ||
          env.GEMINI_MODEL ||
          (explicit === 'gemini' ? env.LLM_MODEL : undefined) ||
          'gemini-flash-lite-latest',
        sendImage: visionPass,
      });
    } else if ((name === 'custom' || name === 'openai') && customBaseUrl && customApiKey) {
      push({
        provider: 'custom',
        kind: 'openai',
        baseUrl: customBaseUrl,
        apiKey: customApiKey,
        model:
          (visionPass ? env.LLM_VISION_MODEL : undefined) || env.LLM_MODEL || 'gpt-4o-mini',
        sendImage: visionPass,
      });
    } else if (name === 'ollama') {
      push({
        provider: 'ollama',
        kind: 'ollama',
        baseUrl: ollamaUrl,
        apiKey: '',
        model:
          env.OLLAMA_MODEL || (explicit === 'ollama' ? env.LLM_MODEL : undefined) || 'llama3.2',
        sendImage: false,
      });
    }
  };

  // Prioritize vision-capable endpoints when a live webcam frame is attached.
  if (hasImage && explicit !== 'ollama') {
    if (explicit === 'zai' || explicit === 'gemini' || explicit === 'custom') {
      pushByName(explicit, true);
    }
    pushByName('zai', true);
    pushByName('gemini', true);
    if (env.LLM_VISION_MODEL && customBaseUrl && customApiKey) {
      pushByName('custom', true);
    }
  }

  if (explicit) {
    pushByName(explicit, false);
  }
  if (customBaseUrl && customApiKey) {
    pushByName('custom', false);
  }
  for (const spec of OPENAI_PROVIDER_SPECS) {
    pushByName(spec.id, false);
  }
  pushByName('gemini', false);
  if (explicit === 'ollama' || env.OLLAMA_MODEL) {
    pushByName('ollama', false);
  }

  return candidates;
}

async function routeBrainRequest(rootDir: string, req: BrainRequest): Promise<BrainResponse> {
  const env = loadLocalEnv(rootDir);
  const candidates = buildProviderCandidates(env, Boolean(req.imageBase64));

  const errors: string[] = [];
  for (const c of candidates) {
    try {
      if (c.kind === 'openai') {
        return await callOpenAiCompatible(c, req);
      }
      if (c.kind === 'gemini') {
        return await callGemini(c.apiKey, c.model, req);
      }
      if (c.kind === 'ollama') {
        return await callOllama(c.baseUrl, c.model, req);
      }
    } catch (err) {
      errors.push(`${c.provider}: ${err instanceof Error ? err.message : String(err)}`);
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
