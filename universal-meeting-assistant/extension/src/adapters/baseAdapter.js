export class BaseMeetingAdapter {
  constructor({ platformId, platformName, supportTier = 'experimental', stabilizeMs = 900, maxWaitMs = 2200 } = {}) {
    this.platformId = platformId;
    this.platformName = platformName;
    this.supportTier = supportTier;
    this.stabilizeMs = stabilizeMs;
    this.maxWaitMs = maxWaitMs;
    this._observer = null;
    this._pollTimer = null;
    this._pendingEntries = new Map();
    this._lastEmittedByKey = new Map();
    this._emittedHashes = new Map();
  }

  matchesUrl(_url) {
    return false;
  }

  detectActiveMeeting(_doc, _url) {
    return {
      inMeeting: false,
      meetingCode: null,
      captionsAvailable: false,
      reason: 'Not implemented'
    };
  }

  extractCaptions(_doc) {
    return [];
  }

  _buildKey(entry, index) {
    return entry.key || `${entry.speaker || 'Participant'}::${index}`;
  }

  _extractDelta(key, fullText) {
    const prev = this._lastEmittedByKey.get(key) || '';
    if (!prev) return fullText;
    if (fullText === prev) return '';
    if (fullText.startsWith(prev)) {
      return fullText.slice(prev.length).trim();
    }
    // Handle rolling caption window where oldest words scroll off the front
    const prevWords = prev.split(/\s+/);
    const currWords = fullText.split(/\s+/);
    for (let overlap = Math.min(prevWords.length, currWords.length); overlap >= 3; overlap--) {
      const suffix = prevWords.slice(-overlap).join(' ');
      const prefix = currWords.slice(0, overlap).join(' ');
      if (suffix.toLowerCase() === prefix.toLowerCase()) {
        return currWords.slice(overlap).join(' ').trim();
      }
    }
    return fullText;
  }

  _flushEntry(key, onSegment) {
    const item = this._pendingEntries.get(key);
    if (!item) return;
    if (item.timer) clearTimeout(item.timer);
    if (item.maxTimer) clearTimeout(item.maxTimer);
    this._pendingEntries.delete(key);

    const cleanFull = item.text.replace(/\s+/g, ' ').trim();
    if (!cleanFull) return;

    const deltaText = this._extractDelta(key, cleanFull);
    this._lastEmittedByKey.set(key, cleanFull);
    if (this._lastEmittedByKey.size > 100) {
      const oldest = this._lastEmittedByKey.keys().next().value;
      this._lastEmittedByKey.delete(oldest);
    }

    if (!deltaText) return;

    const signature = `${item.speaker}::${deltaText.toLowerCase()}`;
    const lastSeen = this._emittedHashes.get(signature);
    const now = Date.now();
    if (lastSeen && now - lastSeen < 15000) {
      return;
    }

    this._emittedHashes.set(signature, now);
    if (this._emittedHashes.size > 100) {
      const oldestKey = this._emittedHashes.keys().next().value;
      this._emittedHashes.delete(oldestKey);
    }

    onSegment({
      platform: this.platformId,
      speaker: item.speaker || 'Participant',
      text: deltaText,
      timestamp: now
    });
  }

  processSnapshot(doc, onSegment) {
    const entries = this.extractCaptions(doc);
    const activeKeys = new Set();

    entries.forEach((entry, index) => {
      const text = String(entry.text || '').replace(/\s+/g, ' ').trim();
      if (!text) return;
      const key = this._buildKey(entry, index);
      activeKeys.add(key);

      if (this._lastEmittedByKey.get(key) === text && !this._pendingEntries.has(key)) {
        return;
      }

      const existing = this._pendingEntries.get(key);
      if (existing && existing.text === text) {
        return;
      }
      if (existing && existing.timer) {
        clearTimeout(existing.timer);
      }

      const endsSentence = /[.?!]$/.test(text);
      const delay = endsSentence ? Math.min(400, this.stabilizeMs) : this.stabilizeMs;

      const timer = setTimeout(() => {
        this._flushEntry(key, onSegment);
      }, delay);

      // Keep existing maxTimer so continuous speech flushes periodically instead of starving
      const maxTimer =
        existing?.maxTimer ||
        setTimeout(() => {
          this._flushEntry(key, onSegment);
        }, this.maxWaitMs);

      this._pendingEntries.set(key, {
        speaker: entry.speaker || 'Participant',
        text,
        timer,
        maxTimer
      });
    });

    // If a caption line disappeared from DOM because speaker moved on, flush it immediately
    for (const key of Array.from(this._pendingEntries.keys())) {
      if (!activeKeys.has(key)) {
        this._flushEntry(key, onSegment);
      }
    }
  }

  startObserving(doc, onSegment) {
    this.stopObserving();
    if (!doc) return;

    const root = doc.body || doc.documentElement;
    if (typeof MutationObserver !== 'undefined' && root) {
      this._observer = new MutationObserver(() => {
        this.processSnapshot(doc, onSegment);
      });
      this._observer.observe(root, {
        childList: true,
        subtree: true,
        characterData: true
      });
    }

    // Light backup poll in case virtualized caption updates miss characterData
    this._pollTimer = setInterval(() => {
      this.processSnapshot(doc, onSegment);
    }, 900);

    this.processSnapshot(doc, onSegment);
  }

  stopObserving() {
    if (this._observer) {
      this._observer.disconnect();
      this._observer = null;
    }
    if (this._pollTimer) {
      clearInterval(this._pollTimer);
      this._pollTimer = null;
    }
    for (const item of this._pendingEntries.values()) {
      if (item.timer) clearTimeout(item.timer);
      if (item.maxTimer) clearTimeout(item.maxTimer);
    }
    this._pendingEntries.clear();
    this._lastEmittedByKey.clear();
  }
}
