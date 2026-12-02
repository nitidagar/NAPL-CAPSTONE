import {
  ASSISTANT_STATUS,
  PLATFORMS,
  STORAGE_KEYS
} from '../utils/constants.js';
import {
  getConsent,
  getSettings,
  isOnboardingCompleted,
  saveConsent,
  saveSettings,
  storageGet,
  storageSet
} from '../utils/storage.js';
import { getPlatformMetadata } from '../adapters/adapterRegistry.js';
import { QuestionDetector } from '../services/questionDetector.js';
import { BackendClient, generateOfflineDemoAnswer } from '../services/backendClient.js';
import { logger } from '../utils/logger.js';

const detector = new QuestionDetector();
const backend = new BackendClient();

const state = {
  status: ASSISTANT_STATUS.IDLE,
  activeTabId: null,
  platform: PLATFORMS.UNSUPPORTED,
  inMeeting: false,
  captionsAvailable: false,
  meetingReason: 'Open a supported meeting tab or ask a question manually.',
  backendSessionId: null,
  backendConnected: false,
  backendMode: 'unknown', // demo | live | offline-demo
  lastError: null,
  lastCaption: null,
  cards: [], // { id, question, speaker, isFollowUp, answer, provider, isDemo, sources, uncertaintyNote, createdAt, regenerating }
  assistantWindowId: null
};

async function initBackendClient() {
  const settings = await getSettings();
  backend.setBaseUrl(settings.backendUrl);
  const savedToken = await storageGet(STORAGE_KEYS.AUTH_TOKEN, null);
  if (savedToken) {
    backend.setToken(savedToken);
  }
}

function broadcastState() {
  chrome.runtime
    .sendMessage({
      type: 'UMA_STATE_UPDATED',
      state: getPublicState()
    })
    .catch(() => {});
}

function getPublicState() {
  return {
    status: state.status,
    activeTabId: state.activeTabId,
    platform: state.platform,
    inMeeting: state.inMeeting,
    captionsAvailable: state.captionsAvailable,
    meetingReason: state.meetingReason,
    backendSessionId: state.backendSessionId,
    backendConnected: state.backendConnected,
    backendMode: state.backendMode,
    lastError: state.lastError,
    lastCaption: state.lastCaption,
    cards: state.cards,
    assistantWindowId: state.assistantWindowId
  };
}

async function checkBackendHealth() {
  const settings = await getSettings();
  backend.setBaseUrl(settings.backendUrl);
  try {
    const health = await backend.health();
    state.backendConnected = true;
    state.backendMode = health.aiProvider === 'demo' ? 'demo' : 'live';
    return health;
  } catch {
    state.backendConnected = false;
    state.backendMode = 'offline-demo';
    return null;
  }
}

async function ensureContentScriptAttached(tabId) {
  try {
    return await chrome.tabs.sendMessage(tabId, { type: 'UMA_PING_CONTENT' });
  } catch {
    if (chrome.scripting && chrome.scripting.executeScript) {
      await chrome.scripting.executeScript({
        target: { tabId },
        files: ['src/content/meetingContent.js']
      });
      await new Promise((r) => setTimeout(r, 180));
      return await chrome.tabs.sendMessage(tabId, { type: 'UMA_PING_CONTENT' });
    }
    throw new Error('Content script unavailable');
  }
}

async function refreshActiveTab(tabIdOverride = null) {
  try {
    let tab = null;
    if (tabIdOverride) {
      tab = await chrome.tabs.get(tabIdOverride);
    } else {
      const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      tab = tabs[0] || null;
    }

    // Do not overwrite active meeting tab when user clicks the separate assistant window
    if (tab && tab.windowId === state.assistantWindowId) return;

    // If active tab isn't a supported meeting tab, look for an open meeting tab in Chrome
    if (!tab || !tab.url || getPlatformMetadata(tab.url).id === PLATFORMS.UNSUPPORTED.id) {
      const allTabs = await chrome.tabs.query({});
      const meetingTab = allTabs.find(
        (t) => t.url && getPlatformMetadata(t.url).id !== PLATFORMS.UNSUPPORTED.id
      );
      if (meetingTab) {
        tab = meetingTab;
      }
    }

    if (!tab || !tab.url) return;

    state.activeTabId = tab.id;
    state.platform = getPlatformMetadata(tab.url);

    if (state.platform.id !== PLATFORMS.UNSUPPORTED.id) {
      try {
        const res = await ensureContentScriptAttached(tab.id);
        if (res && res.ok) {
          state.inMeeting = Boolean(res.inMeeting);
          state.captionsAvailable = Boolean(res.captionsAvailable);
          state.meetingReason = res.reason || state.platform.captionHelp;
        }
      } catch {
        state.inMeeting = false;
        state.captionsAvailable = false;
        state.meetingReason =
          'Reload the meeting tab once if you just installed the extension, or use Manual Ask below.';
      }
    } else {
      state.inMeeting = false;
      state.captionsAvailable = false;
      state.meetingReason = PLATFORMS.UNSUPPORTED.captionHelp;
    }

    broadcastState();
  } catch (err) {
    logger.warn('bg', 'Failed to refresh active tab', { err: err?.message });
  }
}

