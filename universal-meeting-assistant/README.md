# Universal AI Meeting Assistant

A private, permission-based Chrome Extension (Manifest V3) + Go & Node.js backend that detects questions during online meetings and displays concise **text-only** suggested answers in a separate Chrome Side Panel or standalone assistant window.

---

## Key Capabilities & Privacy Principles

- **Separate UI (Screen-Sharing Friendly):** Answers render only inside Chrome's Side Panel or a separate browser popup window—never injected into the meeting webpage and never posted to meeting chat.
- **Text-Only Output:** Never speaks answers aloud.
- **Explicit Consent & Immediate Controls:** Requires explicit user permission and participant notice acknowledgement before capturing captions; includes immediate **Pause** and **Stop** controls.
- **Privacy by Default:** Raw audio and full transcripts are not saved by default. Q&A history is only stored when you explicitly opt in inside Settings.
- **Demo Mode Included:** Works out-of-the-box without paid API keys, clearly labelled as **Demo Mode** whenever live LLM keys are not configured.

---

## Supported Meeting Platforms

1. **Google Meet** (`https://meet.google.com/*`) — Primary integration (active call detection + live caption observer + Manual Ask fallback).
2. **Zoom Web** (`https://*.zoom.us/*`) — Beta integration (Zoom Web closed caption observer + Manual Ask fallback when host disables captions).
3. **Microsoft Teams Web** (`https://teams.microsoft.com/*`, `https://teams.live.com/*`) — Beta integration (Teams live captions observer + Manual Ask fallback).
4. **Other Browser Platforms** — Experimental ARIA caption observer + universal **Manual Ask / Context** box.

---

## Project Structure

```text
universal-meeting-assistant/
├── extension/                  # Chrome Extension (Manifest V3 - load unpacked directly)
│   ├── manifest.json
│   ├── assets/                 # PNG icons (16, 32, 48, 128)
│   ├── src/
│   │   ├── adapters/           # Google Meet, Zoom Web, Teams Web, Generic adapters
│   │   ├── background/         # MV3 service worker
│   │   ├── content/            # Read-only caption observer content script
│   │   ├── offscreen/          # Opt-in tab audio capture pipeline
│   │   ├── onboarding/         # Welcome & explicit consent flow
│   │   ├── popup/              # Chrome toolbar popup
│   │   ├── services/           # Question detector & backend REST client
│   │   ├── settings/           # Preferences & privacy controls
│   │   ├── sidepanel/          # Chrome Side Panel UI + shared controller
│   │   ├── utils/              # Theme CSS, storage helpers, privacy-safe logger
│   │   └── window/             # Optional separate assistant window
│   └── tests/                  # Automated extension & adapter unit tests
├── backend/                    # Go Modular Monolith Backend + PostgreSQL Migrations
│   ├── cmd/server/             # Go HTTP server entry point
│   ├── database/migrations/    # PostgreSQL SQL migrations (001_init.sql, 002_indexes.sql)
│   ├── internal/               # auth, users, meetings, transcription, questions, answers, providers, search, api
│   └── tests/                  # Go unit & httptest API suite
├── clojure/                    # Optional Clojure AI workflow rules module
├── fsharp/                     # Optional F# validation rules module
├── docs/                       # Privacy, screen-sharing, and troubleshooting guides
├── scripts/                    # Runnable local Node.js backend + icon generator + API tests
├── .env.example
└── package.json
```

---

## Quick Start (Beginner-Friendly Guide)

### Step 1: Configure Environment (Optional for Demo Mode)

Copy `.env.example` to `.env` if you want to customize settings or add a real AI API key:

- Keep `AI_PROVIDER=demo` for free local testing (no API key required).
- To use a live AI provider, set `AI_PROVIDER` to `openai`, `gemini`, or `anthropic` and set `AI_API_KEY`.

### Step 2: Start the Local Backend Server

Using Node.js (already installed on this system, zero extra packages required):

```powershell
cd C:\Users\thaku\.gemini\antigravity\scratch\universal-meeting-assistant
npm run dev:backend
```

You should see:
`Universal AI Meeting Assistant local backend listening on http://127.0.0.1:8080 (AI_PROVIDER=demo)`

*(If you have Go 1.22+ and PostgreSQL installed, you can alternatively run the Go backend from `backend/` with `go run ./cmd/server` after applying `backend/database/migrations/001_init.sql` and `002_indexes.sql`.)*

### Step 3: Load the Chrome Extension

1. Open Google Chrome and go to `chrome://extensions`.
2. Turn ON **Developer mode** (top-right toggle).
3. Click **Load unpacked**.
4. Select the `extension` folder inside `C:\Users\thaku\.gemini\antigravity\scratch\universal-meeting-assistant\extension`.
5. The **Onboarding** tab will open automatically:
   - Read the permission & participant notice summary.
   - Check both consent boxes and click **Save & Finish Setup**.
6. Pin the extension icon in Chrome's toolbar for easy access.

### Step 4: Test on Google Meet

1. Open `https://meet.google.com` and join a meeting (or start a solo test meeting).
2. Click the **CC (Turn on captions)** button inside Google Meet.
3. Click the **Universal AI Meeting Assistant** toolbar icon and choose **Open Assistant Side Panel** (or **Open Separate Assistant Window**).
4. Click **Start Listening**.
5. Ask a question out loud (e.g., *"How does PostgreSQL indexing work?"*) or type one in **Ask Manually / Caption Fallback**.
6. View the text-only suggested answer in the panel, then test **Copy**, **Regenerate**, **Dismiss**, **Pause**, and **Stop**.

---

## Screen-Sharing Safety Rules

- **Safe:** Share **only the Google Meet / Zoom / Teams browser tab** or **only the meeting browser window** while keeping the assistant in the separate Side Panel or separate Assistant Window.
- **Unsafe:** Sharing your **Entire Screen / Desktop** will show any separate assistant window on your screen to other participants.
- This extension never bypasses screen-sharing permissions and never claims invisibility from OS screen recorders or monitoring software.

See [docs/PRIVACY_AND_SCREENSHARE.md](docs/PRIVACY_AND_SCREENSHARE.md) and [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) for details.
