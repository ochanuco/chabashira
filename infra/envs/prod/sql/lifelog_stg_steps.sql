-- HA の daily_steps（スマホの歩数。JST の 0 時に 0 に戻る）を、JST の日付で 1 日 1 行にする。
-- その日の最初の記録が 1 時より後の日は、途中から数え始めた日なので落とす
SELECT
  DATE(publish_time, 'Asia/Tokyo') AS date,
  CAST(MAX(SAFE_CAST(JSON_VALUE(data, '$.state') AS FLOAT64)) AS INT64) AS steps
FROM `${project_id}.chanoma_raw.events`
WHERE JSON_VALUE(data, '$.entity_id') = 'sensor.pixel_8a_daily_steps'
GROUP BY date
HAVING EXTRACT(HOUR FROM MIN(DATETIME(publish_time, 'Asia/Tokyo'))) < 1
