-- Migration 002: Query and retention indexes

CREATE INDEX IF NOT EXISTS idx_meeting_sessions_user_started
    ON meeting_sessions (user_id, started_at DESC);

CREATE INDEX IF NOT EXISTS idx_questions_session_hash
    ON questions (session_id, normalized_hash);

CREATE INDEX IF NOT EXISTS idx_suggested_answers_question
    ON suggested_answers (question_id, created_at DESC);
