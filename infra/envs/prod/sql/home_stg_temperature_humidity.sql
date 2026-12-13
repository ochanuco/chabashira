-- switchbot-meter（devices/switchbot-meter）が HA に送る置き場所ごとの温度と湿度を、置き場所と分ごとに 1 行にする。
-- HA は 1 回の送信で温度と湿度の 2 つの state を続けて書くので、分で丸めてそろえる。Pub/Sub の重複も同じ分にまとまる
SELECT
  TIMESTAMP_TRUNC(TIMESTAMP(JSON_VALUE(data, '$.last_updated')), MINUTE) AS measured_at,
  JSON_VALUE(data, '$.attributes.area') AS area,
  ROUND(AVG(IF(JSON_VALUE(data, '$.attributes.device_class') = 'temperature',
    SAFE_CAST(JSON_VALUE(data, '$.state') AS FLOAT64), NULL)), 1) AS temperature_c,
  CAST(ROUND(AVG(IF(JSON_VALUE(data, '$.attributes.device_class') = 'humidity',
    SAFE_CAST(JSON_VALUE(data, '$.state') AS FLOAT64), NULL))) AS INT64) AS humidity_pct
FROM `${project_id}.chanoma_raw.events`
WHERE JSON_VALUE(data, '$.attributes.device') = 'switchbot-meter'
  AND JSON_VALUE(data, '$.attributes.area') IS NOT NULL
GROUP BY measured_at, area
HAVING temperature_c IS NOT NULL OR humidity_pct IS NOT NULL
