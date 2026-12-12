---
status: accepted
date: 2026-12-13
decision-makers:
  - ochanuco
---

# 部屋の CO2 と温度は Windows の Go の常駐が Home Assistant の webhook に送る

## 要約

Windows の PC に挿した USB の CO2 計の値を BigQuery に貯めるために、Go の常駐が Home Assistant の webhook に送り、HA のセンサーから Pub/Sub 連携で `chanoma_raw.events` に流す形を選んだ。BigQuery に直接書く案、HA の REST API で state を置く案、Python や C# で書く案は退けた。取り込みの経路と強い秘密を増やさず、Windows でランタイムなしに動かすためだ。部屋を足すたびに HA の設定にも足す手間と、HA が止まっている間の値が残らないことを受け入れる。

## 背景と課題

CO2 計（CUSTOM CO2-mini）は USB の HID で、挿した Windows の PC でしか読めない。部屋ごとに同じ機器を足す見込みがあり、どの部屋の値かを区別して残す必要がある。

家の記録は、HA が state の変化をすべて Pub/Sub に送り、chabashira が `chanoma_raw.events` に受けて stg で選ぶ形にそろえている。

## 判断の決め手

- GCP の SA の鍵や HA の管理者のトークンを Windows の PC に置かない
- 家の記録の取り込み口を 1 つに保つ
- Windows に言語のランタイムを入れずに、exe 1 つで配れる
- Mac や Linux の CI からビルドできる

## 検討した選択肢

1. Go の常駐が HA の webhook に送り、HA の template がセンサーにする
2. 常駐が HA の REST API（`POST /api/states`）で state を置く
3. 常駐が BigQuery に insertAll で直接書く
4. 常駐を Python（uv）で書く
5. 常駐を C#（.NET）で書く

## 決定

1 を選ぶ。常駐は `devices/co2mini/` に置き、cgo を使わずに `hid.dll` を直接呼ぶ。部屋の ID（`area`）は日本語の呼び名のローマ字にし、HA のセンサーは `sensor.co2_<area>` と `sensor.temperature_<area>` にする。HA の設定は ochanuco/chabatake が持つ。

### 結果

- 良い点: 新しい SA・鍵・raw の表を作らない。センサーは unique_id を持ち、HA の画面でエリアに割り当てられ、HA を再起動しても残る。webhook の ID が漏れても、このセンサーに値を書かれるだけで済む。exe は数 MB で、ubuntu の runner で作れる
- 悪い点: 部屋を足すときは、常駐の設定と HA の設定の両方を直す。HA は知らない webhook にも 200 を返すので、常駐からは届いたかが分からない。HA が止まっている間の値は捨てる。HID を呼ぶ部分は自前で持つ

## 選択肢ごとの良い点と悪い点

- REST API で state を置く: HA の設定を直さずに部屋を足せる。state を置くには管理者のトークンが要り、置いた entity は HA の再起動で消え、エリアにも割り当てられない
- BigQuery に直接書く: 間隔どおりの行が残り、HA に依存しない。書き込みの SA の鍵を Windows に置き、raw の表と取り込みの経路が 1 つ増える
- Python: hidapi のラッパーがあり書くのが楽。Windows に Python とその依存を入れて保つ手間が増える
- C#: Windows の API と HID のライブラリがそろっている。小さく配る NativeAOT は Windows の上でしかビルドできず、CI で Windows runner の分数を使う
