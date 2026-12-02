import {
  DEFAULT_CONSENT,
  DEFAULT_SETTINGS,
  SETTINGS_VERSION,
  STORAGE_KEYS
} from './constants.js';

function getChromeStorage() {
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
    return chrome.storage.local;
  }
  return null;
}

const memoryFallback = new Map();

export async function storageGet(key, fallbackValue = null) {
  const area = getChromeStorage();
  if (!area) {
    return memoryFallback.has(key) ? memoryFallback.get(key) : fallbackValue;
  }
  const result = await area.get([key]);
  return result[key] !== undefined ? result[key] : fallbackValue;
}

export async function storageSet(key, value) {
  const area = getChromeStorage();
  if (!area) {
    memoryFallback.set(key, value);
    return;
  }
  await area.set({ [key]: value });
}

export function normalizeBackendUrl(url) {
  const trimmed = String(url || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[^/\s]+/i.test(trimmed)) {
    return DEFAULT_SETTINGS.backendUrl;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.origin;
  } catch {
    return DEFAULT_SETTINGS.backendUrl;
  }
}

export async function getSettings() {
  const stored = await storageGet(STORAGE_KEYS.SETTINGS, {});
  const merged = { ...DEFAULT_SETTINGS, ...(stored || {}) };
  let needsPersist = false;

  const cleanUrl = normalizeBackendUrl(merged.backendUrl);
  if (cleanUrl !== merged.backendUrl) {
    merged.backendUrl = cleanUrl;
    needsPersist = true;
  }

  // Migrate legacy v1 default ('demo') to 'auto' so backend .env provider is respected automatically
  if (!stored?.settingsVersion || stored.settingsVersion < SETTINGS_VERSION) {
    if (merged.aiProvider === 'demo') {
      merged.aiProvider = 'auto';
    }
    merged.settingsVersion = SETTINGS_VERSION;
    needsPersist = true;
  }

  if (needsPersist && stored && Object.keys(stored).length > 0) {
    await storageSet(STORAGE_KEYS.SETTINGS, merged);
  }
  return merged;
}

export async function saveSettings(partial) {
  const current = await getSettings();
  const next = { ...current, ...partial, settingsVersion: SETTINGS_VERSION };
  next.backendUrl = normalizeBackendUrl(next.backendUrl);
  await storageSet(STORAGE_KEYS.SETTINGS, next);
  return next;
}

export async function getConsent() {
  const stored = await storageGet(STORAGE_KEYS.CONSENT, {});
  return { ...DEFAULT_CONSENT, ...(stored || {}) };
}

export async function saveConsent(partial) {
  const current = await getConsent();
  const next = {
    ...current,
    ...partial,
    consentedAt: partial.captionsConsented || partial.audioConsented
      ? new Date().toISOString()
      : current.consentedAt
  };
  await storageSet(STORAGE_KEYS.CONSENT, next);
  return next;
}

export async function isOnboardingCompleted() {
  return Boolean(await storageGet(STORAGE_KEYS.ONBOARDING_COMPLETED, false));
}

export async function setOnboardingCompleted(completed = true) {
  await storageSet(STORAGE_KEYS.ONBOARDING_COMPLETED, Boolean(completed));
}
