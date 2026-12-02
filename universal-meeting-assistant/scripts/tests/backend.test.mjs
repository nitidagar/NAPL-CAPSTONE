import test from 'node:test';
import assert from 'node:assert/strict';
import { createBackendServer } from '../local-backend.mjs';

async function withTestServer(options, fn) {
  const server = createBackendServer(options);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('Backend API: health, auth, consent enforcement, demo fallback, history privacy, and rate limit', async () => {
  await withTestServer({ aiProvider: 'demo', aiApiKey: '', searchProvider: 'disabled', rateLimitRpm: 15 }, async (baseUrl) => {
    // 1. Health check
    const healthRes = await fetch(`${baseUrl}/api/v1/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.status, 'ok');
    assert.equal(health.aiProvider, 'demo');

    // 2. Unauthenticated call rejected
    const unauth = await fetch(`${baseUrl}/api/v1/settings`);
    assert.equal(unauth.status, 401);

    // 3. Guest auth token issued
    const authRes = await fetch(`${baseUrl}/api/v1/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client: 'test-suite' })
    });
    assert.equal(authRes.status, 200);
    const { token } = await authRes.json();
    assert.ok(token);

    // 4. Session requires explicit consent
    const noConsentSess = await fetch(`${baseUrl}/api/v1/sessions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ platform: 'google_meet', consentGranted: false })
    });
    assert.equal(noConsentSess.status, 400);

    const sessRes = await fetch(`${baseUrl}/api/v1/sessions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ platform: 'google_meet', consentGranted: true, saveHistory: false })
    });
    assert.equal(sessRes.status, 201);
    const sess = await sessRes.json();

    // 5. Missing API key falls back cleanly to clearly labelled Demo Mode
    const genRes = await fetch(`${baseUrl}/api/v1/answers/generate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({
        sessionId: sess.id,
        question: 'How does PostgreSQL indexing work?',
        aiProvider: 'openai',
        answerStyle: 'technical',
        saveHistory: false
      })
    });
    assert.equal(genRes.status, 200);
    const gen = await genRes.json();
    assert.equal(gen.isDemo, true);
    assert.equal(gen.provider, 'demo');
    assert.ok(gen.uncertaintyNote.includes('Fallback'));

    // 6. Regenerate answer works
    const regenRes = await fetch(`${baseUrl}/api/v1/answers/regenerate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({
        sessionId: sess.id,
        question: 'How does PostgreSQL indexing work?',
        previousAnswer: gen.answer,
        aiProvider: 'demo',
        saveHistory: false
      })
    });
    assert.equal(regenRes.status, 200);
    const regen = await regenRes.json();
    assert.ok(regen.answer.includes('Regenerated'));

    // 7. History remains empty when saveHistory is false
    const histEmptyRes = await fetch(`${baseUrl}/api/v1/history`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const histEmpty = await histEmptyRes.json();
    assert.equal(histEmpty.items.length, 0);

    // 8. History records item when user opts in (saveHistory: true)
    await fetch(`${baseUrl}/api/v1/answers/generate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({
        sessionId: sess.id,
        question: 'What is zero trust security?',
        aiProvider: 'demo',
        saveHistory: true
      })
    });
    const histSaved = await (
      await fetch(`${baseUrl}/api/v1/history`, {
        headers: { Authorization: `Bearer ${token}` }
      })
    ).json();
    assert.equal(histSaved.items.length, 1);

    // 9. End session works
    const endRes = await fetch(`${baseUrl}/api/v1/sessions/${sess.id}/end`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(endRes.status, 200);
  });
});

test('Backend API enforces rate limit and input validation', async () => {
  await withTestServer({ rateLimitRpm: 2, searchProvider: 'disabled' }, async (baseUrl) => {
    const r1 = await fetch(`${baseUrl}/api/v1/auth/guest`, { method: 'POST', body: '{}' });
    const { token } = await r1.json();

    const r2 = await fetch(`${baseUrl}/api/v1/answers/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ question: '   ' })
    });
    assert.equal(r2.status, 400);

    const r3 = await fetch(`${baseUrl}/api/v1/health`);
    assert.equal(r3.status, 429);
  });
});
