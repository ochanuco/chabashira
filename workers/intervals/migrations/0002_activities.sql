-- BigQuery の lifelog_mart.activities の写し。毎回まるごと入れ替える。row は mart の 1 行の JSON
CREATE TABLE activities (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  row TEXT NOT NULL
);

CREATE INDEX activities_date ON activities (date);
