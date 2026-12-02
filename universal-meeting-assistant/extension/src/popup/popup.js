import { SCREEN_SHARE_WARNING } from '../utils/constants.js';
import { applyTheme } from '../sidepanel/panelController.js';

const enableToggle = document.getElementById('enable-toggle');
const enableLabel = document.getElementById('enable-label');
const platformBadge = document.getElementById('platform-badge');
const statusBadge = document.getElementById('status-badge');
const meetingReason = document.getElementById('meeting-reason');
const shareTip = document.getElementById('share-tip');

shareTip.textContent = SCREEN_SHARE_WARNING;

async function loadState() {
  const res = await chrome.runtime.sendMessage({ type: 'UMA_GET_STATE' });
  if (!res?.ok) return;

  const { state, settings } = res;
  applyTheme(settings.theme);

  enableToggle.checked = Boolean(settings.enabled);
  enableLabel.textContent = settings.enabled ? 'Enabled' : 'Disabled';

  platformBadge.textContent = state.platform?.name || 'No Meeting Tab';
  platformBadge.className = state.inMeeting
    ? 'uma-badge uma-badge-success'
    : 'uma-badge';

  statusBadge.textContent = state.status;
  statusBadge.className =
    state.status === 'listening'
      ? 'uma-badge uma-badge-success'
      : state.status === 'disabled'
        ? 'uma-badge uma-badge-danger'
        : 'uma-badge uma-badge-blue';

  meetingReason.textContent = state.meetingReason || '';
}

enableToggle.addEventListener('change', async () => {
  await chrome.runtime.sendMessage({
    type: 'UMA_SAVE_SETTINGS',
    settings: { enabled: enableToggle.checked }
  });
  await loadState();
});

document.getElementById('open-sidepanel-btn').addEventListener('click', async () => {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (chrome.sidePanel && tab?.windowId) {
      await chrome.sidePanel.open({ windowId: tab.windowId });
      window.close();
      return;
    }
  } catch {
    // Fallback below
  }
  await chrome.runtime.sendMessage({ type: 'UMA_OPEN_SIDE_PANEL' });
  window.close();
});

document.getElementById('open-window-btn').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: 'UMA_OPEN_ASSISTANT_WINDOW' });
  window.close();
});

document.getElementById('open-onboarding-btn').addEventListener('click', () => {
  chrome.tabs.create({ url: chrome.runtime.getURL('src/onboarding/onboarding.html') });
  window.close();
});

document.getElementById('open-settings-btn').addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
  window.close();
});

loadState();
