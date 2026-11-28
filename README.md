# chabashira

ライフログの取得と加工。体・活動・家の記録を BigQuery に貯め、マートに整える。

| 出どころ | 取り方 | raw |
|---|---|---|
| Home Assistant | HA の Google Pub/Sub 連携 → BigQuery サブスクリプション | `chanoma_raw.events` |
| intervals.icu | Cloudflare Worker が毎日 API を読み、insertAll で書く | `intervals_raw.activities`、`intervals_raw.wellness` |

## 構成

| 置き場所 | 中身 |
|---|---|
| `infra/envs/prod/` | Pub/Sub のトピック・サブスクリプション、BigQuery の dataset・表・権限（OpenTofu） |

## 動かし方

- infra: `op run --env-file=infra/envs/prod/.env.op -- tofu -chdir=infra/envs/prod apply`。state は R2 の `chabatake-tfstate` の `chabashira/chanuco/terraform.tfstate`
