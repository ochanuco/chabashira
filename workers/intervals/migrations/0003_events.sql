-- BigQuery の lifelog_mart.events の写し。毎回まるごと入れ替える。row は mart の 1 行の JSON
CREATE TABLE events (
  date TEXT NOT NULL,
  kind TEXT NOT NULL,
  row TEXT NOT NULL,
  PRIMARY KEY (date, kind)
);
