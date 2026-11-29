-- intervals.icu の activity を 1 件 1 行にする。毎日 14 日分を取り直すので、同じ activity の最後の fetched_at を残す。
-- 名前やメモなどの書いた文と、外のサービスの ID は持ってこない（数字と種類だけ）
SELECT
  activity_id,
  DATE(SAFE_CAST(JSON_VALUE(item, '$.start_date_local') AS DATETIME)) AS date,
  SAFE_CAST(JSON_VALUE(item, '$.start_date_local') AS DATETIME) AS start_local,
  JSON_VALUE(item, '$.type') AS type,
  SAFE_CAST(JSON_VALUE(item, '$.trainer') AS BOOL) AS trainer,
  SAFE_CAST(JSON_VALUE(item, '$.moving_time') AS INT64) AS moving_secs,
  SAFE_CAST(JSON_VALUE(item, '$.elapsed_time') AS INT64) AS elapsed_secs,
  SAFE_CAST(JSON_VALUE(item, '$.distance') AS FLOAT64) AS distance_m,
  SAFE_CAST(JSON_VALUE(item, '$.total_elevation_gain') AS FLOAT64) AS elevation_gain_m,
  SAFE_CAST(JSON_VALUE(item, '$.icu_average_watts') AS INT64) AS avg_watts,
  SAFE_CAST(JSON_VALUE(item, '$.icu_weighted_avg_watts') AS INT64) AS np_watts,
  SAFE_CAST(JSON_VALUE(item, '$.icu_ftp') AS INT64) AS ftp,
  SAFE_CAST(JSON_VALUE(item, '$.icu_intensity') AS FLOAT64) AS intensity,
  SAFE_CAST(JSON_VALUE(item, '$.icu_training_load') AS INT64) AS training_load,
  SAFE_CAST(JSON_VALUE(item, '$.average_heartrate') AS INT64) AS avg_hr,
  SAFE_CAST(JSON_VALUE(item, '$.max_heartrate') AS INT64) AS max_hr,
  SAFE_CAST(JSON_VALUE(item, '$.average_cadence') AS FLOAT64) AS avg_cadence,
  SAFE_CAST(JSON_VALUE(item, '$.calories') AS INT64) AS calories,
  SAFE_CAST(JSON_VALUE(item, '$.decoupling') AS FLOAT64) AS decoupling,
  fetched_at
FROM `${project_id}.intervals_raw.activities`
QUALIFY ROW_NUMBER() OVER (PARTITION BY activity_id ORDER BY fetched_at DESC) = 1
