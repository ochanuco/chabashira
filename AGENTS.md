# AGENTS

ライフログの取得と加工。体・活動・家の記録と自分のオンラインの活動を GCP プロジェクト `chanuco` の BigQuery に貯め、記録の主語（自分・家）ごとのマートに整える。

## 層

- `<出どころ>_raw`: 受け取ったまま。append-only。後から読み直せる形のまま保つ
- `<出どころ>_ops`: 取得の運用の状態（カーソル、実行の記録）
- `<主語>_stg`: raw の型をそろえ、重複を除いたもの
- `<主語>_mart`: 使う側が読む表

## 守ること

- raw はやり直せない。取得は重複を許して書き、重複を除くのは stg でやる
- 押してくる出どころ（Home Assistant）は選ばずに raw に流す。何を使うかは stg とマートで決める
- 公開の repo なので、テストや例に実際の値（体重、entity の名前、住所、ID）を書かない
- 秘密は 1Password に置く。コード・設定・state には入れない

## 持ち分

- プロジェクト `chanuco`、API、SA（`chanoma-pubsub`、`chabashira-ingest` とその鍵）、Home Assistant の設定、1Password の item `gh-deploy/chabashira` は ochanuco/chabatake が持つ。ここでは作らない
- トピック・dataset・表・その権限、Pub/Sub のサブスクリプションは `infra/envs/prod` が持つ
- 取りにいく出どころの Worker は `workers/<出どころ>/` に置き、deploy workflow と `.github/deploy/` の env ファイルも出どころごとに分ける。Gatus の external endpoint、その Access の service token、Environment `production` は ochanuco/chabatake が持つ
- 家の機器を読んで Home Assistant に押す常駐は `devices/<機器>/` に置き、release workflow も機器ごとに分ける。配備の許可リストと 1Password の item は ochanuco/chabatake が持つ
- mart の SQL は、それを流す Worker の `src/sql/` に置く。stg の view は `infra/envs/prod/sql/` に置き tofu が持つ
- lifelog のページを守る Access は ochanuco/chabatake が持つ。Worker も Access の JWT を確かめ、`ACCESS_AUD` が空なら何も返さない。D1 は wrangler が持ち、カスタムドメインは deploy.sh が deploy 時に渡す

## 確かめ方

- Worker: `workers/<出どころ>` で `pnpm run typecheck && pnpm test && pnpm run build`（CI と同じ）
- 機器の常駐: `devices/<機器>` で `go vet ./... && go test ./... && GOOS=windows go vet ./...`（CI と同じ）
- infra: `GOOGLE_OAUTH_ACCESS_TOKEN=$(gcloud auth print-access-token) tofu -chdir=infra/envs/prod plan -lock=false`。apply は main に入れて CI に任せる
