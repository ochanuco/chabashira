-- co2mini（devices/co2mini）が HA に送る部屋ごとの CO2 と温度を、部屋と分ごとに 1 行にする。
-- HA は 1 回の送信で CO2 と温度の 2 つの state を続けて書くので、分で丸めてそろえる。Pub/Sub の重複も同じ分にまとまる。
-- publish_date は raw の分割の日付で、読む側が絞ると raw を読む量が減る。UTC の日付の境では 1 分が 2 行に分かれることがある
SELECT
  TIMESTAMP_TRUNC(TIMESTAMP(JSON_VALUE(data, '$.last_updated')), MINUTE) AS measured_at,
  DATE(publish_time) AS publish_date,
  JSON_VALUE(data, '$.attributes.area') AS area,
  CAST(ROUND(AVG(IF(JSON_VALUE(data, '$.attributes.device_class') = 'carbon_dioxide',
    SAFE_CAST(JSON_VALUE(data, '$.state') AS FLOAT64), NULL))) AS INT64) AS co2_ppm,
  ROUND(AVG(IF(JSON_VALUE(data, '$.attributes.device_class') = 'temperature',
    SAFE_CAST(JSON_VALUE(data, '$.state') AS FLOAT64), NULL)), 1) AS temperature_c
FROM `${project_id}.chanoma_raw.events`
WHERE JSON_VALUE(data, '$.attributes.device') = 'co2-mini'
  AND JSON_VALUE(data, '$.attributes.area') IS NOT NULL
GROUP BY measured_at, publish_date, area
HAVING co2_ppm IS NOT NULL OR temperature_c IS NOT NULL
