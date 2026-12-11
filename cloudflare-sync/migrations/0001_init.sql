-- One row per family, keyed by SHA-256("hoot-family:" || family_code).
-- The code itself is never stored. State JSON lives in chunk rows because
-- D1 caps a row/string at 2,000,000 bytes.
CREATE TABLE IF NOT EXISTS family_state (
  family_key TEXT PRIMARY KEY,
  rev        INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  chunks     INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS family_state_chunks (
  family_key TEXT NOT NULL,
  idx        INTEGER NOT NULL,
  body       TEXT NOT NULL,
  PRIMARY KEY (family_key, idx)
);

-- Photos as D1 blobs (Grok/CoS ruling 2026-12-11: no R2). Bytes are chunked
-- across rows because D1 caps a row at 2,000,000 bytes. Little Learners uses
-- the same D1-blob pattern on Dawid's account.
CREATE TABLE IF NOT EXISTS family_photos (
  family_key   TEXT NOT NULL,
  name         TEXT NOT NULL,
  content_type TEXT NOT NULL DEFAULT 'image/jpeg',
  size         INTEGER NOT NULL,
  chunks       INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (family_key, name)
);
CREATE TABLE IF NOT EXISTS family_photo_chunks (
  family_key TEXT NOT NULL,
  name       TEXT NOT NULL,
  idx        INTEGER NOT NULL,
  data       BLOB NOT NULL,
  PRIMARY KEY (family_key, name, idx)
);
