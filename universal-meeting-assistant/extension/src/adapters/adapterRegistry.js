import { GoogleMeetAdapter } from './googleMeetAdapter.js';
import { ZoomWebAdapter } from './zoomWebAdapter.js';
import { TeamsWebAdapter } from './teamsWebAdapter.js';
import { GenericWebAdapter } from './genericAdapter.js';
import { PLATFORMS } from '../utils/constants.js';

export function getAdapterForUrl(url, { allowGeneric = false } = {}) {
  const ordered = [
    new GoogleMeetAdapter(),
    new ZoomWebAdapter(),
    new TeamsWebAdapter()
  ];

  for (const adapter of ordered) {
    if (adapter.matchesUrl(url)) {
      return adapter;
    }
  }

  if (allowGeneric) {
    const generic = new GenericWebAdapter();
    if (generic.matchesUrl(url)) {
      return generic;
    }
  }

  return null;
}

export function getPlatformMetadata(url) {
  const adapter = getAdapterForUrl(url, { allowGeneric: false });
  if (!adapter) {
    return PLATFORMS.UNSUPPORTED;
  }
  const entry = Object.values(PLATFORMS).find((p) => p.id === adapter.platformId);
  return entry || PLATFORMS.UNSUPPORTED;
}
