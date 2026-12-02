import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  QuestionDetector,
  isFillerUtterance,
  isQuestionSentence,
  jaccardSimilarity
} from '../src/services/questionDetector.js';
import {
  BackendClient,
  BackendError,
  generateOfflineDemoAnswer
} from '../src/services/backendClient.js';
import { getAdapterForUrl } from '../src/adapters/adapterRegistry.js';
import { GoogleMeetAdapter } from '../src/adapters/googleMeetAdapter.js';
import { ZoomWebAdapter } from '../src/adapters/zoomWebAdapter.js';
import { TeamsWebAdapter } from '../src/adapters/teamsWebAdapter.js';
import { sanitizeForLog } from '../src/utils/logger.js';
import { getConsent, getSettings, saveConsent, saveSettings, storageSet } from '../src/utils/storage.js';
import { STORAGE_KEYS } from '../src/utils/constants.js';

function makeMockDocument(selectorMap) {
  return {
    querySelector(selector) {
      const list = this.querySelectorAll(selector);
      return list[0] || null;
    },
    querySelectorAll(selector) {
      const parts = selector.split(',').map((s) => s.trim());
      for (const part of parts) {
        if (selectorMap[part]) return selectorMap[part];
      }
      return [];
    }
  };
}

test('manifest.json is valid MV3 and references existing files/icons', () => {
  const extRoot = path.resolve('extension');
  const manifest = JSON.parse(fs.readFileSync(path.join(extRoot, 'manifest.json'), 'utf8'));

  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.permissions.includes('sidePanel'));
  assert.ok(!manifest.permissions.includes('tts'), 'Must never speak answers aloud');
  assert.ok(fs.existsSync(path.join(extRoot, manifest.background.service_worker)));
  assert.ok(fs.existsSync(path.join(extRoot, manifest.side_panel.default_path)));
  assert.ok(fs.existsSync(path.join(extRoot, manifest.action.default_popup)));
  assert.ok(fs.existsSync(path.join(extRoot, manifest.options_page)));

  for (const iconPath of Object.values(manifest.icons)) {
    assert.ok(fs.existsSync(path.join(extRoot, iconPath)), `Missing icon: ${iconPath}`);
  }
});

test('QuestionDetector detects questions, filters filler, links follow-ups, and deduplicates', () => {
  const detector = new QuestionDetector({ similarityThreshold: 0.78 });

  assert.equal(isFillerUtterance('Can you hear me?'), true);
  assert.equal(isFillerUtterance('How are you?'), true);
  assert.equal(isQuestionSentence('What is our database indexing strategy?'), true);
  assert.equal(isQuestionSentence('Can you explain how PostgreSQL handles MVCC'), true);

  // Filler ignored
  assert.equal(
    detector.processCaptionSegment({ speaker: 'Alice', text: 'Can you hear me?' }, 1000),
    null
  );

  // Real question extracted
  const first = detector.processCaptionSegment(
    { speaker: 'Alice', text: 'Let us review caching. How does Redis eviction work?' },
    2000
  );
  assert.ok(first);
  assert.equal(first.question, 'How does Redis eviction work?');
  assert.equal(first.speaker, 'Alice');
  assert.equal(first.isFollowUp, false);

  // Duplicate / near-duplicate suppressed
  const dup = detector.processCaptionSegment(
    { speaker: 'Alice', text: 'How does Redis eviction work' },
    3000
  );
  assert.equal(dup, null);

  // Follow-up detected with previousQuestion reference
  const followUp = detector.processCaptionSegment(
    { speaker: 'Bob', text: 'What about memory fragmentation in that case?' },
    4000
  );
  assert.ok(followUp);
  assert.equal(followUp.isFollowUp, true);
  assert.equal(followUp.previousQuestion, 'How does Redis eviction work?');
  assert.ok(followUp.context.includes('Alice:'));
  assert.ok(jaccardSimilarity('how does redis work', 'how does redis work') === 1);
});

test('GoogleMeetAdapter detects active call and extracts structured captions', () => {
  const adapter = getAdapterForUrl('https://meet.google.com/abc-defg-hij');
  assert.ok(adapter instanceof GoogleMeetAdapter);

  const mockDoc = makeMockDocument({
    '[aria-label*="Leave call" i]': [{ textContent: 'Leave call' }],
    '.a4cQT': [{ textContent: 'Alice How do we scale Postgres?' }],
    '.TBMuR': [
      {
        querySelector(sel) {
          if (sel.includes('.zs7s8d')) return { textContent: 'Alice' };
          if (sel.includes('.CNusmb')) return { textContent: 'How do we scale Postgres?' };
          return null;
        }
      }
    ]
  });

  const status = adapter.detectActiveMeeting(mockDoc, 'https://meet.google.com/abc-defg-hij');
  assert.equal(status.inMeeting, true);
  assert.equal(status.meetingCode, 'abc-defg-hij');
  assert.equal(status.captionsAvailable, true);

  const captions = adapter.extractCaptions(mockDoc);
  assert.equal(captions.length, 1);
  assert.equal(captions[0].speaker, 'Alice');
  assert.equal(captions[0].text, 'How do we scale Postgres?');
});

