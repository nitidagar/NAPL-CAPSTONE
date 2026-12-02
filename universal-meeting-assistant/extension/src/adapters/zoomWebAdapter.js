import { BaseMeetingAdapter } from './baseAdapter.js';
import { PLATFORMS } from '../utils/constants.js';

export class ZoomWebAdapter extends BaseMeetingAdapter {
  constructor(options = {}) {
    super({
      platformId: PLATFORMS.ZOOM_WEB.id,
      platformName: PLATFORMS.ZOOM_WEB.name,
      supportTier: PLATFORMS.ZOOM_WEB.supportTier,
      ...options
    });
  }

  matchesUrl(url) {
    try {
      const parsed = new URL(url);
      return parsed.hostname === 'zoom.us' || parsed.hostname.endsWith('.zoom.us');
    } catch {
      return false;
    }
  }

  detectActiveMeeting(doc, url = '') {
    const isWebClientUrl = /\/wc\/|\/j\//i.test(String(url));
    if (!doc) {
      return {
        inMeeting: isWebClientUrl,
        meetingCode: null,
        captionsAvailable: false,
        reason: 'Zoom Web URL detected'
      };
    }

    const leaveBtn = doc.querySelector(
      'button[aria-label*="Leave" i], .leave-meeting-options__btn, #wc-footer, .meeting-client'
    );
    const captionNodes = this._findCaptionNodes(doc);
    const inMeeting = Boolean(leaveBtn);

    return {
      inMeeting,
      meetingCode: null,
      captionsAvailable: captionNodes.length > 0,
      reason: inMeeting
        ? captionNodes.length > 0
          ? 'Active Zoom Web meeting with captions detected'
          : 'Active Zoom Web meeting detected. Enable Show Captions (if permitted by host) or use Manual Ask.'
        : 'Zoom Web page detected; waiting for active meeting session'
    };
  }

  _findCaptionNodes(doc) {
    const selectors = [
      '#live-transcription-subtitle',
      '.live-transcription-subtitle__box',
      '[class*="closed-caption" i]',
      '[class*="caption-container" i]',
      '[aria-live="polite"][class*="transcript" i]'
    ];
    for (const sel of selectors) {
      const found = Array.from(doc.querySelectorAll(sel));
      if (found.length > 0) return found;
    }
    return [];
  }

  extractCaptions(doc) {
    if (!doc) return [];
    const nodes = this._findCaptionNodes(doc);
    return nodes
      .map((node, idx) => {
        const speakerEl = node.querySelector('[class*="speaker" i], [class*="name" i]');
        const speaker = (speakerEl?.textContent || '').trim() || 'Participant';
        let text = (node.textContent || '').trim();
        if (speakerEl && speaker && text.startsWith(speaker)) {
          text = text.slice(speaker.length).replace(/^[:\s-]+/, '').trim();
        }
        return text ? { key: `zoom-${idx}-${speaker}`, speaker, text } : null;
      })
      .filter(Boolean);
  }
}
