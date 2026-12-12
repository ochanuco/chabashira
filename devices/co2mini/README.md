# co2mini

USB の CO2 計（CUSTOM CO2-mini、HID `04D9:A052`）から CO2 と温度を読み、Home Assistant の webhook に送る Windows の常駐。HA の template が部屋ごとのセンサーにし、Pub/Sub 連携で `chanoma_raw.events` に流す。

## 動き

- 機器を開き、Feature Report で鍵を渡して、届く 8 バイトの報告を読み続ける。平文で合わない報告は、古い個体の暗号として復号する。抜かれたら開き直す。
- `intervalSeconds`（既定 60）ごとに、部屋ごとに `{"area": "<部屋>", "co2": <ppm>, "temperature": <℃>}` を `POST /api/webhook/<ID>` で送る。温度は 0.1 ℃ に丸める。
- CO2 と温度のどちらかが `interval` の 2 倍より古ければ、その部屋は送らない。
- HA に届かなければ、次の回に送り直す。
- HA は ID を知らない webhook にも 200 を返す。届いたかは HA の `sensor.co2_<部屋>` で確かめる。
- ログは `C:\apps\co2mini\data\logs\co2mini-YYYYMMDD.log`（14 日分）、状態は `C:\apps\co2mini\data\status.json`（版、最後に送り終えた時刻、最後のエラー）。

## 部屋

部屋の ID（`area`）は英小文字・数字・`_` で、日本語の呼び名のローマ字にする。HA の側にも同じ ID のセンサーの塊が要る（ochanuco/chabatake の `docker01/chanoma/configuration.yaml`）。表示名やエリアは HA の側で決める。

## 設定

`C:\ProgramData\co2mini\` に 2 つ置く。未知のキーがあると起動しない。

`config.json`:

| キー | 必須 | 内容 |
|---|---|---|
| `homeAssistantUrl` | はい | HA の origin（`http://<host>:8123`）。webhook は LAN からだけ受けるので、LAN の URL にする |
| `intervalSeconds` | いいえ | 送る間隔。10〜3600、既定 60 |
| `devices[].area` | はい | 部屋の ID |
| `devices[].path` | 2 台目から | HID のデバイスパスに含まれる文字列。CO2-mini のシリアルは個体で変わらないので、同じ PC に複数挿すときは USB の差し口で変わる部分で見分ける。1 台だけなら省ける |

`tokens.json`: `{"webhookId": "<ID>"}`。1Password の `chabatake-services/chanoma` の `home_assistant_co2mini_webhook_token` から写す。

## 配備

yunomi-box に push 型で出す（chabatake の `docs/yunomi-box.md`）。初めて入れるときは yunomi-box で次を行う。

1. この repo の `devices\co2mini\deploy\register.ps1` を管理者権限で一度実行する。`C:\apps\co2mini` と `C:\ProgramData\co2mini`、ログオン時に動くタスク `co2mini` を用意する。
2. `C:\ProgramData\co2mini\config.json` と `tokens.json` を置く。

設定が無いと `prepare` が落ちるので、置くまでは配備しても切り替わらない。

## 確かめ方

```sh
go vet ./... && go test ./... && GOOS=windows go vet ./...
```
