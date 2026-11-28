# chabashira

ライフログの取得と加工。体・活動・家の記録を BigQuery に貯め、マートに整える。

| 出どころ | 取り方 | raw |
|---|---|---|
| Home Assistant | HA の Google Pub/Sub 連携 → BigQuery サブスクリプション | `chanoma_raw.events` |
| intervals.icu | Cloudflare Worker が毎日 API を読み、insertAll で書く | `intervals_raw.activities`、`intervals_raw.wellness` |

| 主語 | stg | mart |
|---|---|---|
| 自分 | `lifelog_stg.wellness`（intervals.icu の wellness を 1 日 1 行にした view） | `lifelog_mart`（表は Worker が stg から作り直す） |

## 構成

| 置き場所 | 中身 |
|---|---|
| `infra/envs/prod/` | Pub/Sub のトピック・サブスクリプション、BigQuery の dataset・表・stg の view・権限（OpenTofu）。view の SQL は `sql/` |
| `workers/intervals/` | intervals.icu を毎日 12 時（JST）に読み、直近 14 日分を raw に書く Cloudflare Worker。結果は Gatus の `chabashira_intervals` に送る |

## 動かし方

- Worker: main への push で `.github/workflows/deploy.yml` が出す。秘密は `.github/deploy/worker.env.op` の参照先（1Password の `gh-deploy/chabashira`）から入る
- 過去の分: `op run --env-file=.github/deploy/worker.env.op -- node workers/intervals/scripts/backfill.ts <最初の年>`。1 年ずつ取り、年ごとに `intervals_ops.runs` に 1 行書く
- infra: `op run --env-file=infra/envs/prod/.env.op -- tofu -chdir=infra/envs/prod apply`。state は R2 の `chabatake-tfstate` の `chabashira/chanuco/terraform.tfstate`
