-- intervals.icu の wellness を 1 日 1 行にする。毎日 14 日分を取り直すので、同じ日の最後の fetched_at を残す
SELECT
  date,
  SAFE_CAST(JSON_VALUE(item, '$.hrv') AS FLOAT64) AS hrv,
  SAFE_CAST(JSON_VALUE(item, '$.restingHR') AS INT64) AS resting_hr,
  SAFE_CAST(JSON_VALUE(item, '$.sleepSecs') AS INT64) AS sleep_secs,
  SAFE_CAST(JSON_VALUE(item, '$.ctl') AS FLOAT64) AS ctl,
  SAFE_CAST(JSON_VALUE(item, '$.atl') AS FLOAT64) AS atl,
  SAFE_CAST(JSON_VALUE(item, '$.weight') AS FLOAT64) AS weight,
  fetched_at
FROM `${project_id}.intervals_raw.wellness`
QUALIFY ROW_NUMBER() OVER (PARTITION BY date ORDER BY fetched_at DESC) = 1
