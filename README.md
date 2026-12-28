# FamilyHouse3DMock

戸建て住宅リフォームの簡易な提案補助アプリです。部屋の概要から現況を作り、要望と提案の整理、改修案の作成、メリット・デメリットの診断、2D/3Dでの比較表示までを行います。
設計の全体像は [DESIGN.md](./DESIGN.md) を参照してください。

## ディレクトリ構成

```text
familyHouse3DMock/
├── DESIGN.md                 # 全体設計書
├── AGENTS.md                 # 複数AI並列開発ルール
├── shared/
│   ├── schema/               # 建築モデル JSON Schema
│   └── fixtures/             # サンプル住宅データ（現況・改修案）
├── backend/                  # Go API（ローカルJSON保存・IAP環境ではFirestore）
└── frontend/                 # Vite / React / TypeScript / Three.js
```

`frontend/` と `backend/` はソースコードの置き場所です。配信時はルートの `Dockerfile` で1つのイメージにまとめ、Cloud Runの1サービスで動かします。

## Dockerで起動する場合

Cloud Runと同じイメージを、画面とAPIを1つにまとめた状態で動かします。Docker Desktopを起動し、リポジトリ直下で実行します。

```powershell
docker build -t familyhouse-app:local .
docker run --rm --name familyhouse-local -p 127.0.0.1:8080:8080 -e AUTH_MODE=off -e LISTEN_ADDR=0.0.0.0 familyhouse-app:local
```

`backend server listening` と出たら `http://localhost:8080` を開きます。AIを使う場合は、`$env:ANTHROPIC_API_KEY` を設定したうえで、イメージ名の前に `-e ANTHROPIC_API_KEY` を追加します。

- `LISTEN_ADDR` を省略すると、コンテナの外から接続できません。
- 認証がないため、`-p` の `127.0.0.1:` は外さないでください。外すと同じネットワークの端末からも開けます。
- 作成した案件はコンテナの停止時に消えます。残したい場合は、次の開発用の手順か `start-local.bat` を使います。

## 開発用の起動手順

コードの変更をすぐ画面に反映したいときに使います。`start-local.bat` でまとめて起動することもできます。

必要なもの: **Go 1.26+**、**Node.js 20+**（npm含む）

### 1. バックエンド（Go API）を起動

Windows PowerShell:
```powershell
cd backend
go test ./...
$env:ANTHROPIC_API_KEY = "取得したAPIキー"
go run ./cmd/server
```

| 環境変数 | 内容 |
| --- | --- |
| `ANTHROPIC_API_KEY` | Claude APIキー。未設定でも起動できるが、AI機能は簡易版になる |
| `ANTHROPIC_MODEL` | 使用モデル（省略時は `claude-opus-5-6`） |
| `DATA_DIR` | 案件の保存先（省略時は `backend/data`） |

概要文、間取り、要望・提案の内容がClaude APIに送信されます。氏名、住所、連絡先は入力しないでください。案件名は送信しません。

macOS / Linux:
```bash
cd backend
go test ./...
go run ./cmd/server
```

デフォルトで `http://127.0.0.1:8080` で起動します。
`shared/fixtures/sample-project.json` を自動読み込みします（別パスを使う場合は環境変数 `SAMPLE_FIXTURE_PATH` を指定）。

### 2. フロントエンド（Vite）を起動

別のターミナルで実行してください。

Windows PowerShell / macOS / Linux 共通:
```bash
cd frontend
npm install
npm run dev
```

ブラウザで `http://localhost:5173` を開きます。
Vite の開発プロキシにより `/api/*` は `http://127.0.0.1:8080` へ転送されます。

## 主なAPIエンドポイント

| メソッド | パス | 内容 |
| --- | --- | --- |
| GET | `/api/health` | 死活確認 |
| GET | `/api/projects` | 案件一覧 |
| GET | `/api/projects/{projectId}` | 案件詳細（版・保存視点を含む） |
| POST | `/api/projects/{projectId}/revisions` | 新しい版の保存（検証＋楽観的ロック） |
| POST | `/api/projects/{projectId}/viewpoints` | 3D視点の保存 |
| POST | `/api/validate` | 建築モデルJSONの整合性検証 |
| GET | `/api/perspectives` | 検討する視点の一覧 |
| POST | `/api/projects` | 案件の作成 |
| POST | `/api/layout` | 概要文から現況の下書きを作成（保存しない） |
| PUT | `/api/projects/{projectId}/brief` | 概要文、要望・提案の保存 |
| POST | `/api/projects/{projectId}/suggestions` | 足りない視点の提案 |
| POST | `/api/projects/{projectId}/plan` | 改修案の変更一覧を作成（保存しない） |
| POST | `/api/projects/{projectId}/diagnoses` | 最新の改修案を診断 |
| PUT | `/api/projects/{projectId}/diagnoses/{diagnosisId}/review` | 顧客に見せる項目の確認 |

## 現在のローカル版でできること

- 部屋の概要文からの現況作成と、文章による修正
- お客さんの要望と会社の提案の整理、足りない視点の提案
- AIまたは図面操作による改修案の作成
- 根拠付きのメリット・デメリット診断（提案画面のデメリットはアコーディオン表示）
- 案件ごとのファイル保存
- 現況（独立したキッチン＋ダイニング）と改修案（間仕切り撤去・床材統一・カウンター追加）の切り替え比較
- 3D回転・ズーム・平行移動・同一視点の維持・壁の低表示モード・視点保存/復元
- 2D SVG図面と3Dモックの選択連動、寸法線表示切替、部材プロパティ確認
- 顧客向け提案モード（編集UI・社内向け操作を非表示、免責表記を表示）
- Goバックエンドによる建築モデル検証（単位・寸法正負・壁重複・開口部はみ出し/重複）

## まだ含まれていないもの（次の段階）


- 別のAIによる診断の並列レビュー
- 図面・写真の読み取り、数値による寸法編集

- DXF出力

## クラウド配信

[デプロイ手順](DEPLOY.md) に従い、ルートの Dockerfile で React と Go を1サービスにまとめます。Cloud Run の標準URLを直接IAPで保護します。ローカル開発は start-local.bat で起動できます。
