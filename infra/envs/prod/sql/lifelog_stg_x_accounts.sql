-- 観測ごとの、アカウントの判定を 1 行にする。判定サイトが返さなかった項目は NULL
SELECT
  screen_name,
  observed_at,
  SAFE_CAST(JSON_VALUE(item, '$.account.searchSuggestionBan') AS BOOL) AS search_suggestion_ban,
  SAFE_CAST(JSON_VALUE(item, '$.account.searchBan') AS BOOL) AS search_ban,
  SAFE_CAST(JSON_VALUE(item, '$.account.ghostBan') AS BOOL) AS ghost_ban,
  SAFE_CAST(JSON_VALUE(item, '$.account.replyDeboosting') AS BOOL) AS reply_deboosting,
  SAFE_CAST(JSON_VALUE(item, '$.account.notFound') AS BOOL) AS not_found,
  SAFE_CAST(JSON_VALUE(item, '$.account.suspended') AS BOOL) AS suspended,
  SAFE_CAST(JSON_VALUE(item, '$.account.protected') AS BOOL) AS protected,
  SAFE_CAST(JSON_VALUE(item, '$.account.noTweet') AS BOOL) AS no_tweet,
  SAFE_CAST(JSON_VALUE(item, '$.account.noReply') AS BOOL) AS no_reply
FROM `${project_id}.x_shadowban_raw.observations`
