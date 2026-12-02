export const PRODUCT_NAME = 'Universal AI Meeting Assistant';

export const STORAGE_KEYS = {
  SETTINGS: 'uma_settings',
  ONBOARDING_COMPLETED: 'uma_onboarding_completed',
  CONSENT: 'uma_consent',
  AUTH_TOKEN: 'uma_auth_token',
  SESSION_STATE: 'uma_session_state'
};

export const PLATFORMS = {
  GOOGLE_MEET: {
    id: 'google_meet',
    name: 'Google Meet',
    supportTier: 'primary',
    captionHelp: 'Turn on Live Captions (CC) inside Google Meet so the assistant can read permitted captions locally.'
  },
  ZOOM_WEB: {
    id: 'zoom_web',
    name: 'Zoom Web',
    supportTier: 'beta',
    captionHelp: 'Enable Show Captions in Zoom Web if permitted by the host, or type/paste questions in the Manual Ask box.'
  },
  TEAMS_WEB: {
    id: 'teams_web',
    name: 'Microsoft Teams Web',
    supportTier: 'beta',
    captionHelp: 'Turn on Live Captions in Teams Web (More -> Language and speech -> Turn on live captions), or use Manual Ask.'
  },
  GENERIC_WEB: {
    id: 'generic_web',
    name: 'Web Meeting (Generic)',
    supportTier: 'experimental',
    captionHelp: 'Experimental ARIA caption observer. Use the Manual Ask / Context box if your platform does not expose captions.'
  },
  UNSUPPORTED: {
    id: 'unsupported',
    name: 'No Supported Meeting Tab',
    supportTier: 'none',
    captionHelp: 'Open Google Meet, Zoom Web, or Microsoft Teams Web, or use Manual Ask anytime.'
  }
};

export const SETTINGS_VERSION = 2;

export const DEFAULT_SETTINGS = {
  settingsVersion: SETTINGS_VERSION,
  enabled: true,
  backendUrl: 'http://localhost:8080',
  aiProvider: 'auto',
  aiModel: '',
  language: 'en',
  answerLength: 'concise', // concise | balanced | detailed
  answerStyle: 'balanced', // simple | balanced | technical
  detectionMode: 'auto', // auto | manual
  captureMode: 'captions', // captions | audio_opt_in | manual_only
  enableSearch: true,
  saveHistory: false, // Privacy default: never persist transcripts/Q&A unless opted in
  theme: 'light', // light | dark | system
  showParticipantNoticeReminder: true
};

export const DEFAULT_CONSENT = {
  captionsConsented: false,
  audioConsented: false,
  participantNoticeAcknowledged: false,
  consentedAt: null
};

export const ASSISTANT_STATUS = {
  DISABLED: 'disabled',
  IDLE: 'idle',
  LISTENING: 'listening',
  PROCESSING: 'processing',
  PAUSED: 'paused',
  STOPPED: 'stopped',
  ERROR: 'error'
};

export const SCREEN_SHARE_WARNING =
  'Privacy tip: Share only the meeting browser tab or meeting window. Sharing your entire desktop will expose this assistant panel.';
