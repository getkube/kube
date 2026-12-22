-- One live player per account. Commands are scoped to its random playback session.
CREATE TABLE IF NOT EXISTS playback (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  host TEXT NOT NULL, label TEXT NOT NULL, state TEXT NOT NULL,
  queue TEXT NOT NULL, revision TEXT NOT NULL, updated INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS playback_commands (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  host TEXT NOT NULL, command TEXT NOT NULL, created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS playback_inbox ON playback_commands(user_id,host,seq);
CREATE INDEX IF NOT EXISTS playback_expiry ON playback_commands(created);
CREATE INDEX IF NOT EXISTS playback_updated ON playback(updated);
