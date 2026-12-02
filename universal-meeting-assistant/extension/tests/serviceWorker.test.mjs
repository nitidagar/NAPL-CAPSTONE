import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createBackendServer } from '../../scripts/local-backend.mjs';

function createChromeMock(activeTabUrl = 'https://meet.google.com/abc-defg-hij') {
  const storageMap = new Map();
  const listeners = {
    onMessage: [],
    onInstalled: [],
    onActivated: [],
    onUpdated: [],
    onRemoved: []
  };
  const sentTabMessages = [];
  const broadcastMessages = [];

  const chromeMock = {
    storage: {
      local: {
        async get(keys) {
          const out = {};
          for (const k of keys) {
            if (storageMap.has(k)) out[k] = storageMap.get(k);
          }
          return out;
        },
        async set(obj) {
          for (const [k, v] of Object.entries(obj)) {
            storageMap.set(k, v);
          }
        }
      }
    },
    tabs: {
      async query() {
        return [{ id: 101, windowId: 1, url: activeTabUrl }];
      },
      async get(tabId) {
        return { id: tabId, windowId: 1, url: activeTabUrl };
      },
      async sendMessage(tabId, msg) {
        sentTabMessages.push({ tabId, msg });
        if (msg.type === 'UMA_PING_CONTENT') {
          return {
            ok: true,
            inMeeting: true,
            captionsAvailable: true,
            reason: 'Active Google Meet call with Live Captions visible'
          };
        }
        return { ok: true };
      },
      async create() {},
      onActivated: { addListener: (fn) => listeners.onActivated.push(fn) },
      onUpdated: { addListener: (fn) => listeners.onUpdated.push(fn) }
    },
    windows: {
      async create() {
        return { id: 999 };
      },
      async update() {},
      onRemoved: { addListener: (fn) => listeners.onRemoved.push(fn) }
    },
    sidePanel: {
      async setPanelBehavior() {},
      async open() {}
    },
    runtime: {
      getURL: (p) => `chrome-extension://test/${p}`,
      async sendMessage(msg) {
        broadcastMessages.push(msg);
      },
      onInstalled: { addListener: (fn) => listeners.onInstalled.push(fn) },
      onMessage: { addListener: (fn) => listeners.onMessage.push(fn) }
    }
  };

  async function dispatchMessage(message, sender = {}) {
    const handler = listeners.onMessage[0];
    assert.ok(handler, 'serviceWorker must register runtime.onMessage listener');
    return new Promise((resolve) => {
      handler(message, sender, resolve);
    });
  }

  return { chromeMock, dispatchMessage, sentTabMessages, broadcastMessages };
}

test('ServiceWorker end-to-end: consent gate, Google Meet capture, live backend answer, regenerate, dismiss, stop', async () => {
  const server = createBackendServer({ aiProvider: 'demo', searchProvider: 'disabled' });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const backendUrl = `http://127.0.0.1:${port}`;

  const previousChrome = globalThis.chrome;
  const { chromeMock, dispatchMessage, sentTabMessages } = createChromeMock();
  globalThis.chrome = chromeMock;

  try {
    // Dynamic import after setting globalThis.chrome
    await import(`../src/background/serviceWorker.js?t=${Date.now()}`);

    // Configure backend URL
    const saveRes = await dispatchMessage({
      type: 'UMA_SAVE_SETTINGS',
      settings: { backendUrl, enabled: true, detectionMode: 'auto' }
    });
    assert.equal(saveRes.ok, true);

    // 1. Listening blocked before consent
    const blockedRes = await dispatchMessage({ type: 'UMA_START_LISTENING' });
    assert.equal(blockedRes.ok, false);
    assert.equal(blockedRes.error, 'CONSENT_REQUIRED');

    // 2. Grant consent & start listening
    await dispatchMessage({
      type: 'UMA_SAVE_CONSENT',
      consent: { captionsConsented: true, participantNoticeAcknowledged: true }
    });

    const startRes = await dispatchMessage({ type: 'UMA_START_LISTENING' });
    assert.equal(startRes.ok, true);
    assert.ok(sentTabMessages.some((m) => m.msg.type === 'UMA_START_CAPTURE'));

    // 3. Caption segment triggers question detection + backend answer generation
    const capRes = await dispatchMessage({
      type: 'UMA_CAPTION_SEGMENT',
      segment: {
        platform: 'google_meet',
        speaker: 'Alex',
        text: 'How does PostgreSQL indexing work?',
        timestamp: Date.now()
      }
    });
    assert.equal(capRes.detected, true);

    let stateRes = await dispatchMessage({ type: 'UMA_GET_STATE' });
    assert.equal(stateRes.state.cards.length, 1);
    const card = stateRes.state.cards[0];
    assert.equal(card.question, 'How does PostgreSQL indexing work?');
    assert.equal(card.isDemo, true);
    assert.ok(card.answer.includes('PostgreSQL'));

    // 4. Duplicate caption suppressed
    const dupRes = await dispatchMessage({
      type: 'UMA_CAPTION_SEGMENT',
      segment: {
        platform: 'google_meet',
        speaker: 'Alex',
        text: 'How does PostgreSQL indexing work?',
        timestamp: Date.now()
      }
    });
    assert.equal(dupRes.detected, false);

    // 5. Regenerate works
    const regenRes = await dispatchMessage({
      type: 'UMA_REGENERATE_CARD',
      cardId: card.id
    });
    assert.equal(regenRes.ok, true);
    stateRes = await dispatchMessage({ type: 'UMA_GET_STATE' });
    assert.ok(stateRes.state.cards[0].answer.includes('Regenerated'));

    // 6. Dismiss removes card
    await dispatchMessage({ type: 'UMA_DISMISS_CARD', cardId: card.id });
    stateRes = await dispatchMessage({ type: 'UMA_GET_STATE' });
    assert.equal(stateRes.state.cards.length, 0);

    // 7. Stop immediately halts capture
    const stopRes = await dispatchMessage({ type: 'UMA_STOP_ASSISTANT' });
    assert.equal(stopRes.ok, true);
    assert.ok(sentTabMessages.some((m) => m.msg.type === 'UMA_STOP_CAPTURE'));

    const postStopCap = await dispatchMessage({
      type: 'UMA_CAPTION_SEGMENT',
      segment: {
        platform: 'google_meet',
        speaker: 'Alex',
        text: 'What is our release schedule?',
        timestamp: Date.now()
      }
    });
    assert.equal(postStopCap.ignored, 'not_listening');
  } finally {
    globalThis.chrome = previousChrome;
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Content scripts and adapters never inject UI into meeting webpage DOM', () => {
  const files = [
    'extension/src/content/meetingContent.js',
    'extension/src/content/contentRunner.js',
    'extension/src/adapters/baseAdapter.js',
    'extension/src/adapters/googleMeetAdapter.js',
    'extension/src/adapters/zoomWebAdapter.js',
    'extension/src/adapters/teamsWebAdapter.js',
    'extension/src/adapters/genericAdapter.js'
  ];

  for (const rel of files) {
    const code = fs.readFileSync(path.resolve(rel), 'utf8');
    assert.equal(/\bcreateElement\b|\bappendChild\b|\binsertAdjacentHTML\b/.test(code), false, `${rel} must not inject DOM nodes`);
  }
});
