// lifelog_mart.morning: 朝の体調の 1 日 1 行。今日の値と、直近 7 日の平均、今日を含まない 28 日の平均と標準偏差。
// RANGE で日付の幅を取るので、記録の抜けた日があっても 7 日は 7 日のまま。
// 睡眠は HA の値を正本にし、HA の記録が無い日（取り始める前の日）は intervals.icu の値で埋める。
// CTL・ATL・体重は intervals.icu のその日の値をそのまま置く（平均は取らない）
const metrics = ["hrv", "resting_hr", "sleep_secs"] as const;

export const buildMorningMart = `
CREATE OR REPLACE TABLE lifelog_mart.morning AS
WITH days AS (
  SELECT
    date,
    w.hrv,
    w.resting_hr,
    COALESCE(s.sleep_secs, w.sleep_secs) AS sleep_secs,
    s.sleep_start,
    s.sleep_end,
    w.ctl,
    w.atl,
    w.weight
  FROM lifelog_stg.wellness AS w
  FULL OUTER JOIN lifelog_stg.sleep AS s USING (date)
)
SELECT
  date,
  ${metrics.join(",\n  ")},
  sleep_start,
  sleep_end,
  ctl,
  atl,
  weight,
  ${metrics
		.map((m) => `AVG(${m}) OVER w7 AS ${m}_avg7,\n  AVG(${m}) OVER w28 AS ${m}_avg28,\n  STDDEV_SAMP(${m}) OVER w28 AS ${m}_sd28`)
		.join(",\n  ")}
FROM days
WINDOW
  w7 AS (ORDER BY UNIX_DATE(date) RANGE BETWEEN 6 PRECEDING AND CURRENT ROW),
  w28 AS (ORDER BY UNIX_DATE(date) RANGE BETWEEN 28 PRECEDING AND 1 PRECEDING)
`;

export const readMorningMart = `SELECT TO_JSON_STRING(t) FROM lifelog_mart.morning AS t ORDER BY date`;
