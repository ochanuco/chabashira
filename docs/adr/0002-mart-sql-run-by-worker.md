---
status: accepted
date: 2026-11-28
decision-makers:
  - ochanuco
---

# mart の SQL は取得の Worker が流す

## 要約

朝の wellness がそろったときに mart を作り直す必要に対して、SQL を Worker のコードに置き取得の直後に BigQuery へ流す形を選び、Dataform と BigQuery のスケジュールされたクエリを退けた。データがそろったその時に作り直すためで、mart が増えたときの依存の順番は自分で持つことを受け入れる。

## 背景と課題

`lifelog_mart.morning` は、朝 5〜11 時の見回りで今朝の値がそろったときと、12 時に直近 14 日を取り直した後に作り直したい。そろう時刻は日によって違う。stg は `lifelog_stg.wellness` の view で、データを持たない。

## 判断の決め手

- 作り直すきっかけが時刻ではなく「データがそろった」こと
- 動かすものを増やさない
- SQL を Git で持つ

## 検討した選択肢

1. Worker が取得の直後に `CREATE OR REPLACE TABLE` を流す
2. Dataform（定期実行か、Worker から API で起動する）
3. BigQuery のスケジュールされたクエリ

## 決定

1 を選ぶ。取得したその Worker が続けて作り直せば、そろった時点と mart の更新がずれない。SQL は `workers/intervals/src/sql/` に置く。stg の view は tofu（`infra/envs/prod/sql/`）が持ち、mart の表は作り直すたびに変わるので tofu では持たない。

### 結果

- 良い点: きっかけと作り直しが 1 か所で決まる。別の実行基盤や SA を足さない
- 悪い点: mart が増えると、どれをどの順で作るかを Worker のコードで持つことになる。Dataform の依存グラフ・assertion・実行の画面は使えない。そうなったら Dataform か dbt に移す

## 選択肢ごとの良い点と悪い点

- Dataform: 依存の順番と検査を持てる。定期実行は時刻で決まり、Worker から起動すると API の権限と実行の待ち合わせが増える
- スケジュールされたクエリ: 一番軽い。時刻でしか動かず、SQL が BigQuery の画面の側に残る
