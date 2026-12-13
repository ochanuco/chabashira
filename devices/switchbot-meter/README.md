# switchbot-meter

SwitchBot の温湿度計（Meter と防水の温湿度計）が Bluetooth で流す温度と湿度を受け、Home Assistant の webhook に送る Windows の常駐。HA の template が置き場所ごとのセンサーにし、Pub/Sub 連携で `chanoma_raw.events` に流す。

## 動き

- BLE の advertisement を受け続ける。温湿度計はペアリングせずに読める。
- 値は manufacturer data（会社 ID `0x0969`）から読む。先頭 6 バイトの MAC で温湿度計を見分け、設定にない MAC は捨てる。
- 電池残量は service data にあるが、使っている tinygo の bluetooth は Windows で service data を渡さないので読まない。
- 次のどちらかになったら、scan をやり直す。
  - どの温湿度計からも 5 分より長く受信が途切れた
  - scan を始めてから 90 秒たっても、一度も受信していない
- 起動から 65 秒待ってから、`intervalSeconds`（既定 60）ごとに送る。
  - 置き場所ごとに `{"area": "<置き場所>", "temperature": <℃>, "humidity": <%>}` を `POST /api/webhook/<ID>` で送る。
  - 受信は数秒から 1 分おきに届く。値が `interval` の 2 倍より古い温湿度計は送らない。
- HA に届かなければ、次の回に送り直す。
- HA は ID を知らない webhook にも 200 を返す。届いたかは HA の `sensor.switchbot_temperature_<置き場所>` で確かめる。
- ログは `C:\apps\switchbot-meter\data\logs\switchbot-meter-YYYYMMDD.log`（14 日分）に書く。
- 状態は `C:\apps\switchbot-meter\data\status.json` に書く。中身は次の 3 つの項目でできている。
  - 版
  - 最後に全部の温湿度計を送り終えた時刻。1 台でも電波の届かない温湿度計があると進まず、配備の `check` が落ちる。電池の切れた温湿度計を外すときは、config からも消す
  - 最後のエラー

## 置き場所

置き場所の ID（`area`）は英小文字・数字・`_` で、日本語の呼び名のローマ字にする。HA の側にも同じ ID のセンサーの塊が要る（ochanuco/chabatake の `docker01/chanoma/configuration.yaml`）。表示名やエリアは HA の側で決める。

## 設定

`C:\ProgramData\switchbot-meter\` に 2 つ置く。未知のキーがあると起動しない。

`config.json`:

| キー | 必須 | 内容 |
|---|---|---|
| `homeAssistantUrl` | はい | HA の origin（`http://<host>:8123`）。webhook は LAN からだけ受けるので、LAN の URL にする |
| `intervalSeconds` | いいえ | 送る間隔。10〜3600、既定 60 |
| `devices[].area` | はい | 置き場所の ID |
| `devices[].mac` | はい | 温湿度計の MAC（`aa:bb:cc:dd:ee:ff`）。SwitchBot アプリのデバイス情報の BLE MAC |

`tokens.json`: `{"webhookId": "<ID>"}`。1Password の `chabatake-services/chanoma` の `home_assistant_switchbot_meter_webhook_token` から写す。

## 配備

yunomi-box に push 型で出す（chabatake の `docs/yunomi-box.md`）。初めて入れるときは yunomi-box で次を行う。

1. この repo の `devices\switchbot-meter\deploy\register.ps1` を管理者権限で一度実行する。次の 3 つを用意する。
   - `C:\apps\switchbot-meter`
   - `C:\ProgramData\switchbot-meter`
   - ログオン時に動くタスク `switchbot-meter`
2. `C:\ProgramData\switchbot-meter\config.json` と `tokens.json` を置く。

設定が無いと `prepare` が落ちるので、置くまでは配備しても切り替わらない。

## 確かめ方

```sh
go vet ./... && go test ./... && GOOS=windows go vet ./...
```
