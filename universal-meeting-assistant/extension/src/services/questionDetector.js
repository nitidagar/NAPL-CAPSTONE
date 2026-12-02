const FILLER_PATTERNS = [
  /^(hi|hey|hello|good morning|good afternoon|good evening)\b/i,
  /^how are you( doing)?\??$/i,
  /^(can|could) you hear me\??$/i,
  /^(can|could) you see (my |the )?screen\??$/i,
  /^(am i|are we) audible\??$/i,
  /^is my (mic|audio|video|screen) (working|on|visible)\??$/i,
  /^(are you there|you there|still there)\??$/i,
  /^(okay|ok|alright|right|makes sense|sounds good|got it|you know)\??$/i
];

const LEADING_FILLER_PREFIX =
  /^(?:(?:so|well|hey|hi|okay|ok|alright|actually|basically|um|uh|like|quick question|one question|question)\s*[,:]?\s+)+/i;

const INTERROGATIVE_START =
  /^(what|why|how|when|where|who|whom|whose|which|can|could|would|should|will|shall|do|does|did|is|are|was|were|have|has|had|may|might)\b/i;

const REQUEST_QUESTION_START =
  /^(please\s+)?(explain|describe|clarify|tell us|tell me|walk us through|walk me through|help me understand|compare|summarize|define)\b/i;

const EMBEDDED_QUESTION =
  /\b(?:can you tell me|could you tell me|tell me|explain|i wanted to ask|wondering|do you know)\s+((?:what|why|how|when|where|who|which|if|whether)\b.+)$/i;

const FOLLOW_UP_PATTERN =
  /^(what about|how about|and what|and how|and why|why is that|why does that|could you elaborate|can you elaborate|can you give an example|what happens if|in that case|does that mean)\b/i;

export function normalizeText(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function jaccardSimilarity(a, b) {
  const tokensA = new Set(normalizeText(a).split(' ').filter(Boolean));
  const tokensB = new Set(normalizeText(b).split(' ').filter(Boolean));
  if (tokensA.size === 0 && tokensB.size === 0) return 1;
  if (tokensA.size === 0 || tokensB.size === 0) return 0;

  let intersection = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) intersection++;
  }
  const union = tokensA.size + tokensB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function isFillerUtterance(sentence) {
  const trimmed = String(sentence || '').trim();
  if (!trimmed || trimmed.length < 6) return true;
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
  if (wordCount < 3) return true;
  return FILLER_PATTERNS.some((re) => re.test(trimmed));
}

export function stripLeadingFiller(sentence) {
  return String(sentence || '').trim().replace(LEADING_FILLER_PREFIX, '').trim();
}

export function isQuestionSentence(sentence) {
  const raw = String(sentence || '').trim();
  if (isFillerUtterance(raw)) return false;

  if (raw.endsWith('?')) {
    return true;
  }

  const stripped = stripLeadingFiller(raw);
  if (!stripped || isFillerUtterance(stripped)) return false;

  const words = stripped.split(/\s+/).length;
  if (INTERROGATIVE_START.test(stripped) && words >= 3) {
    return true;
  }
  if (REQUEST_QUESTION_START.test(stripped) && words >= 3) {
    return true;
  }
  if (EMBEDDED_QUESTION.test(stripped)) {
    return true;
  }
  return false;
}

export function isFollowUpQuestion(sentence) {
  return FOLLOW_UP_PATTERN.test(stripLeadingFiller(sentence));
}

export function splitSentences(text) {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(?<=[.?!])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export class QuestionDetector {
  constructor(options = {}) {
    this.similarityThreshold = options.similarityThreshold ?? 0.8;
    this.dedupeWindowMs = options.dedupeWindowMs ?? 10 * 60 * 1000;
    this.maxRecentQuestions = options.maxRecentQuestions ?? 40;
    this.maxContextEntries = options.maxContextEntries ?? 12;
    this.recentQuestions = [];
    this.contextBuffer = [];
    this.lastQuestion = null;
  }

  addContext(segment) {
    if (!segment || !segment.text) return;
    const text = segment.text.trim();
    if (!text) return;
    this.contextBuffer.push({
      speaker: segment.speaker || 'Participant',
      text,
      timestamp: segment.timestamp || Date.now()
    });
    if (this.contextBuffer.length > this.maxContextEntries) {
      this.contextBuffer.shift();
    }
  }

  getContextText() {
    return this.contextBuffer
      .map((entry) => `${entry.speaker}: ${entry.text}`)
      .join('\n');
  }

  isDuplicate(questionText, now = Date.now()) {
    const normalized = normalizeText(questionText);
    if (!normalized) return true;

    this.recentQuestions = this.recentQuestions.filter(
      (item) => now - item.timestamp <= this.dedupeWindowMs
    );

    for (const item of this.recentQuestions) {
      if (item.normalized === normalized) return true;
      if (jaccardSimilarity(item.normalized, normalized) >= this.similarityThreshold) {
        return true;
      }
    }
    return false;
  }

  recordQuestion(questionText, now = Date.now()) {
    const normalized = normalizeText(questionText);
    this.recentQuestions.push({
      raw: questionText,
      normalized,
      timestamp: now
    });
    if (this.recentQuestions.length > this.maxRecentQuestions) {
      this.recentQuestions.shift();
    }
    this.lastQuestion = questionText;
  }

  processCaptionSegment(segment, now = Date.now()) {
    if (!segment || !segment.text) return null;

    this.addContext(segment);

    const sentences = splitSentences(segment.text);
    const candidates = sentences.filter((s) => isQuestionSentence(s));
    if (candidates.length === 0) return null;

    const rawQuestion = stripLeadingFiller(candidates[candidates.length - 1]);
    const cleanQuestion = rawQuestion.endsWith('?') ? rawQuestion : `${rawQuestion}?`;

    if (this.isDuplicate(cleanQuestion, now)) {
      return null;
    }

    const followUp = isFollowUpQuestion(cleanQuestion);
    const previousQuestion = followUp ? this.lastQuestion : null;

    this.recordQuestion(cleanQuestion, now);

    return {
      question: cleanQuestion,
      speaker: segment.speaker || 'Participant',
      isFollowUp: followUp,
      previousQuestion,
      context: this.getContextText(),
      detectedAt: new Date(now).toISOString()
    };
  }

  reset() {
    this.recentQuestions = [];
    this.contextBuffer = [];
    this.lastQuestion = null;
  }
}
