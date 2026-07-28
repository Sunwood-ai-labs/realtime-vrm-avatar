# RE:VOICE — Realtime VRM Avatar

OpenAI `gpt-realtime-2.1-mini` と VRM を組み合わせた、リアルタイム音声会話アプリです。
ブラウザから話しかけるとアバターが音声で応答し、返答音声の強さに合わせて口が動きます。

![Node.js](https://img.shields.io/badge/Node.js-20.19%2B-72e1cd)
![OpenAI](https://img.shields.io/badge/OpenAI-gpt--realtime--2.1--mini-ff6b35)
![License](https://img.shields.io/badge/license-MIT-edf2e8)

## 主な機能

- WebRTC による低遅延の音声入出力
- OpenAI `gpt-realtime-2.1-mini` のネイティブ speech-to-speech
- Semantic VAD による自然な発話区切りと割り込み
- VRM 0.x / 1.0 の表示、ドラッグ＆ドロップ差し替え
- ChatVRM の考え方を現行 API へ移植した自動瞬き、待機モーション、リップシンク
- ユーザー音声とアバター返答のリアルタイム字幕
- 声が出せない場面向けのテキスト入力
- API キーをブラウザへ渡さないサーバーサイド接続

## アーキテクチャ

```mermaid
flowchart LR
    Mic[ブラウザのマイク] -->|WebRTC audio| OAI[OpenAI Realtime API]
    OAI -->|WebRTC audio| Audio[音声再生]
    Audio --> Analyser[Web Audio Analyser]
    Analyser -->|音量 / 口形| VRM[VRM Avatar]
    Browser[React UI] -->|SDP only| Server[Express server]
    Server -->|SDP + session config\nserver-side API key| OAI
    OAI -->|Realtime events| Transcript[字幕 / 状態表示]
```

サーバーは公式ドキュメントで推奨されている WebRTC の
[unified interface](https://developers.openai.com/api/docs/guides/realtime-webrtc)
を使用します。ブラウザが作成した SDP をサーバーへ送り、サーバーだけが標準 API
キーを使って `/v1/realtime/calls` を呼び出します。

## セットアップ

必要なもの:

- Node.js 20.19 以上
- OpenAI API キー
- マイクを利用できる Chromium / Chrome / Edge / Safari

```bash
git clone --recurse-submodules https://github.com/Sunwood-ai-labs/realtime-vrm-avatar.git
cd realtime-vrm-avatar
npm install
cp .env.example .env
```

すでに clone 済みの場合は、先に `git submodule update --init --recursive` を実行してください。

`.env` に API キーを設定します。

```dotenv
OPENAI_API_KEY=sk-...
OPENAI_REALTIME_MODEL=gpt-realtime-2.1-mini
PORT=3000
```

起動:

```bash
npm run dev
```

ブラウザで <http://localhost:3000> を開き、「会話をはじめる」を押してマイクを許可してください。

本番ビルド:

```bash
npm run build
NODE_ENV=production npm start
```

## Docker Compose + Tailscale へデプロイ

この構成はアプリのコンテナを `127.0.0.1:3210` のみにバインドし、ホストの
[Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve) が HTTPS を終端します。
アプリのポートは LAN やインターネットへ直接公開されません。

前提:

- Docker Engine / Docker Desktop と `docker compose`
- Tailscale にログイン済みのホスト
- HTTPS が有効な tailnet
- `OPENAI_API_KEY` を設定した `.env`

Windows PowerShell では、同梱スクリプトでビルド、ヘルスチェック、Serve 設定まで実行できます。

```powershell
./scripts/deploy-tailscale.ps1
```

既定では次の経路になります。

```text
https://<device>.<tailnet>.ts.net:8449
  → Tailscale Serve
  → http://127.0.0.1:3210
  → Docker container :3000
```

手動で実行する場合:

```powershell
docker compose up -d --build --wait
tailscale serve --bg --https=8449 http://127.0.0.1:3210
```

状態確認:

```powershell
docker compose ps
docker compose logs --tail 100 app
tailscale serve status
```

アプリだけ停止する場合:

```powershell
docker compose down
```

Tailscale Serve のこのポートも停止する場合:

```powershell
tailscale serve --https=8449 off
```

## 使い方

1. 必要なら接続前にキャラクター名と人格を編集します。
2. 「会話をはじめる」を押し、マイクを許可します。
3. 普通の会話と同じように話しかけます。アバターの発話中に話し始めると割り込めます。
4. 既定では旭野テラが表示されます。別のモデルを一時的に使う場合は「VRM を変更」
   または画面への `.vrm` ドロップで差し替えます。

音声出力後は同じセッション内で voice を変更できない Realtime API の制約があるため、
現在は `marin` に固定しています。

## セキュリティ

- `.env` と `.env.*` は `.gitignore` で除外されています。
- `OPENAI_API_KEY` を `VITE_` 接頭辞の変数へ入れないでください。Vite はそれらをブラウザへ公開します。
- セッション生成エンドポイントには IP 単位の簡易レート制限があります。公開サービスでは認証、
  永続ストアを使った分散レート制限、安定した匿名化 safety identifier を追加してください。
- Realtime API の利用料金とレート制限は
  [`gpt-realtime-2.1-mini` のモデルページ](https://developers.openai.com/api/docs/models/gpt-realtime-2.1-mini)
  を確認してください。

## 開発

```bash
npm run lint
npm run test
npm run build
npm audit
```

テストは Realtime の主要イベントから UI 状態・字幕へ変換する処理を検証します。
CI でも lint、unit test、production build を実行します。

## ChatVRM との関係

このプロジェクトは ChatVRM の「3D キャラクター表示・自動瞬き・音声解析リップシンク」
という機構を参考にし、OpenAI Realtime API と現在の `@pixiv/three-vrm` 向けに新規実装
したものです。既定 VRM は
[Sunwood-ai-labs/asahino-tera-vrm](https://github.com/Sunwood-ai-labs/asahino-tera-vrm)
をサブモジュールとして参照し、ビルド時に同期します。待機 VRMA は MIT ライセンスの
[pixiv/ChatVRM](https://github.com/pixiv/ChatVRM) から再配布しています。詳細は
[`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) を参照してください。

## License

[MIT](LICENSE)
