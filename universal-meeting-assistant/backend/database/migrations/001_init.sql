-- Migration 001: Initial schema for Universal AI Meeting Assistant
-- Privacy-by-design: raw audio and full meeting transcripts are NOT stored.
-- Questions and suggested answers are persisted only when save_history is explicitly opted in.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    external_client_id TEXT UNIQUE NOT NULL,
    email TEXT UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_preferences (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    ai_provider TEXT NOT NULL DEFAULT 'demo',
    ai_model TEXT NOT NULL DEFAULT '',
    language TEXT NOT NULL DEFAULT 'en',
    answer_length TEXT NOT NULL DEFAULT 'concise',
    answer_style TEXT NOT NULL DEFAULT 'balanced',
    detection_mode TEXT NOT NULL DEFAULT 'auto',
    enable_search BOOLEAN NOT NULL DEFAULT TRUE,
    save_history BOOLEAN NOT NULL DEFAULT FALSE,
    theme TEXT NOT NULL DEFAULT 'light',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS meeting_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    platform TEXT NOT NULL,
    consent_granted BOOLEAN NOT NULL DEFAULT FALSE,
    save_history BOOLEAN NOT NULL DEFAULT FALSE,
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ended_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS session_settings (
    session_id UUID PRIMARY KEY REFERENCES meeting_sessions(id) ON DELETE CASCADE,
    language TEXT NOT NULL DEFAULT 'en',
    answer_length TEXT NOT NULL DEFAULT 'concise',
    answer_style TEXT NOT NULL DEFAULT 'balanced',
    enable_search BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS questions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id UUID NOT NULL REFERENCES meeting_sessions(id) ON DELETE CASCADE,
    speaker_label TEXT NOT NULL DEFAULT 'Participant',
    question_text TEXT NOT NULL,
    normalized_hash TEXT NOT NULL,
    is_follow_up BOOLEAN NOT NULL DEFAULT FALSE,
    detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS suggested_answers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    question_id UUID NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
    answer_text TEXT NOT NULL,
    provider TEXT NOT NULL,
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    uncertainty_note TEXT NOT NULL DEFAULT '',
    sources_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