test('ZoomWebAdapter and TeamsWebAdapter match URLs and extract captions cleanly', () => {
  const zoom = getAdapterForUrl('https://app.zoom.us/wc/12345/join');
  assert.ok(zoom instanceof ZoomWebAdapter);
  const zoomDoc = makeMockDocument({
    'button[aria-label*="Leave" i]': [{ textContent: 'Leave' }],
    '#live-transcription-subtitle': [
      {
        textContent: 'Sam: What is our Q3 target?',
        querySelector: () => ({ textContent: 'Sam' })
      }
    ]
  });
  assert.equal(zoom.detectActiveMeeting(zoomDoc, 'https://app.zoom.us/wc/12345/join').inMeeting, true);
  assert.equal(zoom.extractCaptions(zoomDoc)[0].text, 'What is our Q3 target?');

  const teams = getAdapterForUrl('https://teams.microsoft.com/v2/');
  assert.ok(teams instanceof TeamsWebAdapter);
  const teamsDoc = makeMockDocument({
    'button[data-tid="call-hangup"]': [{ textContent: 'Leave' }],
    '[data-tid="closed-captions-renderer"] [data-tid="closed-caption-item"]': [
      {
        querySelector(sel) {
          if (sel === '[data-tid="author"]') return { textContent: 'Priya' };
          if (sel === '[data-tid="closed-caption-text"]') return { textContent: 'Can we deploy on Friday?' };
          return null;
        }
      }
    ]
  });
  assert.equal(teams.detectActiveMeeting(teamsDoc).inMeeting, true);
  assert.equal(teams.extractCaptions(teamsDoc)[0].speaker, 'Priya');
  assert.equal(teams.extractCaptions(teamsDoc)[0].text, 'Can we deploy on Friday?');
});

test('Storage preferences, enable/disable toggle, consent, and log sanitization work', async () => {
  await saveSettings({ enabled: false, answerStyle: 'technical' });
  let s = await getSettings();
  assert.equal(s.enabled, false);
  assert.equal(s.answerStyle, 'technical');

  await saveSettings({ enabled: true, backendUrl: 'AQ.not-a-url-api-key' });
  s = await getSettings();
  assert.equal(s.enabled, true);
  assert.equal(s.backendUrl, 'http://localhost:8080');

  // Legacy v1 storage migration repairs invalid URL and upgrades 'demo' -> 'auto'
  await storageSet(STORAGE_KEYS.SETTINGS, {
    enabled: true,
    backendUrl: 'AQ.old-pasted-key',
    aiProvider: 'demo'
  });
  s = await getSettings();
  assert.equal(s.backendUrl, 'http://localhost:8080');
  assert.equal(s.aiProvider, 'auto');
  assert.equal(s.settingsVersion, 2);

  await saveConsent({ captionsConsented: true, participantNoticeAcknowledged: true });
  const c = await getConsent();
  assert.equal(c.captionsConsented, true);
  assert.ok(c.consentedAt);

  const sanitized = sanitizeForLog({
    platform: 'google_meet',
    question: 'Secret meeting question',
    transcript: 'Private discussion',
    token: 'jwt-secret'
  });
  assert.equal(sanitized.platform, 'google_meet');
  assert.equal(sanitized.question, '[REDACTED]');
  assert.equal(sanitized.transcript, '[REDACTED]');
  assert.equal(sanitized.token, '[REDACTED]');
});

test('BackendClient handles network errors, timeouts, and offline demo fallback', async () => {
  const failingClient = new BackendClient({
    baseUrl: 'http://127.0.0.1:59999',
    fetchImpl: async () => {
      throw new Error('ECONNREFUSED');
    }
  });

  await assert.rejects(
    () => failingClient.health(),
    (err) => err instanceof BackendError && err.code === 'NETWORK_UNAVAILABLE'
  );

  const demo = generateOfflineDemoAnswer('How does Postgres indexing work?', {
    answerStyle: 'technical'
  });
  assert.equal(demo.isDemo, true);
  assert.ok(demo.answer.includes('EXPLAIN ANALYZE'));
});

test('BackendClient automatically refreshes expired 401 token and retries', async () => {
  let calls = 0;
  const client = new BackendClient({
    baseUrl: 'http://localhost:8080',
    token: 'expired-token',
    fetchImpl: async (url, init) => {
      calls++;
      if (url.endsWith('/api/v1/auth/guest')) {
        return new Response(JSON.stringify({ token: 'fresh-token' }), { status: 200 });
      }
      if (init.headers.Authorization === 'Bearer expired-token') {
        return new Response(JSON.stringify({ error: 'invalid or expired token' }), { status: 401 });
      }
      if (init.headers.Authorization === 'Bearer fresh-token') {
        return new Response(JSON.stringify({ answer: 'Live answer', isDemo: false }), { status: 200 });
      }
      return new Response('{}', { status: 500 });
    }
  });

  const result = await client.generateAnswer({ question: 'Are we connected?' });
  assert.equal(result.answer, 'Live answer');
  assert.equal(client.token, 'fresh-token');
  assert.equal(calls, 3);
});

test('QuestionDetector handles 3-word spoken questions without question mark and leading filler', () => {
  const detector = new QuestionDetector();
  const q1 = detector.processCaptionSegment({ speaker: 'You', text: 'So what is AI' }, 1000);
  assert.ok(q1);
  assert.equal(q1.question, 'what is AI?');
});

test('GoogleMeetAdapter Strategy 2 extracts captions from ARIA region and ignores UI buttons', () => {
  const adapter = new GoogleMeetAdapter();
  const mockDoc = makeMockDocument({
    '[role="region"][aria-label*="Caption" i]': [
      {
        tagName: 'DIV',
        getAttribute: () => 'region',
        children: [
          { textContent: 'what is machine learning' },
          { textContent: 'Captions are on' }
        ]
      }
    ]
  });

  const captions = adapter.extractCaptions(mockDoc);
  assert.equal(captions.length, 1);
  assert.equal(captions[0].text, 'what is machine learning');
});
