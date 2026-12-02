import { BaseMeetingAdapter } from './baseAdapter.js';
import { PLATFORMS } from '../utils/constants.js';

export class GenericWebAdapter extends BaseMeetingAdapter {
  constructor(options = {}) {
    super({
      platformId: PLATFORMS.GENERIC_WEB.id,
      platformName: PLATFORMS.GENERIC_WEB.name,
      supportTier: PLATFORMS.GENERIC_WEB.supportTier,
      ...options
    });
  }

  matchesUrl(url) {
    try {
      const parsed = new URL(url);
      return parsed.protocol === 'https:';
    } catch {
      return false;
    }
  }

  detectActiveMeeting(doc) {
    if (!doc) {
      return {
        inMeeting: false,
        meetingCode: null,
        captionsAvailable: false,
        reason: 'Generic web page; use Manual Ask or enable experimental ARIA caption detection.'
      };
    }

    const captions = this.extractCaptions(doc);
    return {
      inMeeting: captions.length > 0,
      meetingCode: null,
      captionsAvailable: captions.length > 0,
      reason: captions.length > 0
        ? 'Experimental live caption region detected on this page'
        : 'No caption container detected. Use Manual Ask / Context box for assistance.'
    };
  }

  extractCaptions(doc) {
    if (!doc) return [];
    const nodes = Array.from(
      doc.querySelectorAll(
        '[aria-live="polite"][class*="caption" i], [aria-live="polite"][aria-label*="caption" i], [role="region"][aria-label*="transcript" i]'
      )
    );
    return nodes
      .map((node, idx) => {
        const text = (node.textContent || '').trim();
        return text ? { key: `generic-${idx}`, speaker: 'Participant', text } : null;
      })
      .filter(Boolean);
  }
}
