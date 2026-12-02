let activeStream = null;
let speechRecognition = null;

function stopAudioPipeline() {
  if (speechRecognition) {
    try {
      speechRecognition.stop();
    } catch {
      // ignore stop errors
    }
    speechRecognition = null;
  }
  if (activeStream) {
    activeStream.getTracks().forEach((track) => track.stop());
    activeStream = null;
  }
}

async function startAudioPipeline({ streamId, language = 'en-US' }) {
  stopAudioPipeline();

  if (!streamId) {
    throw new Error('Missing tabCapture streamId');
  }

  // Acquire the permitted tab audio stream without muting local playback
  activeStream = await navigator.mediaDevices.getUserMedia({
    audio: {
      mandatory: {
        chromeMediaSource: 'tab',
        chromeMediaSourceId: streamId
      }
    },
    video: false
  });

  // Route audio back to destination so user still hears meeting participants
  const audioCtx = new AudioContext();
  const source = audioCtx.createMediaStreamSource(activeStream);
  source.connect(audioCtx.destination);

  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    chrome.runtime.sendMessage({
      type: 'UMA_AUDIO_STATUS',
      status: 'unavailable',
      message:
        'Browser speech recognition is unavailable in this Chrome profile. Falling back to live captions or Manual Ask.'
    }).catch(() => {});
    return;
  }

  speechRecognition = new SpeechRecognition();
  speechRecognition.continuous = true;
  speechRecognition.interimResults = false;
  speechRecognition.lang = language;

  speechRecognition.onresult = (event) => {
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i];
      if (result.isFinal) {
        const text = (result[0]?.transcript || '').trim();
        if (text) {
          chrome.runtime.sendMessage({
            type: 'UMA_CAPTION_SEGMENT',
            segment: {
              platform: 'audio_tab_capture',
              speaker: 'Meeting Audio',
              text,
              timestamp: Date.now()
            }
          }).catch(() => {});
        }
      }
    }
  };

  speechRecognition.onerror = (err) => {
    chrome.runtime.sendMessage({
      type: 'UMA_AUDIO_STATUS',
      status: 'error',
      message: `Audio transcription notice: ${err?.error || 'unknown error'}`
    }).catch(() => {});
  };

  speechRecognition.start();
  chrome.runtime.sendMessage({
    type: 'UMA_AUDIO_STATUS',
    status: 'listening',
    message: 'Permitted tab audio processing active'
  }).catch(() => {});
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || message.target !== 'offscreen') return false;

  if (message.type === 'UMA_OFFSCREEN_START_AUDIO') {
    startAudioPipeline(message)
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message.type === 'UMA_OFFSCREEN_STOP_AUDIO') {
    stopAudioPipeline();
    sendResponse({ ok: true });
    return false;
  }

  return false;
});
