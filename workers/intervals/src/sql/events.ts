// lifelog_mart.events: ふだんと違った日の 1 日 1 種類 1 行（直近 120 日）。
// HRV・安静時心拍・睡眠時間は morning の _avg28 ± _sd28（朝の通知と同じ判定）の外、
// 入眠は 18 時からの時間を今日を含まない 28 日（14 日以上あるとき）の平均 ± 標準偏差と比べる。
// 歩数は決めた線（3000 歩未満・10000 歩以上）で、終わった日だけ。乗った日は 1 日 1 行にまとめる。
// streak は同じ種類が続いた日数（記録の無い日で切れる）
export const FEW_STEPS = 3000;
export const MANY_STEPS = 10000;
export const EVENTS_DAYS = 120;

export const buildEventsMart = `
CREATE OR REPLACE TABLE lifelog_mart.events AS
WITH m AS (
  SELECT
    *,
    TIMESTAMP_DIFF(sleep_start, TIMESTAMP(DATETIME(DATE_SUB(date, INTERVAL 1 DAY), TIME(18, 0, 0)), 'Asia/Tokyo'), MINUTE) / 60 AS onset_h
  FROM lifelog_mart.morning
),
onset AS (
  SELECT
    date,
    onset_h,
    AVG(onset_h) OVER w28 AS onset_avg28,
    STDDEV_SAMP(onset_h) OVER w28 AS onset_sd28,
    COUNT(onset_h) OVER w28 AS onset_n28
  FROM m
  WINDOW w28 AS (ORDER BY UNIX_DATE(date) RANGE BETWEEN 28 PRECEDING AND 1 PRECEDING)
),
rides AS (
  SELECT
    date,
    SUM(distance_m) / 1000 AS km,
    CAST(SUM(moving_secs) / 60 AS INT64) AS minutes,
    SUM(training_load) AS load,
    LOGICAL_AND(IFNULL(trainer, FALSE) OR type = 'VirtualRide') AS indoor
  FROM lifelog_mart.activities
  WHERE type IN ('Ride', 'VirtualRide')
  GROUP BY date
),
flags AS (
  SELECT date, 'late_sleep' AS kind, onset_h AS value, onset_avg28 AS usual, CAST(NULL AS INT64) AS minutes, CAST(NULL AS INT64) AS load, CAST(NULL AS BOOL) AS indoor
  FROM onset WHERE onset_n28 >= 14 AND onset_h > onset_avg28 + onset_sd28
  UNION ALL
  SELECT date, 'short_sleep', sleep_secs, sleep_secs_avg28, NULL, NULL, NULL FROM m WHERE sleep_secs < sleep_secs_avg28 - sleep_secs_sd28
  UNION ALL
  SELECT date, 'hrv_low', hrv, hrv_avg28, NULL, NULL, NULL FROM m WHERE hrv < hrv_avg28 - hrv_sd28
  UNION ALL
  SELECT date, 'resting_hr_high', resting_hr, resting_hr_avg28, NULL, NULL, NULL FROM m WHERE resting_hr > resting_hr_avg28 + resting_hr_sd28
  UNION ALL
  SELECT s.date, 'few_steps', s.steps, NULL, NULL, NULL, NULL FROM lifelog_stg.steps AS s WHERE s.steps < ${FEW_STEPS} AND s.date < CURRENT_DATE('Asia/Tokyo')
  UNION ALL
  SELECT s.date, 'many_steps', s.steps, NULL, NULL, NULL, NULL FROM lifelog_stg.steps AS s WHERE s.steps >= ${MANY_STEPS} AND s.date < CURRENT_DATE('Asia/Tokyo')
  UNION ALL
  SELECT date, 'ride', km, NULL, minutes, load, indoor FROM rides
),
islands AS (
  SELECT *, UNIX_DATE(date) - ROW_NUMBER() OVER (PARTITION BY kind ORDER BY date) AS island FROM flags
)
SELECT
  date,
  kind,
  value,
  usual,
  ROW_NUMBER() OVER (PARTITION BY kind, island ORDER BY date) AS streak,
  minutes,
  load,
  indoor
FROM islands
QUALIFY date >= DATE_SUB(CURRENT_DATE('Asia/Tokyo'), INTERVAL ${EVENTS_DAYS} DAY)
`;

export const readEventsMart = `SELECT TO_JSON_STRING(t) FROM lifelog_mart.events AS t ORDER BY date, kind`;
