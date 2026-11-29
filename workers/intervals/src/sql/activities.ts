// lifelog_mart.activities: 運動の 1 件 1 行。stg の列をそのまま、新しい順に置く
export const buildActivitiesMart = `
CREATE OR REPLACE TABLE lifelog_mart.activities AS
SELECT * EXCEPT (fetched_at)
FROM lifelog_stg.activities
WHERE date IS NOT NULL
`;

export const readActivitiesMart = `SELECT TO_JSON_STRING(t) FROM lifelog_mart.activities AS t ORDER BY start_local`;
