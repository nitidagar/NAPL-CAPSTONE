import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function loadDotEnv(envPath) {
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

const DEFAULT_PREFS = {
  aiProvider: 'demo',
  aiModel: '',
  language: 'en',
  answerLength: 'concise',
  answerStyle: 'balanced',
  detectionMode: 'auto',
  enableSearch: true,
  saveHistory: false,
  theme: 'light'
};

function base64UrlEncode(input) {
  return Buffer.from(input).toString('base64url');
}

function signToken(claims, secret) {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(JSON.stringify(claims));
  const body = `${header}.${payload}`;
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifyToken(token, secret) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  const body = `${parts[0]}.${parts[1]}`;
  const expected = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  const a = Buffer.from(parts[2]);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    if (!claims.sub || !claims.exp || claims.exp < Math.floor(Date.now() / 1000)) return null;
    return claims;
  } catch {
    return null;
  }
}

function buildSystemPrompt(req) {
  const lengthRule =
    req.answerLength === 'detailed'
      ? 'Provide a clear, structured explanation with key details.'
      : req.answerLength === 'balanced'
        ? 'Keep the answer balanced (1 short paragraph or 3 concise bullet points).'
        : 'Keep the answer concise (2-3 crisp sentences).';

  const styleRule =
    req.answerStyle === 'simple'
      ? 'Explain simply without unnecessary jargon.'
      : req.answerStyle === 'technical'
        ? 'Use accurate technical terminology, trade-offs, and concrete mechanisms.'
        : 'Use clear, accessible professional language.';

  return [
    'You are Universal AI Meeting Assistant.',
    'Generate a TEXT-ONLY suggested answer for a meeting participant.',
    lengthRule,
    styleRule,
    `Respond in language code: ${req.language || 'en'}.`,
    'If context or facts are insufficient, explicitly state what is uncertain instead of guessing.',
    'Never invent citations, URLs, numbers, or unverified claims.'
  ].join(' ');
}

function demoGenerate(req, extraNote = '') {
  const q = String(req.question || '').trim();
  const lower = q.toLowerCase();
  const isTech = req.answerStyle === 'technical';

  let answer = '';
  if (lower.includes('postgres') || lower.includes('database') || lower.includes('index')) {
    answer = isTech
      ? '[Demo Mode] Inspect query plans with EXPLAIN ANALYZE, create composite B-tree indexes aligned with equality-then-range predicates, and monitor connection pool saturation.'
      : '[Demo Mode] Indexes act like a book table of contents so PostgreSQL can jump straight to matching rows instead of scanning the entire table.';
  } else if (lower.includes('latency') || lower.includes('scale') || lower.includes('performance')) {
    answer = isTech
      ? '[Demo Mode] Profile p95/p99 bottlenecks across network, DB, and compute first; add bounded caching, batch external calls, and apply backpressure.'
      : '[Demo Mode] Measure where the delay happens first, cache repeated lookups, and reduce unnecessary round-trips.';
  } else if (lower.includes('privacy') || lower.includes('security') || lower.includes('gdpr')) {
    answer =
      '[Demo Mode] Collect only minimum required data, obtain explicit consent before processing, avoid storing raw audio or full transcripts by default, and enforce encrypted transport + auth.';
  } else {
    answer = `[Demo Mode] Suggested response framework for "${q}": (1) State the direct answer up front, (2) tie it to your meeting context, and (3) note any open assumptions. Set AI_PROVIDER and AI_API_KEY in .env for live LLM answers.`;
  }

  if (req.previousAnswer) {
    answer += ' (Regenerated alternative phrasing.)';
  }

  return {
    answer,
    provider: 'demo',
    isDemo: true,
    uncertaintyNote:
      extraNote || 'Demo Mode active: simulated local response (no external AI API key used).'
  };
}

