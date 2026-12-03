// ポストの判定が変わった観測だけを残す。初めて見た観測も 1 行にするので、「いつから検索除外か」をここで読める
export const buildPostVerdictChanges = `
CREATE OR REPLACE TABLE lifelog_mart.x_post_verdict_changes AS
WITH marked AS (
  SELECT
    screen_name, tweet_id, url, type, posted_at, verdict, observed_at,
    LAG(verdict) OVER (PARTITION BY screen_name, tweet_id ORDER BY observed_at) AS previous_verdict
  FROM lifelog_stg.x_posts
)
SELECT screen_name, tweet_id, url, type, posted_at, previous_verdict, verdict, observed_at AS changed_at
FROM marked
WHERE previous_verdict IS NULL OR previous_verdict != verdict
`;

// アカウントの判定が変わった観測だけを残す
export const buildAccountVerdictChanges = `
CREATE OR REPLACE TABLE lifelog_mart.x_account_verdict_changes AS
WITH marked AS (
  SELECT
    *,
    LAG(TO_JSON_STRING(STRUCT(search_suggestion_ban, search_ban, ghost_ban, reply_deboosting, not_found, suspended, protected)))
      OVER (PARTITION BY screen_name ORDER BY observed_at) AS previous_flags,
    TO_JSON_STRING(STRUCT(search_suggestion_ban, search_ban, ghost_ban, reply_deboosting, not_found, suspended, protected)) AS flags
  FROM lifelog_stg.x_accounts
)
SELECT * EXCEPT (previous_flags, flags)
FROM marked
WHERE previous_flags IS NULL OR previous_flags != flags
`;
