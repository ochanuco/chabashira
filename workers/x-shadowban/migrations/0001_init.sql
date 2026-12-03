-- 見張るアカウント。足したり外したりは行の操作で済ませる
CREATE TABLE targets (
  screen_name TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 1,
  added_at TEXT NOT NULL,
  -- 判定が取れなかったときも次の観測を遅らせるため、試した時刻を残す
  last_attempt_at TEXT
);

-- アカウントごとの前回の観測。flags はアカウントの判定（chatsumi の account）の JSON
CREATE TABLE accounts (
  screen_name TEXT PRIMARY KEY,
  flags TEXT NOT NULL,
  newest_posted_at TEXT,
  observed_at TEXT NOT NULL
);

-- ポストごとの前回の判定。tweet_id は 2^53 を超えるので TEXT で持つ
CREATE TABLE posts (
  screen_name TEXT NOT NULL,
  tweet_id TEXT NOT NULL,
  url TEXT NOT NULL,
  verdict TEXT NOT NULL,
  first_seen_at TEXT NOT NULL,
  changed_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  PRIMARY KEY (screen_name, tweet_id)
);
