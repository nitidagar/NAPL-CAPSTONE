import { getAdapterForUrl } from '../adapters/adapterRegistry.js';
import { logger } from '../utils/logger.js';

let activeAdapter = null;
let isListening = false;
let statusTimer = null;
let lastReportedSignature = '';

function isContextValid() {
  try {
    return typeof chrome !== 'undefined' && Boolean(chrome.runtime && chrome.runtime.id);
  } catch {
    return false;
  }
}

function teardownOnInvalidation() {
  isListening = false;
  if (activeAdapter) {
    activeAdapter.stopObserving();
  }
  if (statusTimer) {
    clearInterval(statusTimer);
    statusTimer = null;
  }
}

function safeSendMessage(payload) {
  if (!isContextValid()) {
    teardownOnInvalidation();
    return;
  }
  try {
    const maybePromise = chrome.runtime.sendMessage(payload);
    if (maybePromise && typeof maybePromise.catch === 'function') {
      maybePromise.catch(() => {});
    }
  } catch {
    teardownOnInvalidation();
  }
}

function resolveAdapter() {
  return getAdapterForUrl(window.location.href, { allowGeneric: true });
}

function reportMeetingStatus() {
  if (!isContextValid()) {
    teardownOnInvalidation();
    return;
  }
  if (!activeAdapter) {
    activeAdapter = resolveAdapter();
  }
  if (!activeAdapter) return;

  const status = activeAdapter.detectActiveMeeting(document, window.location.href);
  const payload = {
    type: 'UMA_MEETING_STATUS',
    platformId: activeAdapter.platformId,
    platformName: activeAdapter.platformName,
    supportTier: activeAdapter.supportTier,
    url: window.location.origin + window.location.pathname,
    ...status
  };

  const signature = JSON.stringify({
    p: payload.platformId,
    i: payload.inMeeting,
    c: payload.captionsAvailable,
    r: payload.reason
  });

  if (signature !== lastReportedSignature) {
    lastReportedSignature = signature;
    safeSendMessage(payload);
  }
}

function startListening() {
  if (!isContextValid()) {
    return { ok: false, error: 'Extension context invalidated; please reload tab' };
  }
  if (isListening) return { ok: true };
  activeAdapter = resolveAdapter();
  if (!activeAdapter) {
    return { ok: false, error: 'Unsupported meeting platform' };
  }

  isListening = true;
  activeAdapter.startObserving(document, (segment) => {
    if (!isListening) return;
    safeSendMessage({
      type: 'UMA_CAPTION_SEGMENT',
      segment
    });
  });

  logger.info('content', 'Caption observer started', { platform: activeAdapter.platformId });
  reportMeetingStatus();
  return { ok: true, platformId: activeAdapter.platformId };
}

function stopListening() {
  isListening = false;
  if (activeAdapter) {
    activeAdapter.stopObserving();
  }
  logger.info('content', 'Caption observer stopped');
  return { ok: true };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || !message.type) return false;

  if (message.type === 'UMA_PING_CONTENT') {
    activeAdapter = resolveAdapter();
    const status = activeAdapter
      ? activeAdapter.detectActiveMeeting(document, window.location.href)
      : { inMeeting: false, captionsAvailable: false, reason: 'No adapter matched' };
    sendResponse({
      ok: true,
      platformId: activeAdapter?.platformId || 'unsupported',
      platformName: activeAdapter?.platformName || 'Unsupported',
      supportTier: activeAdapter?.supportTier || 'none',
      isListening,
      ...status
    });
    return false;
  }

  if (message.type === 'UMA_START_CAPTURE') {
    sendResponse(startListening());
    return false;
  }

  if (message.type === 'UMA_STOP_CAPTURE') {
    sendResponse(stopListening());
    return false;
  }

  return false;
});

// Observe URL / DOM transitions passively so pre-join -> active meeting is detected accurately
activeAdapter = resolveAdapter();
reportMeetingStatus();
statusTimer = setInterval(reportMeetingStatus, 2500);

window.addEventListener('beforeunload', () => {
  stopListening();
  if (statusTimer) clearInterval(statusTimer);
});
