-- HA の sleep_duration（スマホの Garmin Connect が Health Connect に書いた睡眠）を、起床の JST の日付で 1 日 1 行にする。
-- state は awake を除いた分。同じ日に 2 回寝たら（昼寝）長いほうを残す
WITH sessions AS (
  SELECT
    SAFE_CAST(JSON_VALUE(data, '$.state') AS FLOAT64) AS minutes,
    SAFE_CAST(JSON_VALUE(data, '$.attributes.startTime') AS TIMESTAMP) AS sleep_start,
    SAFE_CAST(JSON_VALUE(data, '$.attributes.endTime') AS TIMESTAMP) AS sleep_end,
    publish_time
  FROM `${project_id}.chanoma_raw.events`
  WHERE JSON_VALUE(data, '$.entity_id') = 'sensor.pixel_8a_sleep_duration'
)
SELECT
  DATE(sleep_end, 'Asia/Tokyo') AS date,
  CAST(ROUND(minutes * 60) AS INT64) AS sleep_secs,
  sleep_start,
  sleep_end
FROM sessions
WHERE minutes > 0 AND sleep_start IS NOT NULL AND sleep_end IS NOT NULL
QUALIFY ROW_NUMBER() OVER (PARTITION BY DATE(sleep_end, 'Asia/Tokyo') ORDER BY minutes DESC, publish_time DESC) = 1
