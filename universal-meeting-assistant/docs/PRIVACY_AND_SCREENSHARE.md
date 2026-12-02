# Privacy, Security & Screen-Sharing Architecture

## Privacy Guarantees
1. **No Hidden Recording:** Caption observation only runs after you confirm consent, acknowledge participant notice responsibilities, and click **Start Listening**.
2. **No Raw Audio Stored:** Raw meeting audio is never persisted by the extension or backend.
3. **No Transcript Archiving by Default:** Context is held briefly in memory to support follow-up questions and cleared when you click **Stop**.
4. **Opt-In History Only:** Q&A history is saved only if you enable **Save Session Q&A History** in Settings.
5. **Log Redaction:** Extension and backend loggers exclude transcript text, questions, answers, and auth tokens.

## Screen-Sharing Behaviour
- **Chrome Side Panel:** Lives outside the meeting tab's webpage DOM. Sharing the **meeting tab** in Google Meet/Zoom/Teams shares only the tab content, not the Side Panel.
- **Separate Assistant Window:** Lives in its own browser popup window. Sharing only the **meeting browser window** excludes the separate assistant window.
- **Entire Screen Sharing Warning:** If you share your **entire desktop**, anything visible on your monitor—including the Side Panel or Separate Assistant Window—will be visible to viewers.
