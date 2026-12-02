import {
  getConsent,
  getSettings,
  saveConsent,
  saveSettings,
  setOnboardingCompleted
} from '../utils/storage.js';
import { applyTheme } from '../sidepanel/panelController.js';

const captionsCb = document.getElementById('ob-consent-captions');
const noticeCb = document.getElementById('ob-consent-notice');
const styleEl = document.getElementById('ob-style');
const lengthEl = document.getElementById('ob-length');
const themeEl = document.getElementById('ob-theme');
const enabledCb = document.getElementById('ob-enabled');
const errEl = document.getElementById('ob-error');
const okEl = document.getElementById('ob-success');

async function init() {
  const [settings, consent] = await Promise.all([getSettings(), getConsent()]);
  applyTheme(settings.theme);

  captionsCb.checked = Boolean(consent.captionsConsented);
  noticeCb.checked = Boolean(consent.participantNoticeAcknowledged);
  styleEl.value = settings.answerStyle;
  lengthEl.value = settings.answerLength;
  themeEl.value = settings.theme;
  enabledCb.checked = Boolean(settings.enabled);
}

themeEl.addEventListener('change', () => applyTheme(themeEl.value));

document.getElementById('ob-open-settings').addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
});

document.getElementById('ob-save-btn').addEventListener('click', async () => {
  errEl.classList.add('uma-hidden');
  okEl.classList.add('uma-hidden');

  if (!captionsCb.checked || !noticeCb.checked) {
    errEl.textContent =
      'Please check both consent boxes before finishing setup so permissions are explicitly recorded.';
    errEl.classList.remove('uma-hidden');
    return;
  }

  await saveConsent({
    captionsConsented: true,
    participantNoticeAcknowledged: true
  });

  await saveSettings({
    answerStyle: styleEl.value,
    answerLength: lengthEl.value,
    theme: themeEl.value,
    enabled: enabledCb.checked
  });

  await setOnboardingCompleted(true);
  okEl.textContent =
    'Setup saved! Open Google Meet, Zoom Web, or Teams Web and click the extension icon -> Open Assistant Side Panel.';
  okEl.classList.remove('uma-hidden');
});

init();
