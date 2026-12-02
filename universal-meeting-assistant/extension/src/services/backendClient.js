export class BackendError extends Error {
  constructor(message, { status = 0, code = 'BACKEND_ERROR', retryable = false } = {}) {
    super(message);
    this.name = 'BackendError';
    this.status = status;
    this.code = code;
    this.retryable = retryable;
  }
}

export class BackendClient {
  constructor(options = {}) {
    this.baseUrl = (options.baseUrl || 'http://localhost:8080').replace(/\/+$/, '');
    this.timeoutMs = options.timeoutMs ?? 20000;
    this.token = options.token || null;
    this.fetchImpl = options.fetchImpl || globalThis.fetch.bind(globalThis);
  }

  setBaseUrl(url) {
    const trimmed = String(url || '').trim().replace(/\/+$/, '');
    this.baseUrl = /^https?:\/\/[^/\s]+/i.test(trimmed) ? trimmed : 'http://localhost:8080';
  }

  setToken(token) {
    this.token = token || null;
  }

  async request(path, { method = 'GET', body = null, skipAuth = false, _retriedAuth = false, _retriedHost = false } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const headers = {};
      if (body !== null) {
        headers['Content-Type'] = 'application/json';
      }
      if (!skipAuth && this.token) {
        headers.Authorization = `Bearer ${this.token}`;
      }

      const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        headers,
        body: body !== null ? JSON.stringify(body) : undefined,
        signal: controller.signal
      });

      if (response.status === 401 && !skipAuth && !_retriedAuth) {
        clearTimeout(timer);
        this.token = null;
        await this.ensureAuth();
        return this.request(path, { method, body, skipAuth, _retriedAuth: true, _retriedHost });
      }

      const text = await response.text();
      let parsed = {};
      if (text) {
        try {
          parsed = JSON.parse(text);
        } catch {
          parsed = { error: text };
        }
      }

      if (!response.ok) {
        throw new BackendError(parsed.error || parsed.message || `Request failed (${response.status})`, {
          status: response.status,
          code: parsed.code || (response.status === 429 ? 'RATE_LIMITED' : 'HTTP_ERROR'),
          retryable: response.status >= 500 || response.status === 429
        });
      }

      return parsed;
    } catch (err) {
      if (err instanceof BackendError) throw err;
      if (err.name === 'AbortError') {
        throw new BackendError('Backend request timed out.', {
          code: 'TIMEOUT',
          retryable: true
        });
      }

      if (!_retriedHost) {
        let altUrl = null;
        if (this.baseUrl.includes('://localhost')) {
          altUrl = this.baseUrl.replace('://localhost', '://127.0.0.1');
        } else if (this.baseUrl.includes('://127.0.0.1')) {
          altUrl = this.baseUrl.replace('://127.0.0.1', '://localhost');
        }
        if (altUrl) {
          clearTimeout(timer);
          const previousBase = this.baseUrl;
          this.baseUrl = altUrl;
          try {
            return await this.request(path, {
              method,
              body,
              skipAuth,
              _retriedAuth,
              _retriedHost: true
            });
          } catch (fallbackErr) {
            this.baseUrl = previousBase;
            throw fallbackErr;
          }
        }
      }

      throw new BackendError(
        `Could not connect to ${this.baseUrl} (${err?.message || 'network error'}).`,
        {
          code: 'NETWORK_UNAVAILABLE',
          retryable: true
        }
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async ensureAuth() {
    if (this.token) return this.token;
    const data = await this.request('/api/v1/auth/guest', {
      method: 'POST',
      body: { client: 'chrome-extension' },
      skipAuth: true
    });
    this.token = data.token;
    return this.token;
  }

  async health() {
    return this.request('/api/v1/health', { skipAuth: true });
  }

  async startSession(payload) {
    await this.ensureAuth();
    return this.request('/api/v1/sessions', {
      method: 'POST',
      body: payload
    });
  }

  async endSession(sessionId) {
    if (!sessionId) return null;
    await this.ensureAuth();
    return this.request(`/api/v1/sessions/${encodeURIComponent(sessionId)}/end`, {
      method: 'POST',
      body: {}
    });
  }

  async generateAnswer(payload) {
    await this.ensureAuth();
    return this.request('/api/v1/answers/generate', {
      method: 'POST',
      body: payload
    });
  }

  async regenerateAnswer(payload) {
    await this.ensureAuth();
    return this.request('/api/v1/answers/regenerate', {
      method: 'POST',
      body: payload
    });
  }

  async syncSettings(settings) {
    await this.ensureAuth();
    return this.request('/api/v1/settings', {
      method: 'PUT',
      body: settings
    });
  }
}

export function generateOfflineDemoAnswer(question, options = {}) {
  const q = String(question || '').trim();
  const lower = q.toLowerCase();
  const isTechnical = options.answerStyle === 'technical';

  let answer = '';
  if (lower.includes('latency') || lower.includes('performance') || lower.includes('scale')) {
    answer = isTechnical
      ? '[Demo Mode - Offline] Start by identifying the bottleneck (CPU, I/O, or network round-trips), add targeted indexing/caching, and measure p95/p99 latency before and after.'
      : '[Demo Mode - Offline] Focus on measuring where the delay happens first, cache repeated work, and simplify heavy steps so responses stay fast.';
  } else if (lower.includes('postgres') || lower.includes('database') || lower.includes('sql')) {
    answer = isTechnical
      ? '[Demo Mode - Offline] Check query plans with EXPLAIN ANALYZE, verify B-tree/composite indexes match WHERE/JOIN predicates, and keep connection pooling bounded.'
      : '[Demo Mode - Offline] Ensure the database has indexes on frequently searched columns and avoid fetching unnecessary rows.';
  } else if (lower.includes('privacy') || lower.includes('security') || lower.includes('gdpr')) {
    answer =
      '[Demo Mode - Offline] Collect only the minimum data needed, obtain explicit user consent before processing, avoid storing raw audio/transcripts by default, and enforce encrypted transport + strict auth.';
  } else {
    answer = `[Demo Mode - Offline] Backend is not connected, so this is a local demo placeholder for: "${q}". Start the backend server or configure an AI provider in Settings for live AI responses.`;
  }

  return {
    answer,
    isDemo: true,
    provider: 'offline-demo',
    uncertaintyNote:
      'Offline demo response — start the backend server and configure an AI provider for live answers.',
    sources: []
  };
}
