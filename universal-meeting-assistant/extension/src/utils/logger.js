const SENSITIVE_KEYS = new Set([
  'transcript',
  'text',
  'question',
  'answer',
  'context',
  'token',
  'apiKey',
  'authorization'
]);

export function sanitizeForLog(value) {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return value.length > 80 ? `${value.slice(0, 24)}...[redacted:${value.length}]` : value;
  }
  if (Array.isArray(value)) {
    return `[array:${value.length}]`;
  }
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_KEYS.has(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeForLog(v);
      }
    }
    return out;
  }
  return value;
}

export const logger = {
  info(scope, message, meta) {
    if (meta !== undefined) {
      console.info(`[UMA:${scope}] ${message}`, sanitizeForLog(meta));
    } else {
      console.info(`[UMA:${scope}] ${message}`);
    }
  },
  warn(scope, message, meta) {
    if (meta !== undefined) {
      console.warn(`[UMA:${scope}] ${message}`, sanitizeForLog(meta));
    } else {
      console.warn(`[UMA:${scope}] ${message}`);
    }
  },
  error(scope, message, meta) {
    if (meta !== undefined) {
      console.error(`[UMA:${scope}] ${message}`, sanitizeForLog(meta));
    } else {
      console.error(`[UMA:${scope}] ${message}`);
    }
  }
};
