# chabashira

ライフログの取得と加工。体・活動・家の記録と、自分のオンラインの活動（[ADR-0003](docs/adr/0003-own-online-activity-in-scope.md)）を BigQuery に貯め、マートに整える。

| 出どころ | 取り方 | raw |
|---|---|---|
| Home Assistant | HA の Google Pub/Sub 連携 → BigQuery サブスクリプション | `chanoma_raw.events` |
| intervals.icu | Cloudflare Worker が毎日 API を読み、insertAll で書く | `intervals_raw.activities`、`intervals_raw.wellness` |
| X のシャドウバンの判定 | Cloudflare Worker が chatsumi の `checkShadowban` を読み、insertAll で書く | `x_shadowban_raw.observations` |

| 主語 | stg | mart |
|---|---|---|
| 自分 | `lifelog_stg.x_posts`・`lifelog_stg.x_accounts`（シャドウバンの判定を観測ごとに 1 ポスト・1 アカウント 1 行にした view）、`lifelog_stg.wellness`（intervals.icu の wellness を 1 日 1 行にした view）、`lifelog_stg.sleep`（HA の睡眠を起床の日で 1 日 1 行にした view。`chanoma_raw` の authorized view）、`lifelog_stg.activities`（intervals.icu の activity を 1 件 1 行にした view。数字と種類だけ）、`lifelog_stg.steps`（HA の歩数を 1 日 1 行にした view。`chanoma_raw` の authorized view） | `lifelog_mart.morning`、`lifelog_mart.activities`、`lifelog_mart.events`（ふだんと違った日のできごと）、`lifelog_mart.x_post_verdict_changes`・`lifelog_mart.x_account_verdict_changes`（判定が変わった観測。x-shadowban の Worker が作り直す）。morning・activities・events は intervals の Worker が作り直して D1 に写し、MCP で読める。morning は Access で守ったページ（`/view/morning`）でも見せる |
| 家 | `home_stg.room_air`（co2mini の部屋ごとの CO2 と温度を、部屋と分ごとに 1 行にした view。`chanoma_raw` の authorized view）、`home_stg.temperature_humidity`（switchbot-meter の置き場所ごとの温度と湿度を、置き場所と分ごとに 1 行にした view。`chanoma_raw` の authorized view） | `home_mart.air`（置き場所ごとの温度・湿度・CO2 の直近 48 時間）。intervals の Worker が作り直して D1 に写し、Access で守ったページ（`/view/air`）で見せる |

## 構成

| 置き場所 | 中身 |
|---|---|
| `infra/envs/prod/` | Pub/Sub のトピック・サブスクリプション、BigQuery の dataset・表・stg の view・権限（OpenTofu）。view の SQL は `sql/` |
| `workers/intervals/` | intervals.icu を読む Cloudflare Worker。5:00〜10:50（JST）の 10 分ごとに今朝の wellness がそろったかを見て、そろったら今日の分を raw に書き、mart を作り直して D1 に写し、Discord の「朝の体調」に送る。11 時までにそろわなかった日は、届いた分だけで同じことをして送る。12 時に直近 14 日を取り直し、運動とできごとの mart を含めて作り直す。13〜23 時の毎時に、今日の行に欠けた値が遅れて intervals.icu に届いていれば、今日の分を書き直す（Discord には送らない）。12 時の結果は Gatus の `chabashira_intervals` に送る。Access で守ったカスタムドメインでページ（`/view/`）と JSON（`/api/`）を配り、`/mcp` で朝の体調・運動・できごとを読む MCP の道具を出す。`/watch` は Garmin の文字盤に、直近 7 日の HRV と安静時心拍、その基準の帯（28 日平均 ± 標準偏差）、直近 7 日の睡眠の長さと入眠・起床の時刻を整数だけの短い JSON で渡す。時計の service token（Client ID を secret `WATCH_ACCESS_CLIENT_ID` に置く）は `/watch` しか読めない |
| `workers/x-shadowban/` | X のアカウントのシャドウバンの判定と、直近 20 件のポストごとの検索除外の判定を見張る Cloudflare Worker。15 分ごとに起き、最新のポストから 3 時間（`ACTIVE_WINDOW_MINUTES`）は 15 分おき、それ以外は 1 時間おきに chatsumi を呼ぶ。応答を raw に書き、D1 の前回の判定と比べ、変わったポストとアカウントの判定（初めて見て検索除外だったポストを含む）を Discord の「シャドウバン」に送る。悪くなった変化は赤、注意は黄、良くなった変化は緑の embed にし、`diff` の code block に、前の値を `-`、後の値を `+` の行にしてポストの URL と並べる。変化があった回と毎日 4 時（JST）に、判定が変わった時刻の mart を作り直す。観測した回の成否は Gatus の `chabashira_x-shadowban` に送る |
| `devices/co2mini/` | USB の CO2 計（CUSTOM CO2-mini）から CO2 と温度を読み、Home Assistant の webhook に 1 分ごとに送る Windows の常駐（Go）。HA が部屋ごとのセンサーにし、値は Pub/Sub 連携で `chanoma_raw.events` に入る。yunomi-box で動く |
| `devices/switchbot-meter/` | SwitchBot の温湿度計が Bluetooth で流す温度と湿度を受け、Home Assistant の webhook に 1 分ごとに送る。yunomi-box で動く Windows の Go の常駐で、HA が置き場所ごとのセンサーにし、値は Pub/Sub 連携で `chanoma_raw.events` に入る |
| `docs/adr/` | 判断の記録 |

## 動かし方

- co2mini: main への push で `.github/workflows/co2mini-release.yml` が Environment `production-approval` の承認の後に Release `co2mini-r<run>-<sha7>` を公開し、chabatake の gpu-box-app に yunomi-box へ配備させる。初回の準備は `devices/co2mini/README.md`
- switchbot-meter: co2mini と同じ流れで、`.github/workflows/switchbot-meter-release.yml` が Release `switchbot-meter-r<run>-<sha7>` を公開して配備させる。初回の準備は `devices/switchbot-meter/README.md`
- Worker: main への push で intervals は `.github/workflows/deploy.yml`、x-shadowban は `.github/workflows/deploy-x-shadowban.yml` が出す。秘密は `.github/deploy/` の env ファイルの参照先（1Password の `gh-deploy/chabashira`）から入る
- 見張るアカウント: x-shadowban の D1 `chabashira-x-shadowban` の `targets` に置く。公開の repo には書かない。足すときは `wrangler d1 execute chabashira-x-shadowban --remote --command "INSERT INTO targets (screen_name, added_at) VALUES ('<ID>', datetime('now'))"`（`workers/x-shadowban` で）。止めるときは `enabled` を 0 にする。知らせでメンションする Discord のユーザーは `discord_user_id` に置く
- 過去の分: `op run --env-file=.github/deploy/worker.env.op -- node workers/intervals/scripts/backfill.ts <最初の年>`。1 年ずつ取り、年ごとに `intervals_ops.runs` に 1 行書く
- mart を手元で作り直す: `op run --env-file=.github/deploy/worker.env.op -- node workers/intervals/scripts/build-mart.ts`。D1 には書かない
- infra: PR で plan、main に入ると `deploy` が Worker のデプロイの前に apply する（消すものを含むときは Environment `production-approval` で止まる）。state は GCS の `chanuco-chabashira-tfstate` の `prod/`。手元の plan は `GOOGLE_OAUTH_ACCESS_TOKEN=$(gcloud auth print-access-token) tofu -chdir=infra/envs/prod plan -lock=false`