async function startListening() {
  const settings = await getSettings();
  if (!settings.enabled) {
    state.status = ASSISTANT_STATUS.DISABLED;
    state.lastError = 'Assistant is currently disabled. Enable it in the popup or settings.';
    broadcastState();
    return { ok: false, error: state.lastError };
  }

  const consent = await getConsent();
  if (!consent.captionsConsented || !consent.participantNoticeAcknowledged) {
    state.lastError = 'Explicit permission and participant notice confirmation required before listening.';
    broadcastState();
    return { ok: false, error: 'CONSENT_REQUIRED' };
  }

  await refreshActiveTab();
  await checkBackendHealth();

  if (state.backendConnected && !state.backendSessionId) {
    try {
      const session = await backend.startSession({
        platform: state.platform.id,
        saveHistory: settings.saveHistory,
        consentGranted: true
      });
      state.backendSessionId = session.id;
      if (backend.token) {
        await storageSet(STORAGE_KEYS.AUTH_TOKEN, backend.token);
      }
    } catch (err) {
      logger.warn('bg', 'Could not register backend session, continuing cleanly', { err: err.message });
    }
  }

  if (state.activeTabId && state.platform.id !== PLATFORMS.UNSUPPORTED.id) {
    try {
      await ensureContentScriptAttached(state.activeTabId);
      await chrome.tabs.sendMessage(state.activeTabId, { type: 'UMA_START_CAPTURE' });
    } catch (err) {
      logger.warn('bg', 'Content capture unavailable on active tab', { err: err.message });
    }
  }

  state.status = ASSISTANT_STATUS.LISTENING;
  state.lastError = null;
  broadcastState();
  return { ok: true };
}

async function pauseListening() {
  if (state.activeTabId) {
    await chrome.tabs.sendMessage(state.activeTabId, { type: 'UMA_STOP_CAPTURE' }).catch(() => {});
  }
  await stopOffscreenAudio();
  state.status = ASSISTANT_STATUS.PAUSED;
  broadcastState();
  return { ok: true };
}

async function stopAssistant() {
  if (state.activeTabId) {
    await chrome.tabs.sendMessage(state.activeTabId, { type: 'UMA_STOP_CAPTURE' }).catch(() => {});
  }
  await stopOffscreenAudio();

  if (state.backendSessionId && state.backendConnected) {
    await backend.endSession(state.backendSessionId).catch(() => {});
  }
  state.backendSessionId = null;
  detector.reset();
  state.status = ASSISTANT_STATUS.STOPPED;
  state.lastError = null;
  state.lastCaption = null;
  broadcastState();
  return { ok: true };
}

async function stopOffscreenAudio() {
  try {
    if (chrome.offscreen) {
      await chrome.runtime.sendMessage({
        target: 'offscreen',
        type: 'UMA_OFFSCREEN_STOP_AUDIO'
      }).catch(() => {});
    }
  } catch {
    // ignore if offscreen does not exist
  }
}