async function wikipediaSearch(query, fetchImpl = globalThis.fetch) {
  if (!fetchImpl) return [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const url = `https://en.wikipedia.org/w/api.php?action=opensearch&limit=2&namespace=0&format=json&search=${encodeURIComponent(query)}`;
    const res = await fetchImpl(url, {
      headers: { 'User-Agent': 'UniversalMeetingAssistant/1.0' },
      signal: controller.signal
    });
    if (!res.ok) return [];
    const data = await res.json();
    if (!Array.isArray(data) || data.length < 4) return [];
    const titles = Array.isArray(data[1]) ? data[1] : [];
    const urls = Array.isArray(data[3]) ? data[3] : [];
    const sources = [];
    for (let i = 0; i < Math.min(titles.length, urls.length); i++) {
      if (typeof urls[i] === 'string' && urls[i].startsWith('https://')) {
        sources.push({ title: titles[i], url: urls[i] });
      }
    }
    return sources;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function callLiveAIProvider(providerName, req, config, sources, fetchImpl = globalThis.fetch) {
  const apiKey = config.aiApiKey;
  if (!apiKey) {
    throw new Error(`Missing AI_API_KEY for provider "${providerName}"`);
  }
  const timeoutMs = config.aiTimeoutMs || 20000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const systemPrompt = buildSystemPrompt(req);
  let userPrompt = `Question: ${req.question}`;
  if (req.context) userPrompt += `\n\nMeeting context:\n${req.context}`;
  if (sources.length > 0) {
    userPrompt += `\n\nVerified search references:\n${sources.map((s) => `${s.title} (${s.url})`).join('\n')}`;
  }
  if (req.previousAnswer) {
    userPrompt += `\n\nOffer a fresh alternative phrasing compared to:\n${req.previousAnswer}`;
  }

  try {
    if (providerName === 'openai') {
      const base = (config.aiBaseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
      const model = req.aiModel || config.aiModel || 'gpt-4o-mini';
      const res = await fetchImpl(`${base}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt }
          ],
          temperature: 0.4
        }),
        signal: controller.signal
      });
      if (!res.ok) throw new Error(`OpenAI returned HTTP ${res.status}`);
      const json = await res.json();
      const text = json?.choices?.[0]?.message?.content?.trim();
      if (!text) throw new Error('Empty response from OpenAI');
      return { answer: text, provider: 'openai', isDemo: false, uncertaintyNote: '' };
    }

    if (providerName === 'gemini') {
      const primaryModel = req.aiModel || config.aiModel || 'gemini-3.1-flash-lite';
      const candidateModels = Array.from(new Set([primaryModel, 'gemini-flash-lite-latest']));
      let lastStatus = 0;

      for (const model of candidateModels) {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const res = await fetchImpl(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: `${systemPrompt}\n\n${userPrompt}` }] }]
          }),
          signal: controller.signal
        });
        if (res.ok) {
          const json = await res.json();
          const text = json?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
          if (!text) throw new Error('Empty response from Gemini');
          return { answer: text, provider: `gemini (${model})`, isDemo: false, uncertaintyNote: '' };
        }
        lastStatus = res.status;
        if (res.status !== 503 && res.status !== 404) {
          throw new Error(`Gemini returned HTTP ${res.status}`);
        }
      }
      throw new Error(`Gemini returned HTTP ${lastStatus}`);
    }

    if (providerName === 'anthropic') {
      const model = req.aiModel || config.aiModel || 'claude-3-5-haiku-latest';
      const res = await fetchImpl('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01'
        },
        body: JSON.stringify({
          model,
          max_tokens: 450,
          system: systemPrompt,
          messages: [{ role: 'user', content: userPrompt }]
        }),
        signal: controller.signal
      });
      if (!res.ok) throw new Error(`Anthropic returned HTTP ${res.status}`);
      const json = await res.json();
      const text = json?.content?.[0]?.text?.trim();
      if (!text) throw new Error('Empty response from Anthropic');
      return { answer: text, provider: 'anthropic', isDemo: false, uncertaintyNote: '' };
    }

    throw new Error(`Unsupported provider "${providerName}"`);
  } finally {
    clearTimeout(timer);
  }
}

function readJsonBody(req, maxBytes = 32768) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function corsHeaders(req) {
  const origin = req?.headers?.origin || '*';
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Private-Network': 'true',
    Vary: 'Origin'
  };
}

function sendJson(res, status, data, req = null) {
  if (req && process.env.NODE_ENV !== 'test') {
    const pathOnly = (req.url || '/').split('?')[0];
    console.log(`[UMA Backend] ${req.method} ${pathOnly} -> ${status}`);
  }
  res.writeHead(status, {
    'Content-Type': 'application/json',
    ...corsHeaders(req)
  });
  res.end(JSON.stringify(data));
}

export function createBackendServer(options = {}) {
  const config = {
    jwtSecret: options.jwtSecret || process.env.JWT_SECRET || 'dev-only-change-in-production',
    aiProvider: options.aiProvider || process.env.AI_PROVIDER || 'demo',
    aiApiKey: options.aiApiKey ?? process.env.AI_API_KEY ?? '',
    aiModel: options.aiModel ?? process.env.AI_MODEL ?? '',
    aiBaseUrl: options.aiBaseUrl ?? process.env.AI_BASE_URL ?? '',
    searchProvider: options.searchProvider || process.env.SEARCH_PROVIDER || 'wikipedia',
    rateLimitRpm: Number(options.rateLimitRpm || process.env.RATE_LIMIT_RPM || 60),
    fetchImpl: options.fetchImpl || globalThis.fetch
  };

  const store = {
    prefs: new Map(),
    sessions: new Map(),
    history: new Map(),
    rateBuckets: new Map()
  };

  function checkRateLimit(ip) {
    const now = Date.now();
    const cutoff = now - 60_000;
    const recent = (store.rateBuckets.get(ip) || []).filter((ts) => ts > cutoff);
    if (recent.length >= config.rateLimitRpm) {
      store.rateBuckets.set(ip, recent);
      return false;
    }
    recent.push(now);
    store.rateBuckets.set(ip, recent);
    return true;
  }

  return http.createServer(async (req, res) => {
    if (process.env.NODE_ENV !== 'test') {
      const pathOnly = (req.url || '/').split('?')[0];
      console.log(`[UMA Backend] ${req.method} ${pathOnly}`);
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204, corsHeaders(req));
      res.end();
      return;
    }

    const ip = req.socket?.remoteAddress || 'local';
    if (!checkRateLimit(ip)) {
      return sendJson(res, 429, { error: 'rate limit exceeded' });
    }

    const url = new URL(req.url || '/', 'http://localhost');
    const pathname = url.pathname;

    if (pathname === '/api/v1/health' && req.method === 'GET') {
      return sendJson(res, 200, {
        status: 'ok',
        runtime: 'node-local-backend',
        aiProvider: config.aiProvider,
        timestamp: new Date().toISOString()
      });
    }

    if (pathname === '/api/v1/auth/guest' && req.method === 'POST') {
      let body = {};
      try {
        body = await readJsonBody(req, 4096);
      } catch {
        return sendJson(res, 400, { error: 'invalid request body' });
      }
      const userId = `usr_${crypto.randomBytes(8).toString('hex')}`;
      const token = signToken(
        {
          sub: userId,
          client: String(body.client || 'chrome-extension'),
          exp: Math.floor(Date.now() / 1000) + 86400
        },
        config.jwtSecret
      );
      return sendJson(res, 200, { userId, token });
    }

    // All remaining endpoints require Bearer JWT
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      return sendJson(res, 401, { error: 'missing bearer token' });
    }
    const claims = verifyToken(authHeader.slice(7).trim(), config.jwtSecret);
    if (!claims) {
      return sendJson(res, 401, { error: 'invalid or expired token' });
    }

    if (pathname === '/api/v1/settings' && req.method === 'GET') {
      const prefs = store.prefs.get(claims.sub) || { ...DEFAULT_PREFS, userId: claims.sub };
      return sendJson(res, 200, prefs);
    }

    if (pathname === '/api/v1/settings' && req.method === 'PUT') {
      try {
        const body = await readJsonBody(req, 8192);
        const saved = {
          ...DEFAULT_PREFS,
          ...body,
          userId: claims.sub,
          updatedAt: new Date().toISOString()
        };
        store.prefs.set(claims.sub, saved);
        return sendJson(res, 200, saved);
      } catch {
        return sendJson(res, 400, { error: 'invalid settings payload' });
      }
    }

    if (pathname === '/api/v1/sessions' && req.method === 'POST') {
      try {
        const body = await readJsonBody(req, 4096);
        if (!body.consentGranted) {
          return sendJson(res, 400, { error: 'explicit user consent is required' });
        }
        const sess = {
          id: `sess_${crypto.randomBytes(8).toString('hex')}`,
          userId: claims.sub,
          platform: String(body.platform || 'unknown'),
          consentGranted: true,
          saveHistory: Boolean(body.saveHistory),
          startedAt: new Date().toISOString()
        };
        store.sessions.set(sess.id, sess);
        return sendJson(res, 201, sess);
      } catch {
        return sendJson(res, 400, { error: 'invalid session payload' });
      }
    }

    if (pathname.startsWith('/api/v1/sessions/') && pathname.endsWith('/end') && req.method === 'POST') {
      const id = pathname.slice('/api/v1/sessions/'.length, -'/end'.length);
      const sess = store.sessions.get(id);
      if (!sess || sess.userId !== claims.sub) {
        return sendJson(res, 404, { error: 'session not found' });
      }
      sess.endedAt = new Date().toISOString();
      return sendJson(res, 200, { ended: true, id });
    }

    if (
      (pathname === '/api/v1/answers/generate' || pathname === '/api/v1/answers/regenerate') &&
      req.method === 'POST'
    ) {
      let body;
      try {
        body = await readJsonBody(req, 32768);
      } catch {
        return sendJson(res, 400, { error: 'invalid answer request' });
      }

      const question = String(body.question || '').trim();
      if (!question || question.length > 2000) {
        return sendJson(res, 400, { error: 'question must be between 1 and 2000 characters' });
      }

      let sources = [];
      if (body.enableSearch && config.searchProvider === 'wikipedia') {
        sources = await wikipediaSearch(question, config.fetchImpl);
      }

      const rawProvider = String(body.aiProvider || '').toLowerCase();
      const requestedProvider =
        !rawProvider || rawProvider === 'auto'
          ? String(config.aiProvider || 'demo').toLowerCase()
          : rawProvider;
      let result;
      if (requestedProvider === 'demo') {
        result = demoGenerate(body);
      } else {
        try {
          result = await callLiveAIProvider(requestedProvider, body, config, sources, config.fetchImpl);
        } catch (err) {
          result = demoGenerate(
            body,
            `Fallback to Demo Mode (${requestedProvider}): ${err.message}`
          );
        }
      }

      const response = {
        ...result,
        sources,
        generatedAt: new Date().toISOString()
      };

      if (body.saveHistory) {
        const items = store.history.get(claims.sub) || [];
        items.unshift({
          id: `hist_${crypto.randomBytes(6).toString('hex')}`,
          sessionId: body.sessionId || '',
          question,
          answer: response.answer,
          provider: response.provider,
          isDemo: response.isDemo,
          createdAt: response.generatedAt
        });
        store.history.set(claims.sub, items.slice(0, 100));
      }

      return sendJson(res, 200, response);
    }

    if (pathname === '/api/v1/history' && req.method === 'GET') {
      return sendJson(res, 200, {
        items: store.history.get(claims.sub) || []
      });
    }

    return sendJson(res, 404, { error: 'endpoint not found' });
  });
}

const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(currentFile)) {
  const rootDir = path.resolve(path.dirname(currentFile), '..');
  loadDotEnv(path.join(rootDir, '.env'));

  const port = Number(process.env.PORT || 8080);
  const server = createBackendServer();
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.log(`Universal AI Meeting Assistant backend is already running on http://localhost:${port}`);
      process.exit(0);
    }
    console.error('Failed to start backend server:', err.message);
    process.exit(1);
  });
  server.listen(port, () => {
    console.log(
      `Universal AI Meeting Assistant local backend listening on http://localhost:${port} (AI_PROVIDER=${process.env.AI_PROVIDER || 'demo'})`
    );
  });
}
