-- BigQuery の home_mart.environment の写し。毎回まるごと入れ替える。row は置き場所ごとの 1 行の JSON（points に 10 分ごとの値）
CREATE TABLE environment (
  area TEXT PRIMARY KEY,
  row TEXT NOT NULL
);
