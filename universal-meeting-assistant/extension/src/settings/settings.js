import { getSettings, saveConsent } from '../utils/storage.js';
import { BackendClient } from '../services/backendClient.js';
import { applyTheme } from '../sidepanel/panelController.js';

const els = {
  backendUrl: document.getElementById('s-backend-url'),
  aiProvider: document.getElementById('s-ai-provider'),
  aiModel: document.getElementById('s-ai-model'),
  language: document.getElementById('s-language'),
  detectionMode: document.getElementById('s-detection-mode'),
  answerLength: document.getElementById('s-answer-length'),
  answerStyle: document.getElementById('s-answer-style'),
  theme: document.getElementById('s-theme'),
  enableSearch: document.getElementById('s-enable-search'),
  enabled: document.getElementById('s-enabled'),
  saveHistory: document.getElementById('s-save-history'),
  testBtn: document.getElementById('test-backend-btn'),
  resetDefaultsBtn: document.getElementById('reset-defaults-btn'),
  backendStatus: document.getElementById('backend-status-text'),
  revokeConsentBtn: document.getElementById('revoke-consent-btn'),
  saveBtn: document.getElementById('save-btn'),
  saveBanner: document.getElementById('save-banner')
};

async function init() {
  const s = await getSettings();
  applyTheme(s.theme);
  els.backendUrl.value = s.backendUrl;
  els.aiProvider.value = s.aiProvider;
  els.aiModel.value = s.aiModel;
  els.language.value = s.language;
  els.detectionMode.value = s.detectionMode;
  els.answerLength.value = s.answerLength;
  els.answerStyle.value = s.answerStyle;
  els.theme.value = s.theme;
  els.enableSearch.checked = Boolean(s.enableSearch);
  els.enabled.checked = Boolean(s.enabled);
  els.saveHistory.checked = Boolean(s.saveHistory);
}

els.theme.addEventListener('change', () => applyTheme(els.theme.value));

els.testBtn.addEventListener('click', async () => {
  const rawUrl = els.backendUrl.value.trim();
  if (rawUrl && !/^https?:\/\/[^/\s]+/i.test(rawUrl)) {
    els.backendStatus.textContent =
      'Invalid URL: enter http://localhost:8080 (do not paste an API key here).';
    els.backendUrl.value = 'http://localhost:8080';
    return;
  }
  els.backendStatus.textContent = 'Checking...';
  const backendUrl = rawUrl || 'http://localhost:8080';
  try {
    const res = await chrome.runtime.sendMessage({
      type: 'UMA_TEST_BACKEND',
      backendUrl
    });
    if (res?.ok && res.health) {
      els.backendStatus.textContent = `Connected (${res.health.status || 'ok'} | provider: ${res.health.aiProvider || 'demo'})`;
      return;
    }
    els.backendStatus.textContent = `Unavailable: ${res?.error || 'Could not reach backend'}`;
  } catch (err) {
    const client = new BackendClient({ baseUrl: backendUrl, timeoutMs: 5000 });
    try {
      const health = await client.health();
      els.backendStatus.textContent = `Connected (${health.status || 'ok'} | provider: ${health.aiProvider || 'demo'})`;
    } catch (innerErr) {
      els.backendStatus.textContent = `Unavailable: ${innerErr.message || err.message}`;
    }
  }
});

els.resetDefaultsBtn.addEventListener('click', async () => {
  const res = await chrome.runtime.sendMessage({
    type: 'UMA_SAVE_SETTINGS',
    settings: {
      backendUrl: 'http://localhost:8080',
      aiProvider: 'auto',
      aiModel: ''
    }
  });
  if (res?.ok) {
    els.backendUrl.value = res.settings.backendUrl;
    els.aiProvider.value = res.settings.aiProvider;
    els.aiModel.value = res.settings.aiModel;
    els.saveBanner.textContent = 'Connection settings reset to http://localhost:8080 (Backend Default).';
    els.saveBanner.classList.remove('uma-hidden');
  }
});

els.revokeConsentBtn.addEventListener('click', async () => {
  await saveConsent({
    captionsConsented: false,
    audioConsented: false,
    participantNoticeAcknowledged: false
  });
  els.saveBanner.textContent = 'Caption consent revoked. The assistant will ask for confirmation before listening again.';
  els.saveBanner.classList.remove('uma-hidden');
});

els.saveBtn.addEventListener('click', async () => {
  const rawUrl = els.backendUrl.value.trim();
  if (rawUrl && !/^https?:\/\/[^/\s]+/i.test(rawUrl)) {
    els.saveBanner.textContent =
      'Backend API URL reset to http://localhost:8080 (API keys belong in the backend .env file, not in the URL field).';
    els.saveBanner.classList.remove('uma-hidden');
    els.backendUrl.value = 'http://localhost:8080';
  }
  const next = {
    backendUrl: /^https?:\/\/[^/\s]+/i.test(rawUrl) ? rawUrl : 'http://localhost:8080',
    aiProvider: els.aiProvider.value,
    aiModel: els.aiModel.value.trim(),
    language: els.language.value,
    detectionMode: els.detectionMode.value,
    answerLength: els.answerLength.value,
    answerStyle: els.answerStyle.value,
    theme: els.theme.value,
    enableSearch: els.enableSearch.checked,
    enabled: els.enabled.checked,
    saveHistory: els.saveHistory.checked
  };

  await chrome.runtime.sendMessage({
    type: 'UMA_SAVE_SETTINGS',
    settings: next
  });

  els.saveBanner.textContent = 'Settings saved.';
  els.saveBanner.classList.remove('uma-hidden');
});

init();
