# switchbot-meter

SwitchBot の温湿度計が Bluetooth で流す温度と湿度を受け、Home Assistant の webhook に送る。yunomi-box で動く Windows の常駐で、HA の template が置き場所ごとのセンサーにし、Pub/Sub 連携で `chanoma_raw.events` に流す。

## 動き

- 温湿度計とはペアリングしない。advertisement を受けるだけで読める。
- 電池残量は読まない。使っている Bluetooth のライブラリが、Windows では電池の入った部分を渡さない。
- 電波の届かない温湿度計が 1 台でもあると、配備の `check` が落ちる。電池の切れた温湿度計を外すときは、config からも消す。
- ログは `C:\apps\switchbot-meter\data\logs\` に、状態は `C:\apps\switchbot-meter\data\status.json` に書く。

## 置き場所

置き場所の ID（`area`）は英小文字・数字・`_` で、日本語の呼び名のローマ字にする。ochanuco/chabatake の `docker01/chanoma/configuration.yaml` にも、同じ ID のセンサーの塊を足す。表示名やエリアは HA の側で決める。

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

yunomi-box に push 型で出す（chabatake の `docs/yunomi-box.md`）。初めて入れるときは、yunomi-box で次の 2 つを行う。

1. この repo の `devices\switchbot-meter\deploy\register.ps1` を管理者権限で一度実行する。置き場所のフォルダと、ログオン時に動くタスク `switchbot-meter` ができる。
2. 上の「設定」の 2 つのファイルを置く。置くまでは、配備しても切り替わらない。

## 確かめ方

```sh
go vet ./... && go test ./... && GOOS=windows go vet ./...
```
