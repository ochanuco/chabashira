-- BigQuery の lifelog_mart.morning の写し。毎回まるごと入れ替える。row は mart の 1 行の JSON
CREATE TABLE morning (
  date TEXT PRIMARY KEY,
  row TEXT NOT NULL
);

-- 朝の見回りがその日を済ませたか（morning_ready）と、写した時刻（copied_at）
CREATE TABLE state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
