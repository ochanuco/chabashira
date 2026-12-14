// home_mart.air: 置き場所ごとの温度・湿度・CO2 を 10 分ごとに平均した直近 48 時間。
// switchbot-meter と co2mini を置き場所でまとめ、同じ置き場所に両方の温度があれば平均する。
// publish_date で絞って raw を読む量を減らす（15 分ごとに作り直すため）
export const AIR_HOURS = 48;

const since = `TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL ${AIR_HOURS} HOUR)`;
const recent = `publish_date >= DATE(${since}) AND measured_at >= ${since}`;

export const buildAirMart = `
CREATE OR REPLACE TABLE home_mart.air AS
WITH readings AS (
  SELECT measured_at, area, temperature_c, CAST(humidity_pct AS FLOAT64) AS humidity_pct, CAST(NULL AS FLOAT64) AS co2_ppm
  FROM home_stg.temperature_humidity
  WHERE ${recent}
  UNION ALL
  SELECT measured_at, area, temperature_c, NULL, CAST(co2_ppm AS FLOAT64)
  FROM home_stg.room_air
  WHERE ${recent}
)
SELECT
  TIMESTAMP_SECONDS(DIV(UNIX_SECONDS(measured_at), 600) * 600) AS bucket_at,
  area,
  ROUND(AVG(temperature_c), 1) AS temperature_c,
  CAST(ROUND(AVG(humidity_pct)) AS INT64) AS humidity_pct,
  CAST(ROUND(AVG(co2_ppm)) AS INT64) AS co2_ppm
FROM readings
GROUP BY bucket_at, area
`;

// 置き場所ごとに 1 行。points は時刻の順
export const readAirMart = `
SELECT TO_JSON_STRING(t) FROM (
  SELECT area, ARRAY_AGG(STRUCT(bucket_at AS measured_at, temperature_c, humidity_pct, co2_ppm) ORDER BY bucket_at) AS points
  FROM home_mart.air
  GROUP BY area
) AS t
ORDER BY area`;
