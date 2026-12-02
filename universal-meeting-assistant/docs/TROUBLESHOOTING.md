# Troubleshooting Guide

## 1. "Backend unavailable / Offline Demo" shown in the Side Panel
- Make sure the local backend is running:
  ```powershell
  cd C:\Users\thaku\.gemini\antigravity\scratch\universal-meeting-assistant
  npm run dev:backend
  ```
- Open **Settings** in the extension and click **Test Backend Connection** against `http://localhost:8080`.
- Even while offline, the extension safely displays clearly labelled `[Demo Mode - Offline]` responses for manual or detected questions.

## 2. Google Meet is open, but no questions are detected automatically
- Make sure **Live Captions (CC)** are turned ON inside Google Meet.
- Make sure you clicked **Start Listening** in the Side Panel and confirmed the two consent checkboxes.
- If you installed or reloaded the extension while Google Meet was already open, refresh the Google Meet tab once so the content script attaches.
- Conversational small talk (e.g., *"Can you hear me?"*, *"How are you?"*) is intentionally ignored.

## 3. Zoom Web or Microsoft Teams Web captions are not appearing
- Hosts can disable closed captions in Zoom/Teams. If captions are unavailable on your call, use the **Ask Manually / Caption Fallback** box directly inside the Side Panel.

## 4. Duplicate questions or rapid updates
- The extension debounces partial live captions and suppresses repeated/near-identical questions within a 10-minute window.
- If you want a fresh take on an existing card, click **Regenerate**.

## 5. Side Panel did not open
- Open it from the toolbar popup button **Open Assistant Side Panel**, or click **Open Separate Assistant Window** to use a standalone browser window.
