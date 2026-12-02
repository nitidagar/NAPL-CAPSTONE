import { BaseMeetingAdapter } from './baseAdapter.js';
import { PLATFORMS } from '../utils/constants.js';

export class TeamsWebAdapter extends BaseMeetingAdapter {
  constructor(options = {}) {
    super({
      platformId: PLATFORMS.TEAMS_WEB.id,
      platformName: PLATFORMS.TEAMS_WEB.name,
      supportTier: PLATFORMS.TEAMS_WEB.supportTier,
      ...options
    });
  }

  matchesUrl(url) {
    try {
      const parsed = new URL(url);
      return (
        parsed.hostname === 'teams.microsoft.com' ||
        parsed.hostname === 'teams.live.com'
      );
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
        reason: 'Microsoft Teams Web URL detected'
      };
    }

    const hangupBtn = doc.querySelector(
      'button[data-tid="call-hangup"], #hangup-button, button[aria-label*="Leave" i]'
    );
    const callingStage = doc.querySelector('[data-tid="calling-stage"], [data-tid="call-composite"]');
    const captionNodes = this._findCaptionNodes(doc);
    const inMeeting = Boolean(hangupBtn || callingStage);

    return {
      inMeeting,
      meetingCode: null,
      captionsAvailable: captionNodes.length > 0,
      reason: inMeeting
        ? captionNodes.length > 0
          ? 'Active Teams Web call with Live Captions detected'
          : 'Active Teams Web call detected. Turn on Live Captions or use Manual Ask.'
        : 'Microsoft Teams Web detected; waiting for active call'
    };
  }

  _findCaptionNodes(doc) {
    const selectors = [
      '[data-tid="closed-captions-renderer"] [data-tid="closed-caption-item"]',
      '[data-tid="closed-captions-renderer"]',
      '[data-tid="closed-caption-text"]',
      '[class*="ui-chat__message"][aria-live]'
    ];
    for (const sel of selectors) {
      const found = Array.from(doc.querySelectorAll(sel));
      if (found.length > 0) return found;
    }
    return [];
  }

  extractCaptions(doc) {
    if (!doc) return [];
    const items = Array.from(
      doc.querySelectorAll('[data-tid="closed-captions-renderer"] [data-tid="closed-caption-item"]')
    );
    if (items.length > 0) {
      return items
        .map((item, idx) => {
          const author = (item.querySelector('[data-tid="author"]')?.textContent || '').trim() || 'Participant';
          const text = (item.querySelector('[data-tid="closed-caption-text"]')?.textContent || item.textContent || '').trim();
          return text ? { key: `teams-${idx}-${author}`, speaker: author, text } : null;
        })
        .filter(Boolean);
    }

    const fallback = doc.querySelectorAll('[data-tid="closed-caption-text"], [data-tid="closed-captions-renderer"]');
    return Array.from(fallback)
      .map((node, idx) => {
        const text = (node.textContent || '').trim();
        return text ? { key: `teams-fb-${idx}`, speaker: 'Participant', text } : null;
      })
      .filter(Boolean);
  }
}
