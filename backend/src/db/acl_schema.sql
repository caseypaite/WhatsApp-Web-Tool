-- Create Roles table
CREATE TABLE IF NOT EXISTS roles (
    id SERIAL PRIMARY KEY,
    name VARCHAR(50) UNIQUE NOT NULL,
    description TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Create Users table
CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    email VARCHAR(255) UNIQUE NOT NULL,
    password VARCHAR(255),
    name VARCHAR(255),
    phone_number VARCHAR(20),
    status VARCHAR(50) DEFAULT 'PENDING_VERIFICATION', -- PENDING_VERIFICATION, PENDING_APPROVAL, ACTIVE, INACTIVE
    can_create_polls BOOLEAN DEFAULT false,
    address TEXT,
    country VARCHAR(100),
    state VARCHAR(100),
    district VARCHAR(100),
    pincode VARCHAR(20),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS can_create_polls BOOLEAN DEFAULT false;

-- Create UserRoles association table
CREATE TABLE IF NOT EXISTS user_roles (
    user_id INT REFERENCES users(id) ON DELETE CASCADE,
    role_id INT REFERENCES roles(id) ON DELETE CASCADE,
    PRIMARY KEY (user_id, role_id)
);

-- Create LandingPage content table
CREATE TABLE IF NOT EXISTS landing_page_config (
    id SERIAL PRIMARY KEY,
    hero_text TEXT NOT NULL,
    cta_text VARCHAR(255) NOT NULL,
    image_url TEXT,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Migrations for LandingPage
ALTER TABLE landing_page_config ADD COLUMN IF NOT EXISTS html_content TEXT;
ALTER TABLE landing_page_config ADD COLUMN IF NOT EXISTS contact_form_uuid VARCHAR(100);

-- Create Groups table
CREATE TABLE IF NOT EXISTS groups (
    id SERIAL PRIMARY KEY,
    name VARCHAR(255) UNIQUE NOT NULL,
    description TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Migrations for Groups
ALTER TABLE groups ADD COLUMN IF NOT EXISTS wa_jid VARCHAR(255);
ALTER TABLE groups ADD COLUMN IF NOT EXISTS greetings_enabled BOOLEAN DEFAULT NULL;

-- Create GroupMembers association table
CREATE TABLE IF NOT EXISTS group_members (
    group_id INT REFERENCES groups(id) ON DELETE CASCADE,
    user_id INT REFERENCES users(id) ON DELETE CASCADE,
    role VARCHAR(50) DEFAULT 'MEMBER', -- MEMBER, ADMIN
    joined_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (group_id, user_id)
);

-- Create Message History table
CREATE TABLE IF NOT EXISTS message_history (
    id SERIAL PRIMARY KEY,
    user_id INT REFERENCES users(id) ON DELETE SET NULL,
    phone_number VARCHAR(20) NOT NULL,
    api_key_name VARCHAR(255),
    message TEXT NOT NULL,
    status VARCHAR(50) DEFAULT 'SUCCESS', -- SUCCESS, FAILED
    error_message TEXT,
    sent_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE message_history ADD COLUMN IF NOT EXISTS api_key_name VARCHAR(255);

CREATE TABLE IF NOT EXISTS whatsapp_session_logs (
    id SERIAL PRIMARY KEY,
    session_scope VARCHAR(20) NOT NULL, -- ROOT, USER
    user_id INT REFERENCES users(id) ON DELETE CASCADE,
    event_type VARCHAR(100) NOT NULL,
    status VARCHAR(50) NOT NULL,
    details TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Create OTP table
CREATE TABLE IF NOT EXISTS otp_verification (
    id SERIAL PRIMARY KEY,
    user_id INT REFERENCES users(id) ON DELETE CASCADE,
    phone_number VARCHAR(20),
    code VARCHAR(6) NOT NULL,
    expires_at TIMESTAMP NOT NULL,
    retry_count INT DEFAULT 0,
    status VARCHAR(20) DEFAULT 'PENDING' -- PENDING, VERIFIED, EXPIRED, FAILED
);

-- Create Message Templates table
CREATE TABLE IF NOT EXISTS message_templates (
    id SERIAL PRIMARY KEY,
    name VARCHAR(255) UNIQUE NOT NULL,
    content TEXT NOT NULL,
    media_url TEXT,
    media_type VARCHAR(50), -- image, document, audio
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Create Scheduled Messages table
CREATE TABLE IF NOT EXISTS scheduled_messages (
    id SERIAL PRIMARY KEY,
    targets JSONB NOT NULL, -- [{id, type}]
    message TEXT NOT NULL,
    media_url TEXT,
    media_type VARCHAR(50),
    scheduled_for TIMESTAMP NOT NULL,
    status VARCHAR(20) DEFAULT 'PENDING', -- PENDING, SENT, FAILED, CANCELLED
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Create Auto Responders table
CREATE TABLE IF NOT EXISTS auto_responders (
    id SERIAL PRIMARY KEY,
    keyword VARCHAR(255) UNIQUE NOT NULL,
    response TEXT NOT NULL,
    is_active BOOLEAN DEFAULT true,
    match_type VARCHAR(20) DEFAULT 'EXACT', -- EXACT, CONTAINS
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Create Poll Results table
CREATE TABLE IF NOT EXISTS poll_results (
    id SERIAL PRIMARY KEY,
    poll_id VARCHAR(255) UNIQUE NOT NULL,
    question TEXT NOT NULL,
    options JSONB NOT NULL, -- {option_text: vote_count}
    chat_id VARCHAR(255) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Advanced Poll System
CREATE TABLE IF NOT EXISTS polls (
    id SERIAL PRIMARY KEY,
    creator_id INTEGER REFERENCES users(id),
    group_id INTEGER REFERENCES groups(id), -- Null if public
    type VARCHAR(20) DEFAULT 'GENERAL', -- GENERAL, ELECTION
    access_type VARCHAR(20) DEFAULT 'PUBLIC', -- PUBLIC, CLOSED
    title VARCHAR(255) NOT NULL,
    description TEXT,
    options JSONB, -- For general polls: ["Option A", "Option B"]
    status VARCHAR(20) DEFAULT 'OPEN', -- OPEN, CLOSED, PENDING
    results_published BOOLEAN DEFAULT false,
    background_image_url TEXT,
    wa_jid VARCHAR(255),
    starts_at TIMESTAMP,
    ends_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS system_heartbeat_logs (
    id SERIAL PRIMARY KEY,
    cpu_usage NUMERIC(5,2),
    memory_usage NUMERIC(5,2),
    messages_sent_24h INTEGER,
    pending_approvals INTEGER,
    logged_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS poll_candidates (
    id SERIAL PRIMARY KEY,
    poll_id INTEGER REFERENCES polls(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    photo_url TEXT,
    manifesto TEXT,
    biography TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS poll_votes (
    id SERIAL PRIMARY KEY,
    poll_id INTEGER REFERENCES polls(id) ON DELETE CASCADE,
    phone_number VARCHAR(20) NOT NULL,
    option_selected TEXT, -- For general
    candidate_id INTEGER REFERENCES poll_candidates(id), -- For election
    voter_user_id INTEGER REFERENCES users(id), -- For closed polls tracking
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(poll_id, phone_number)
);

-- Create System Settings table
CREATE TABLE IF NOT EXISTS system_settings (
    key VARCHAR(50) PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Named Messaging-Only API Keys
CREATE TABLE IF NOT EXISTS messaging_api_keys (
    id SERIAL PRIMARY KEY,
    name VARCHAR(255) UNIQUE NOT NULL,
    api_key VARCHAR(255) UNIQUE NOT NULL,
    is_active BOOLEAN DEFAULT true,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- User-owned Messaging-Only API Keys
CREATE TABLE IF NOT EXISTS user_messaging_api_keys (
    id SERIAL PRIMARY KEY,
    user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    api_key VARCHAR(255) UNIQUE NOT NULL,
    is_active BOOLEAN DEFAULT true,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (user_id, name)
);

-- Persisted User WhatsApp Session Metadata
CREATE TABLE IF NOT EXISTS user_whatsapp_sessions (
    user_id INT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    status VARCHAR(50) DEFAULT 'DISCONNECTED',
    qr_code TEXT,
    pairing_code VARCHAR(64),
    phone_number VARCHAR(20),
    wid VARCHAR(255),
    push_name VARCHAR(255),
    is_enabled BOOLEAN DEFAULT false,
    last_error TEXT,
    last_loaded_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- WhatsApp Gatekeeper Logs
CREATE TABLE IF NOT EXISTS group_gatekeeper_logs (
    id SERIAL PRIMARY KEY,
    group_jid VARCHAR(255) NOT NULL,
    participant_id VARCHAR(255) NOT NULL,
    status VARCHAR(50) DEFAULT 'PENDING', -- PENDING, VERIFIED, EXPIRED
    expires_at TIMESTAMP NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- WhatsApp Native Polls Tracking
CREATE TABLE IF NOT EXISTS whatsapp_polls (
    id SERIAL PRIMARY KEY,
    poll_id VARCHAR(255) UNIQUE NOT NULL,
    question TEXT NOT NULL,
    options JSONB NOT NULL,
    target_jid VARCHAR(255) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- AI Responder Blacklist & Interaction Tracking
CREATE TABLE IF NOT EXISTS chat_blacklist (
    id SERIAL PRIMARY KEY,
    phone_number VARCHAR(20) UNIQUE NOT NULL,
    reason TEXT,
    is_auto_blacklisted BOOLEAN DEFAULT false,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS ai_interaction_logs (
    id SERIAL PRIMARY KEY,
    phone_number VARCHAR(20) NOT NULL,
    message TEXT,
    response TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Performance Indexes
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_status ON users(status);
CREATE INDEX IF NOT EXISTS idx_polls_creator ON polls(creator_id);
CREATE INDEX IF NOT EXISTS idx_polls_status ON polls(status);
CREATE INDEX IF NOT EXISTS idx_poll_votes_poll_id ON poll_votes(poll_id);
CREATE INDEX IF NOT EXISTS idx_poll_votes_phone ON poll_votes(phone_number);
CREATE INDEX IF NOT EXISTS idx_message_history_phone ON message_history(phone_number);
CREATE INDEX IF NOT EXISTS idx_message_history_user ON message_history(user_id);
CREATE INDEX IF NOT EXISTS idx_whatsapp_session_logs_scope_created ON whatsapp_session_logs(session_scope, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_whatsapp_session_logs_user_created ON whatsapp_session_logs(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_interaction_logs_phone ON ai_interaction_logs(phone_number);
CREATE INDEX IF NOT EXISTS idx_ai_interaction_logs_created ON ai_interaction_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_messaging_api_keys_key ON messaging_api_keys(api_key);
CREATE INDEX IF NOT EXISTS idx_messaging_api_keys_active ON messaging_api_keys(is_active);
CREATE INDEX IF NOT EXISTS idx_user_messaging_api_keys_user ON user_messaging_api_keys(user_id);
CREATE INDEX IF NOT EXISTS idx_user_messaging_api_keys_key ON user_messaging_api_keys(api_key);
CREATE INDEX IF NOT EXISTS idx_user_messaging_api_keys_active ON user_messaging_api_keys(is_active);
CREATE INDEX IF NOT EXISTS idx_user_whatsapp_sessions_enabled ON user_whatsapp_sessions(is_enabled);

-- Channel Webhooks (root WhatsApp account, or a user-linked session when session_user_id is set)
CREATE TABLE IF NOT EXISTS channel_webhooks (
    id SERIAL PRIMARY KEY,
    channel_id VARCHAR(100) NOT NULL,
    channel_name VARCHAR(255),
    url TEXT NOT NULL,
    signing_secret VARCHAR(100) NOT NULL,
    authorization_header TEXT,
    is_enabled BOOLEAN NOT NULL DEFAULT true,
    last_server_id BIGINT NOT NULL DEFAULT 0, -- newest post already delivered
    revision INT NOT NULL DEFAULT 1,          -- bumped on every configuration change
    delivered_count INT NOT NULL DEFAULT 0,
    consecutive_failures INT NOT NULL DEFAULT 0,
    next_attempt_at TIMESTAMPTZ,
    last_delivered_at TIMESTAMPTZ,
    last_error TEXT,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE channel_webhooks ADD COLUMN IF NOT EXISTS session_user_id INT REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE channel_webhooks DROP CONSTRAINT IF EXISTS channel_webhooks_channel_id_url_key;
CREATE UNIQUE INDEX IF NOT EXISTS idx_channel_webhooks_unique
    ON channel_webhooks (COALESCE(session_user_id, 0), channel_id, url);

-- Group Webhooks (root WhatsApp account, or a user-linked session when session_user_id is set)
CREATE TABLE IF NOT EXISTS group_webhooks (
    id SERIAL PRIMARY KEY,
    group_id VARCHAR(100) NOT NULL,
    group_name VARCHAR(255),
    session_user_id INT REFERENCES users(id) ON DELETE CASCADE,
    url TEXT NOT NULL,
    signing_secret VARCHAR(100) NOT NULL,
    authorization_header TEXT,
    is_enabled BOOLEAN NOT NULL DEFAULT true,
    revision INT NOT NULL DEFAULT 1,          -- bumped on every configuration change
    delivered_count INT NOT NULL DEFAULT 0,
    consecutive_failures INT NOT NULL DEFAULT 0,
    next_attempt_at TIMESTAMPTZ,
    last_delivered_at TIMESTAMPTZ,
    last_error TEXT,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_group_webhooks_unique
    ON group_webhooks (COALESCE(session_user_id, 0), group_id, url);

-- Messages waiting to be accepted by a group webhook; rows are deleted on delivery
CREATE TABLE IF NOT EXISTS group_webhook_queue (
    id BIGSERIAL PRIMARY KEY,
    webhook_id INT NOT NULL REFERENCES group_webhooks(id) ON DELETE CASCADE,
    message_id VARCHAR(255) NOT NULL,
    message JSONB NOT NULL,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (webhook_id, message_id)
);

-- Contact Forms Feature
CREATE TABLE IF NOT EXISTS contact_forms (
    id SERIAL PRIMARY KEY,
    uuid VARCHAR(100) UNIQUE NOT NULL,
    user_id INT REFERENCES users(id) ON DELETE CASCADE,
    title VARCHAR(255) NOT NULL,
    description TEXT,
    target_phone VARCHAR(50) NOT NULL,
    fields JSONB DEFAULT '[]'::jsonb,
    is_active BOOLEAN DEFAULT true,
    otp_enabled BOOLEAN DEFAULT true,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS contact_form_submissions (
    id SERIAL PRIMARY KEY,
    form_id INT REFERENCES contact_forms(id) ON DELETE CASCADE,
    data JSONB NOT NULL,
    submitted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_contact_forms_uuid ON contact_forms(uuid);
CREATE INDEX IF NOT EXISTS idx_contact_forms_user ON contact_forms(user_id);

-- Migration for Contact Forms OTP Verification
ALTER TABLE contact_forms ADD COLUMN IF NOT EXISTS otp_enabled BOOLEAN DEFAULT true;
ALTER TABLE contact_forms ALTER COLUMN otp_enabled SET DEFAULT true;
