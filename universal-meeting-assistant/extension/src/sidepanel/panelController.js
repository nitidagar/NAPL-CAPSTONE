import { ASSISTANT_STATUS, SCREEN_SHARE_WARNING } from '../utils/constants.js';

export function applyTheme(theme) {
  const root = document.documentElement;
  if (theme === 'dark') {
    root.setAttribute('data-theme', 'dark');
  } else if (theme === 'system') {
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    root.setAttribute('data-theme', prefersDark ? 'dark' : 'light');
  } else {
    root.setAttribute('data-theme', 'light');
  }
}

export function initAssistantPanel({ mode = 'sidepanel' } = {}) {
  const els = {
    platformBadge: document.getElementById('platform-badge'),
    statusBadge: document.getElementById('status-badge'),
    modeBadge: document.getElementById('mode-badge'),
    meetingReason: document.getElementById('meeting-reason'),
    screenShareBanner: document.getElementById('screen-share-banner'),
    consentGate: document.getElementById('consent-gate'),
    consentCaptionsCb: document.getElementById('consent-captions-cb'),
    consentNoticeCb: document.getElementById('consent-notice-cb'),
    consentConfirmBtn: document.getElementById('consent-confirm-btn'),
    errorBanner: document.getElementById('error-banner'),
    startBtn: document.getElementById('start-btn'),
    pauseBtn: document.getElementById('pause-btn'),
    stopBtn: document.getElementById('stop-btn'),
    liveCaptionBox: document.getElementById('live-caption-box'),
    liveCaptionText: document.getElementById('live-caption-text'),
    askCaptionBtn: document.getElementById('ask-caption-btn'),
    popoutBtn: document.getElementById('popout-btn'),
    themeBtn: document.getElementById('theme-btn'),
    settingsBtn: document.getElementById('settings-btn'),
    manualForm: document.getElementById('manual-form'),
    manualInput: document.getElementById('manual-input'),
    manualContext: document.getElementById('manual-context'),
    cardsList: document.getElementById('cards-list'),
    emptyState: document.getElementById('empty-state'),
    clearBtn: document.getElementById('clear-btn')
  };

  if (els.screenShareBanner) {
    els.screenShareBanner.textContent = SCREEN_SHARE_WARNING;
  }

  if (mode === 'window' && els.popoutBtn) {
    els.popoutBtn.classList.add('uma-hidden');
  }

  let currentSettings = null;
  let currentConsent = null;
  let latestCaptionText = '';

  function renderStatusBadge(status) {
    const map = {
      [ASSISTANT_STATUS.LISTENING]: { label: 'Listening', cls: 'uma-badge uma-badge-success', pulse: true },
      [ASSISTANT_STATUS.PROCESSING]: { label: 'Thinking...', cls: 'uma-badge uma-badge-blue', pulse: true },
      [ASSISTANT_STATUS.PAUSED]: { label: 'Paused', cls: 'uma-badge uma-badge-warn', pulse: false },
      [ASSISTANT_STATUS.STOPPED]: { label: 'Stopped', cls: 'uma-badge', pulse: false },
      [ASSISTANT_STATUS.DISABLED]: { label: 'Disabled', cls: 'uma-badge uma-badge-danger', pulse: false },
      [ASSISTANT_STATUS.ERROR]: { label: 'Attention', cls: 'uma-badge uma-badge-danger', pulse: false },
      [ASSISTANT_STATUS.IDLE]: { label: 'Ready', cls: 'uma-badge uma-badge-blue', pulse: false }
    };
    const info = map[status] || map[ASSISTANT_STATUS.IDLE];
    els.statusBadge.className = info.cls;
    els.statusBadge.innerHTML = `<span class="uma-dot ${info.pulse ? 'uma-dot-pulse' : ''}"></span><span>${info.label}</span>`;
  }

  function renderCards(cards) {
    els.cardsList.innerHTML = '';
    if (!cards || cards.length === 0) {
      els.emptyState.classList.remove('uma-hidden');
      return;
    }
    els.emptyState.classList.add('uma-hidden');

    for (const card of cards) {
      const el = document.createElement('div');
      el.className = 'uma-card uma-answer-card';

      const headerRow = document.createElement('div');
      headerRow.className = 'uma-row';

      const meta = document.createElement('div');
      meta.className = 'uma-gap-sm';

      const speakerTag = document.createElement('span');
      speakerTag.className = 'uma-badge uma-badge-blue';
      speakerTag.textContent = card.isFollowUp ? `${card.speaker} (Follow-up)` : card.speaker;
      meta.appendChild(speakerTag);

      if (card.isDemo) {
        const demoTag = document.createElement('span');
        demoTag.className = 'uma-badge uma-badge-warn';
        demoTag.textContent = 'Demo Mode';
        meta.appendChild(demoTag);
      }

      const timeEl = document.createElement('span');
      timeEl.className = 'uma-muted';
      timeEl.textContent = new Date(card.createdAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit'
      });

      headerRow.appendChild(meta);
      headerRow.appendChild(timeEl);

      const qBox = document.createElement('div');
      qBox.className = 'uma-question-box';
      qBox.textContent = card.question;

      const aText = document.createElement('div');
      aText.className = 'uma-answer-text';
      aText.textContent = card.regenerating ? 'Regenerating text answer...' : card.answer;

      el.appendChild(headerRow);
      el.appendChild(qBox);
      el.appendChild(aText);

      if (card.uncertaintyNote) {
        const note = document.createElement('div');
        note.className = 'uma-banner uma-banner-warn';
        note.textContent = card.uncertaintyNote;
        el.appendChild(note);
      }

      if (card.sources && card.sources.length > 0) {
        const srcBox = document.createElement('div');
        srcBox.className = 'uma-sources';
        const title = document.createElement('div');
        title.className = 'uma-muted';
        title.textContent = 'Verified sources:';
        srcBox.appendChild(title);
        for (const s of card.sources) {
          const link = document.createElement('a');
          link.href = s.url;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.textContent = s.title || s.url;
          const wrap = document.createElement('div');
          wrap.appendChild(link);
          srcBox.appendChild(wrap);
        }
        el.appendChild(srcBox);
      }

      const actions = document.createElement('div');
      actions.className = 'uma-gap-sm';

      const copyBtn = document.createElement('button');
      copyBtn.className = 'uma-btn uma-btn-sm uma-btn-primary';
      copyBtn.textContent = 'Copy';
      copyBtn.disabled = card.regenerating;
      copyBtn.addEventListener('click', async () => {
        await navigator.clipboard.writeText(card.answer || '');
        copyBtn.textContent = 'Copied!';
        setTimeout(() => {
          copyBtn.textContent = 'Copy';
        }, 1400);
      });

      const regenBtn = document.createElement('button');
      regenBtn.className = 'uma-btn uma-btn-sm';
      regenBtn.textContent = 'Regenerate';
      regenBtn.disabled = card.regenerating;
      regenBtn.addEventListener('click', () => {
        chrome.runtime.sendMessage({ type: 'UMA_REGENERATE_CARD', cardId: card.id });
      });

      const dismissBtn = document.createElement('button');
      dismissBtn.className = 'uma-btn uma-btn-sm';
      dismissBtn.textContent = 'Dismiss';
      dismissBtn.addEventListener('click', () => {
        chrome.runtime.sendMessage({ type: 'UMA_DISMISS_CARD', cardId: card.id });
      });

      actions.appendChild(copyBtn);
      actions.appendChild(regenBtn);
      actions.appendChild(dismissBtn);
      el.appendChild(actions);

      els.cardsList.appendChild(el);
    }
  }

  function renderState(state, settings, consent) {
    if (settings) {
      currentSettings = settings;
      applyTheme(settings.theme);
    }
    if (consent) {
      currentConsent = consent;
    }

    const needsConsent =
      !currentConsent?.captionsConsented || !currentConsent?.participantNoticeAcknowledged;
    els.consentGate.classList.toggle('uma-hidden', !needsConsent);

    els.platformBadge.textContent = state.platform?.name || 'No Meeting Tab';
    els.platformBadge.className = state.inMeeting
      ? 'uma-badge uma-badge-success'
      : 'uma-badge';

    renderStatusBadge(state.status);

    const modeLabels = {
      live: 'AI Live',
      demo: 'Backend Demo',
      'offline-demo': 'Offline Demo',
      unknown: 'Checking...'
    };
    els.modeBadge.textContent = modeLabels[state.backendMode] || 'Demo';
    els.modeBadge.className =
      state.backendMode === 'live' ? 'uma-badge uma-badge-success' : 'uma-badge uma-badge-warn';

    els.meetingReason.textContent = state.meetingReason || '';

    if (state.lastError) {
      els.errorBanner.textContent = state.lastError;
      els.errorBanner.classList.remove('uma-hidden');
    } else {
      els.errorBanner.classList.add('uma-hidden');
    }

    const isListening = state.status === ASSISTANT_STATUS.LISTENING;
    const isProcessing = state.status === ASSISTANT_STATUS.PROCESSING;
    const isDisabled = !currentSettings?.enabled;

    els.startBtn.disabled = isDisabled || isListening || isProcessing;
    els.pauseBtn.disabled = !isListening && !isProcessing;
    els.stopBtn.disabled =
      state.status === ASSISTANT_STATUS.STOPPED || state.status === ASSISTANT_STATUS.IDLE;

    if (els.liveCaptionBox && els.liveCaptionText) {
      if (state.lastCaption?.text) {
        els.liveCaptionText.textContent = `Heard (${state.lastCaption.speaker}): "${state.lastCaption.text}"`;
        els.liveCaptionBox.classList.remove('uma-hidden');
        latestCaptionText = state.lastCaption.text;
      } else if (isListening) {
        els.liveCaptionText.textContent =
          state.captionsAvailable
            ? 'Captions active — waiting for someone to speak...'
            : 'Listening — turn ON Live Captions (CC) in your meeting window.';
        els.liveCaptionBox.classList.remove('uma-hidden');
        latestCaptionText = '';
      } else {
        els.liveCaptionBox.classList.add('uma-hidden');
        latestCaptionText = '';
      }
      if (els.askCaptionBtn) {
        els.askCaptionBtn.classList.toggle('uma-hidden', !latestCaptionText);
      }
    }

    renderCards(state.cards);
  }

  async function refresh() {
    const res = await chrome.runtime.sendMessage({ type: 'UMA_GET_STATE' });
    if (res && res.ok) {
      renderState(res.state, res.settings, res.consent);
    }
  }

  els.consentConfirmBtn.addEventListener('click', async () => {
    if (!els.consentCaptionsCb.checked || !els.consentNoticeCb.checked) {
      els.errorBanner.textContent =
        'Please confirm both caption processing permission and participant notice awareness.';
      els.errorBanner.classList.remove('uma-hidden');
      return;
    }
    const res = await chrome.runtime.sendMessage({
      type: 'UMA_SAVE_CONSENT',
      consent: {
        captionsConsented: true,
        participantNoticeAcknowledged: true
      }
    });
    if (res?.ok) {
      currentConsent = res.consent;
      await refresh();
    }
  });

  els.startBtn.addEventListener('click', async () => {
    const res = await chrome.runtime.sendMessage({ type: 'UMA_START_LISTENING' });
    if (res && !res.ok && res.error === 'CONSENT_REQUIRED') {
      els.consentGate.classList.remove('uma-hidden');
    }
    await refresh();
  });

  els.pauseBtn.addEventListener('click', async () => {
    await chrome.runtime.sendMessage({ type: 'UMA_PAUSE_LISTENING' });
    await refresh();
  });

  els.stopBtn.addEventListener('click', async () => {
    await chrome.runtime.sendMessage({ type: 'UMA_STOP_ASSISTANT' });
    await refresh();
  });

  if (els.askCaptionBtn) {
    els.askCaptionBtn.addEventListener('click', async () => {
      if (!latestCaptionText) return;
      await chrome.runtime.sendMessage({
        type: 'UMA_MANUAL_ASK',
        question: latestCaptionText
      });
      await refresh();
    });
  }

  els.clearBtn.addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'UMA_CLEAR_CARDS' });
  });

  if (els.popoutBtn) {
    els.popoutBtn.addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'UMA_OPEN_ASSISTANT_WINDOW' });
    });
  }

  els.settingsBtn.addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });

  els.themeBtn.addEventListener('click', async () => {
    const nextTheme = currentSettings?.theme === 'dark' ? 'light' : 'dark';
    const res = await chrome.runtime.sendMessage({
      type: 'UMA_SAVE_SETTINGS',
      settings: { theme: nextTheme }
    });
    if (res?.ok) {
      currentSettings = res.settings;
      applyTheme(nextTheme);
    }
  });

  els.manualForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const question = els.manualInput.value.trim();
    if (!question) return;
    const context = els.manualContext.value.trim();
    els.manualInput.value = '';
    await chrome.runtime.sendMessage({
      type: 'UMA_MANUAL_ASK',
      question,
      context
    });
    await refresh();
  });

  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type === 'UMA_STATE_UPDATED') {
      renderState(message.state, currentSettings, currentConsent);
    }
  });

  refresh();
}
