import { BaseMeetingAdapter } from './baseAdapter.js';
import { PLATFORMS } from '../utils/constants.js';

const MEET_CODE_REGEX = /\/([a-z]{3}-[a-z]{4}-[a-z]{3})(?:[/?#]|$)/i;

const UI_NOISE_PATTERNS = [
  /^(live )?captions? (are )?(on|off|turned on|turned off)$/i,
  /^(english|spanish|french|german|hindi)(\s*\(.*\))?$/i,
  /^(font size|font color|open caption settings|caption settings|settings|close|format_size)$/i,
  /^(you )?(turned|switched) (on|off) (live )?captions?$/i,
  /^mic(rophone)? (is )?(on|off|muted|unmuted)$/i,
  /^camera (is )?(on|off)$/i,
  /^arrow_downward|jump to bottom$/i
];

function isUiNoise(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return true;
  return UI_NOISE_PATTERNS.some((re) => re.test(clean));
}

function extractCleanText(node) {
  if (!node) return '';
  if (typeof node.cloneNode === 'function') {
    const clone = node.cloneNode(true);
    if (typeof clone.querySelectorAll === 'function') {
      clone
        .querySelectorAll('button, [role="button"], select, option, svg, [aria-hidden="true"], .google-material-icons, .material-icons')
        .forEach((el) => el.remove());
    }
    return (clone.textContent || '').replace(/\s+/g, ' ').trim();
  }
  return (node.textContent || '').replace(/\s+/g, ' ').trim();
}

export class GoogleMeetAdapter extends BaseMeetingAdapter {
  constructor(options = {}) {
    super({
      platformId: PLATFORMS.GOOGLE_MEET.id,
      platformName: PLATFORMS.GOOGLE_MEET.name,
      supportTier: PLATFORMS.GOOGLE_MEET.supportTier,
      ...options
    });
  }

  matchesUrl(url) {
    try {
      const parsed = new URL(url);
      return parsed.hostname === 'meet.google.com';
    } catch {
      return false;
    }
  }

  detectActiveMeeting(doc, url = '') {
    const match = String(url).match(MEET_CODE_REGEX);
    const meetingCode = match ? match[1].toLowerCase() : null;

    if (!doc) {
      return {
        inMeeting: Boolean(meetingCode),
        meetingCode,
        captionsAvailable: false,
        reason: meetingCode ? 'Meeting URL detected' : 'Waiting for active Google Meet room'
      };
    }

    const leaveButton = doc.querySelector(
      '[aria-label*="Leave call" i], [data-tooltip*="Leave call" i], button[jsname="CQylAd"]'
    );
    const captionToggle = doc.querySelector(
      '[aria-label*="captions" i], [data-tooltip*="captions" i]'
    );
    const captionContainers = this._findCaptionContainers(doc);

    const inMeeting = Boolean(leaveButton || (meetingCode && captionToggle));
    const captionsAvailable = captionContainers.length > 0;

    let reason = 'Not currently inside an active Google Meet call';
    if (inMeeting && captionsAvailable) {
      reason = 'Active Google Meet call with Live Captions visible';
    } else if (inMeeting) {
      reason = 'Active Google Meet call detected. Turn on Live Captions (CC) or use Manual Ask.';
    } else if (meetingCode) {
      reason = 'Google Meet pre-join screen detected';
    }

    return {
      inMeeting,
      meetingCode,
      captionsAvailable,
      reason
    };
  }

  _findCaptionContainers(doc) {
    const selectors = [
      '[role="region"][aria-label*="Caption" i]',
      '[aria-label*="Captions" i]',
      '[aria-live="polite"][aria-label*="Caption" i]',
      '.a4cQT',
      '.iOzk7',
      '[jsname="dsyhDe"]'
    ];
    for (const selector of selectors) {
      const nodes = Array.from(doc.querySelectorAll(selector)).filter((node) => {
        // Ignore the CC toggle button itself
        const tag = (node.tagName || '').toUpperCase();
        const role = node.getAttribute ? node.getAttribute('role') : '';
        return tag !== 'BUTTON' && role !== 'button';
      });
      if (nodes.length > 0) return nodes;
    }
    return [];
  }

  extractCaptions(doc) {
    if (!doc) return [];
    const results = [];

    // Strategy 1: Known structured Google Meet caption blocks
    const blockSelectors = ['.TBMuR', '.nMzkBD', '[jsname="tgaKEf"]', '.bh44bd'];
    for (const blockSelector of blockSelectors) {
      const blocks = Array.from(doc.querySelectorAll(blockSelector));
      if (blocks.length === 0) continue;

      blocks.forEach((block, idx) => {
        const speakerEl = block.querySelector('.zs7s8d, .NWpY1d, .KcIKyf, [data-sender-name]');
        const textEl = block.querySelector('.CNusmb, .ygicle, .VbkSUe') || block;

        const speaker = (speakerEl?.textContent || '').trim() || 'Participant';
        let text = extractCleanText(textEl);
        if (speakerEl && textEl === block && speaker && text.startsWith(speaker)) {
          text = text.slice(speaker.length).trim();
        }

        if (text && !isUiNoise(text)) {
          results.push({
            key: `gmeet-block-${idx}-${speaker}`,
            speaker,
            text
          });
        }
      });

      if (results.length > 0) return results;
    }

    // Strategy 2: Resilient ARIA region extraction (handles rotated Meet CSS class names)
    const containers = this._findCaptionContainers(doc);
    containers.forEach((container, cIdx) => {
      const childBlocks = container.children ? Array.from(container.children) : [];
      if (childBlocks.length > 0) {
        let addedFromChildren = 0;
        childBlocks.forEach((child, bIdx) => {
          const text = extractCleanText(child);
          if (text && !isUiNoise(text)) {
            results.push({
              key: `gmeet-aria-${cIdx}-${bIdx}`,
              speaker: 'Participant',
              text
            });
            addedFromChildren++;
          }
        });
        if (addedFromChildren > 0) return;
      }

      const fallbackText = extractCleanText(container);
      if (fallbackText && !isUiNoise(fallbackText)) {
        results.push({
          key: `gmeet-region-${cIdx}`,
          speaker: 'Participant',
          text: fallbackText
        });
      }
    });

    if (results.length > 0) return results;

    // Strategy 3: Any active aria-live="polite" container with multi-word speech
    const liveNodes = Array.from(doc.querySelectorAll('[aria-live="polite"], [aria-live="assertive"]'));
    liveNodes.forEach((node, idx) => {
      const text = extractCleanText(node);
      if (text && !isUiNoise(text) && text.split(/\s+/).length >= 3) {
        results.push({
          key: `gmeet-live-${idx}`,
          speaker: 'Participant',
          text
        });
      }
    });

    return results;
  }
}
