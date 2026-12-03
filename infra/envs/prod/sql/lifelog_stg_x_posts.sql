-- 観測ごとの、直近 20 件のポストの判定を 1 ポスト 1 行にする。判定サイトが読めなかったポスト（error）と ID の無いポストは除く。
-- ID は 2^53 を超えるので文字列のまま持つ。posted_at は ID の上位ビットに入った時刻（ms、2010-11-04 起点）
SELECT
  o.screen_name,
  o.observed_at,
  JSON_VALUE(p, '$.id') AS tweet_id,
  JSON_VALUE(p, '$.url') AS url,
  JSON_VALUE(p, '$.type') AS type,
  SAFE_CAST(JSON_VALUE(p, '$.pinned') AS BOOL) AS pinned,
  TIMESTAMP_MILLIS(DIV(SAFE_CAST(JSON_VALUE(p, '$.id') AS INT64), 4194304) + 1288834974657) AS posted_at,
  JSON_VALUE(p, '$.verdict') AS verdict,
  JSON_VALUE(p, '$.status') AS status
FROM `${project_id}.x_shadowban_raw.observations` AS o,
  UNNEST(JSON_QUERY_ARRAY(o.item, '$.posts')) AS p
WHERE JSON_VALUE(p, '$.id') IS NOT NULL
  AND JSON_VALUE(p, '$.verdict') != 'error'