async function requestAnswerForQuestion(questionPayload, { isManual = false } = {}) {
  const settings = await getSettings();
  if (!settings.enabled) return null;

  const previousStatus = state.status;
  state.status = ASSISTANT_STATUS.PROCESSING;
  state.lastError = null;
  broadcastState();

  const cardId = `qa_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const card = {
    id: cardId,
    question: questionPayload.question,
    speaker: questionPayload.speaker || (isManual ? 'You (Manual)' : 'Participant'),
    isFollowUp: Boolean(questionPayload.isFollowUp),
    answer: 'Generating concise text answer...',
    provider: 'pending',
    isDemo: false,
    sources: [],
    uncertaintyNote: '',
    createdAt: new Date().toISOString(),
    regenerating: true
  };

  state.cards = [card, ...state.cards].slice(0, 15);
  broadcastState();

  try {
    backend.setBaseUrl(settings.backendUrl);
    const result = await backend.generateAnswer({
      sessionId: state.backendSessionId,
      platform: state.platform.id,
      question: questionPayload.question,
      context: questionPayload.context || '',
      previousQuestion: questionPayload.previousQuestion || '',
      language: settings.language,
      answerLength: settings.answerLength,
      answerStyle: settings.answerStyle,
      enableSearch: settings.enableSearch,
      aiProvider: settings.aiProvider,
      aiModel: settings.aiModel,
      saveHistory: settings.saveHistory
    });

    if (backend.token) {
      await storageSet(STORAGE_KEYS.AUTH_TOKEN, backend.token);
    }

    state.backendConnected = true;
    state.backendMode = result.isDemo ? 'demo' : 'live';
    updateCard(cardId, {
      answer: result.answer,
      provider: result.provider,
      isDemo: Boolean(result.isDemo),
      sources: Array.isArray(result.sources) ? result.sources : [],
      uncertaintyNote: result.uncertaintyNote || '',
      regenerating: false
    });
  } catch (err) {
    logger.warn('bg', 'Backend generation failed, using offline demo fallback', { code: err.code });
    state.backendConnected = false;
    state.backendMode = 'offline-demo';
    const fallback = generateOfflineDemoAnswer(questionPayload.question, settings);
    updateCard(cardId, {
      answer: fallback.answer,
      provider: fallback.provider,
      isDemo: true,
      sources: [],
      uncertaintyNote: `${err.message} Showing offline demo placeholder.`,
      regenerating: false
    });
  } finally {
    state.status =
      previousStatus === ASSISTANT_STATUS.LISTENING
        ? ASSISTANT_STATUS.LISTENING
        : ASSISTANT_STATUS.IDLE;
    broadcastState();
  }

  return cardId;
}

function updateCard(cardId, patch) {
  state.cards = state.cards.map((c) => (c.id === cardId ? { ...c, ...patch } : c));
}

async function regenerateCard(cardId) {
  const existing = state.cards.find((c) => c.id === cardId);
  if (!existing) return { ok: false, error: 'Card not found' };

  const settings = await getSettings();
  updateCard(cardId, { regenerating: true });
  broadcastState();

  try {
    backend.setBaseUrl(settings.backendUrl);
    const result = await backend.regenerateAnswer({
      sessionId: state.backendSessionId,
      platform: state.platform.id,
      question: existing.question,
      previousAnswer: existing.answer,
      context: detector.getContextText(),
      language: settings.language,
      answerLength: settings.answerLength,
      answerStyle: settings.answerStyle,
      enableSearch: settings.enableSearch,
      aiProvider: settings.aiProvider,
      aiModel: settings.aiModel
    });

    updateCard(cardId, {
      answer: result.answer,
      provider: result.provider,
      isDemo: Boolean(result.isDemo),
      sources: Array.isArray(result.sources) ? result.sources : [],
      uncertaintyNote: result.uncertaintyNote || '',
      regenerating: false
    });
  } catch (err) {
    const fallback = generateOfflineDemoAnswer(existing.question, settings);
    updateCard(cardId, {
      answer: `${fallback.answer} (Regenerated offline)`,
      provider: fallback.provider,
      isDemo: true,
      uncertaintyNote: err.message,
      regenerating: false
    });
  }

  broadcastState();
  return { ok: true };
}

async function openAssistantWindow() {
  if (state.assistantWindowId) {
    try {
      await chrome.windows.update(state.assistantWindowId, { focused: true });
      return { ok: true, windowId: state.assistantWindowId };
    } catch {
      state.assistantWindowId = null;
    }
  }

  const created = await chrome.windows.create({
    url: chrome.runtime.getURL('src/window/window.html'),
    type: 'popup',
    width: 430,
    height: 700
  });
  state.assistantWindowId = created.id;
  broadcastState();
  return { ok: true, windowId: created.id };
}

chrome.windows.onRemoved.addListener((winId) => {
  if (winId === state.assistantWindowId) {
    state.assistantWindowId = null;
    broadcastState();
  }
});

chrome.tabs.onActivated.addListener(({ tabId }) => {
  refreshActiveTab(tabId);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (tabId === state.activeTabId && (changeInfo.url || changeInfo.status === 'complete')) {
    refreshActiveTab(tabId);
  }
});

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  await initBackendClient();
  if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
    await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});
  }
  const completed = await isOnboardingCompleted();
  if (reason === 'install' && !completed) {
    await chrome.tabs.create({
      url: chrome.runtime.getURL('src/onboarding/onboarding.html')
    });
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.type) return false;

  (async () => {
    await initBackendClient();

    switch (message.type) {
      case 'UMA_GET_STATE': {
        await refreshActiveTab();
        await checkBackendHealth();
        const settings = await getSettings();
        const consent = await getConsent();
        if (!settings.enabled) {
          state.status = ASSISTANT_STATUS.DISABLED;
        }
        sendResponse({
          ok: true,
          state: getPublicState(),
          settings,
          consent
        });
        break;
      }

      case 'UMA_MEETING_STATUS': {
        if (sender.tab && sender.tab.id === state.activeTabId) {
          state.platform = getPlatformMetadata(sender.tab.url);
          state.inMeeting = Boolean(message.inMeeting);
          state.captionsAvailable = Boolean(message.captionsAvailable);
          state.meetingReason = message.reason || state.meetingReason;
          broadcastState();
        }
        sendResponse({ ok: true });
        break;
      }

      case 'UMA_CAPTION_SEGMENT': {
        if (
          state.status !== ASSISTANT_STATUS.LISTENING &&
          state.status !== ASSISTANT_STATUS.PROCESSING
        ) {
          sendResponse({ ok: true, ignored: 'not_listening' });
          break;
        }
        if (message.segment?.text) {
          state.lastCaption = {
            speaker: message.segment.speaker || 'Participant',
            text: message.segment.text,
            timestamp: message.segment.timestamp || Date.now()
          };
          state.captionsAvailable = true;
          broadcastState();
        }
        const settings = await getSettings();
        if (settings.detectionMode === 'manual') {
          detector.addContext(message.segment);
          sendResponse({ ok: true, ignored: 'manual_mode' });
          break;
        }
        const detected = detector.processCaptionSegment(message.segment);
        if (detected) {
          await requestAnswerForQuestion(detected, { isManual: false });
        }
        sendResponse({ ok: true, detected: Boolean(detected) });
        break;
      }

      case 'UMA_MANUAL_ASK': {
        const text = String(message.question || '').trim();
        if (!text) {
          sendResponse({ ok: false, error: 'Please enter a question.' });
          break;
        }
        await requestAnswerForQuestion(
          {
            question: text,
            speaker: 'You (Manual)',
            context: message.context || detector.getContextText(),
            isFollowUp: false
          },
          { isManual: true }
        );
        sendResponse({ ok: true });
        break;
      }

      case 'UMA_START_LISTENING': {
        sendResponse(await startListening());
        break;
      }

      case 'UMA_PAUSE_LISTENING': {
        sendResponse(await pauseListening());
        break;
      }

      case 'UMA_STOP_ASSISTANT': {
        sendResponse(await stopAssistant());
        break;
      }

      case 'UMA_REGENERATE_CARD': {
        sendResponse(await regenerateCard(message.cardId));
        break;
      }

      case 'UMA_DISMISS_CARD': {
        state.cards = state.cards.filter((c) => c.id !== message.cardId);
        broadcastState();
        sendResponse({ ok: true });
        break;
      }

      case 'UMA_CLEAR_CARDS': {
        state.cards = [];
        broadcastState();
        sendResponse({ ok: true });
        break;
      }

      case 'UMA_SAVE_CONSENT': {
        const consent = await saveConsent(message.consent || {});
        state.lastError = null;
        broadcastState();
        sendResponse({ ok: true, consent });
        break;
      }

      case 'UMA_SAVE_SETTINGS': {
        const next = await saveSettings(message.settings || {});
        if (!next.enabled && state.status === ASSISTANT_STATUS.LISTENING) {
          await stopAssistant();
        }
        if (next.enabled && state.status === ASSISTANT_STATUS.DISABLED) {
          state.status = ASSISTANT_STATUS.IDLE;
        }
        backend.setBaseUrl(next.backendUrl);
        await checkBackendHealth();
        if (state.backendConnected) {
          await backend.syncSettings(next).catch(() => {});
        }
        broadcastState();
        sendResponse({ ok: true, settings: next });
        break;
      }

      case 'UMA_OPEN_SIDE_PANEL': {
        if (chrome.sidePanel && state.activeTabId) {
          await chrome.sidePanel.open({ tabId: state.activeTabId }).catch(() => {});
        }
        sendResponse({ ok: true });
        break;
      }

      case 'UMA_OPEN_ASSISTANT_WINDOW': {
        sendResponse(await openAssistantWindow());
        break;
      }

      case 'UMA_TEST_BACKEND': {
        const probe = new BackendClient({
          baseUrl: message.backendUrl || 'http://localhost:8080',
          timeoutMs: 5000
        });
        try {
          const health = await probe.health();
          sendResponse({ ok: true, health });
        } catch (err) {
          sendResponse({ ok: false, error: err.message });
        }
        break;
      }

      default:
        sendResponse({ ok: false, error: 'Unknown message type' });
    }
  })();

  return true;
});
