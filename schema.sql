-- PodCraft D1 Database Schema
-- Version: 1.0

-- 用户表
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  name TEXT,
  avatar_url TEXT,
  plan TEXT DEFAULT 'free',
  credits_used INTEGER DEFAULT 0,
  credits_limit INTEGER DEFAULT 15,
  credits_reset_at TEXT,
  google_id TEXT UNIQUE,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

-- 播客表
CREATE TABLE IF NOT EXISTS podcasts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  source_type TEXT NOT NULL,
  source_url TEXT,
  source_content TEXT,
  script TEXT,
  script_edited INTEGER DEFAULT 0,
  audio_key TEXT,
  audio_url TEXT,
  audio_size INTEGER,
  duration_seconds INTEGER,
  language TEXT DEFAULT 'en',
  host_voice TEXT DEFAULT 'alloy',
  guest_voice TEXT DEFAULT 'nova',
  style TEXT DEFAULT 'casual',
  status TEXT DEFAULT 'draft',
  error_message TEXT,
  progress INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id)
);

-- 用量记录表
CREATE TABLE IF NOT EXISTS usage_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  podcast_id TEXT,
  action TEXT NOT NULL,
  credits_used REAL,
  api_cost REAL,
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (podcast_id) REFERENCES podcasts(id)
);

-- 索引
CREATE INDEX IF NOT EXISTS idx_podcasts_user ON podcasts(user_id);
CREATE INDEX IF NOT EXISTS idx_podcasts_status ON podcasts(status);
CREATE INDEX IF NOT EXISTS idx_usage_user ON usage_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_usage_created ON usage_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_users_google ON users(google_id);
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
