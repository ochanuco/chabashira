# chabashira

ライフログの取得と加工。体・活動・家の記録を BigQuery に貯め、マートに整える。

| 出どころ | 取り方 | raw |
|---|---|---|
| Home Assistant | HA の Google Pub/Sub 連携 → BigQuery サブスクリプション | `chanoma_raw.events` |
| intervals.icu | Cloudflare Worker が毎日 API を読み、insertAll で書く | `intervals_raw.activities`、`intervals_raw.wellness` |

| 主語 | stg | mart |
|---|---|---|
| 自分 | `lifelog_stg.wellness`（intervals.icu の wellness を 1 日 1 行にした view）、`lifelog_stg.sleep`（HA の睡眠を起床の日で 1 日 1 行にした view。`chanoma_raw` の authorized view）、`lifelog_stg.activities`（intervals.icu の activity を 1 件 1 行にした view。数字と種類だけ）、`lifelog_stg.steps`（HA の歩数を 1 日 1 行にした view。`chanoma_raw` の authorized view） | `lifelog_mart.morning`、`lifelog_mart.activities`、`lifelog_mart.events`（ふだんと違った日のできごと）。Worker が作り直して D1 に写す。morning は https://lifelog.chanu.co/view/morning で見せ、どれも MCP で読める |

## 構成

| 置き場所 | 中身 |
|---|---|
| `infra/envs/prod/` | Pub/Sub のトピック・サブスクリプション、BigQuery の dataset・表・stg の view・権限（OpenTofu）。view の SQL は `sql/` |
| `workers/intervals/` | intervals.icu を読む Cloudflare Worker。5:00〜10:50（JST）の 10 分ごとに今朝の wellness がそろったかを見て、そろったら今日の分を raw に書き、mart を作り直して D1 に写し、Discord の「朝の体調」に送る。11 時までにそろわなかった日は、届いた分だけで同じことをして送る。12 時に直近 14 日を取り直し、運動とできごとの mart を含めて作り直す。12 時の結果は Gatus の `chabashira_intervals` に送る。`lifelog.chanu.co` でページ（`/view/`）と JSON（`/api/`）を配り、`/mcp` で朝の体調・運動・できごとを読む MCP の道具を出す |
| `docs/adr/` | 判断の記録 |

## 動かし方

- Worker: main への push で `.github/workflows/deploy.yml` が出す。秘密は `.github/deploy/worker.env.op` の参照先（1Password の `gh-deploy/chabashira`）から入る
- 過去の分: `op run --env-file=.github/deploy/worker.env.op -- node workers/intervals/scripts/backfill.ts <最初の年>`。1 年ずつ取り、年ごとに `intervals_ops.runs` に 1 行書く
- mart を手元で作り直す: `op run --env-file=.github/deploy/worker.env.op -- node workers/intervals/scripts/build-mart.ts`。D1 には書かない
- infra: PR で plan、main に入ると `deploy` が Worker のデプロイの前に apply する（消すものを含むときは Environment `production-approval` で止まる）。state は GCS の `chanuco-chabashira-tfstate` の `prod/`。手元の plan は `GOOGLE_OAUTH_ACCESS_TOKEN=$(gcloud auth print-access-token) tofu -chdir=infra/envs/prod plan -lock=false`
