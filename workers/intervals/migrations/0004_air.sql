-- BigQuery の home_mart.air の写し。毎回まるごと入れ替える。row は置き場所ごとの 1 行の JSON（points に 10 分ごとの値）
CREATE TABLE air (
  area TEXT PRIMARY KEY,
  row TEXT NOT NULL
);
