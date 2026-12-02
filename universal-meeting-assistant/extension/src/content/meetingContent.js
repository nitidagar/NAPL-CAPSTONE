// MV3 content script loader: dynamically imports the ES module runner
// without injecting any UI elements into the meeting webpage DOM.
(async () => {
  try {
    const src = chrome.runtime.getURL('src/content/contentRunner.js');
    await import(src);
  } catch (err) {
    console.warn('[UMA] Failed to initialize meeting content runner:', err?.message || err);
  }
})();
