-- CutCraft orders database (Cloudflare D1 / SQLite)

CREATE TABLE orders (
  id               TEXT PRIMARY KEY,                 -- uuid
  reference        TEXT NOT NULL UNIQUE,             -- shown to the customer, e.g. CC-7K3M9Q
  idempotency_key  TEXT NOT NULL UNIQUE,             -- from the browser; makes retries safe
  request_hash     TEXT NOT NULL,                    -- detects a reused key with a different body
  plan             TEXT NOT NULL CHECK (plan IN ('standard','premium','ultra','custom')),
  quantity         INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 20),
  unit_price_cents INTEGER,                          -- NULL for custom quotes
  total_cents      INTEGER,                          -- computed on the server, never trusted from the client
  currency         TEXT NOT NULL DEFAULT 'USD',
  email            TEXT NOT NULL,
  whatsapp         TEXT,                             -- E.164, optional
  footage_url      TEXT,
  notes            TEXT,
  status           TEXT NOT NULL DEFAULT 'new'
                   CHECK (status IN ('new','accepted','in_progress','delivered','cancelled')),
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  ip_hash          TEXT,                             -- salted hash, cleared after 30 days
  user_agent       TEXT                              -- cleared after 30 days
);
CREATE INDEX orders_created_at ON orders (created_at DESC);
CREATE INDEX orders_status     ON orders (status, created_at DESC);
CREATE INDEX orders_whatsapp   ON orders (whatsapp, created_at DESC);
CREATE INDEX orders_ip_recent  ON orders (ip_hash, created_at);

CREATE TABLE status_events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id    TEXT NOT NULL REFERENCES orders (id),
  from_status TEXT,
  to_status   TEXT NOT NULL,
  actor       TEXT NOT NULL,                         -- 'system', 'telegram:<user id>'
  created_at  TEXT NOT NULL
);
CREATE INDEX status_events_order ON status_events (order_id, id);

-- Every message in or out of Telegram / WhatsApp. Outbound rows double as the retry queue.
CREATE TABLE messages (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id        TEXT REFERENCES orders (id),
  channel         TEXT NOT NULL CHECK (channel IN ('telegram','whatsapp')),
  direction       TEXT NOT NULL CHECK (direction IN ('in','out')),
  kind            TEXT NOT NULL,                     -- owner_new_order, customer_confirmation, status_update, reply, alert, ...
  peer            TEXT,                              -- chat id or phone number
  body            TEXT,
  payload         TEXT,                              -- JSON for templates / forwarded messages
  status          TEXT NOT NULL,                     -- pending, sending, sent, delivered, read, failed, dead, received
  attempts        INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TEXT,
  last_error      TEXT,
  external_id     TEXT,                              -- Telegram message_id / update_id, WhatsApp wamid
  created_at      TEXT NOT NULL,
  sent_at         TEXT
);
CREATE INDEX messages_due     ON messages (direction, status, next_attempt_at);
CREATE INDEX messages_order   ON messages (order_id, id);
CREATE INDEX messages_lookup  ON messages (channel, external_id);
-- Inbound webhooks are retried by Telegram/Meta; this makes processing them idempotent.
CREATE UNIQUE INDEX messages_inbound_once ON messages (channel, external_id)
  WHERE direction = 'in' AND external_id IS NOT NULL;
