# FamilyHouse3DMock

戸建て住宅リフォームの商談前に、現況と改修案を同じ視点の2D図面・3Dモックで比較するためのWebアプリです。
設計の全体像は [DESIGN.md](./DESIGN.md) を参照してください。

## ディレクトリ構成

```text
familyHouse3DMock/
├── DESIGN.md                 # 全体設計書
├── AGENTS.md                 # 複数AI並列開発ルール
├── shared/
│   ├── schema/               # 建築モデル JSON Schema
│   └── fixtures/             # サンプル住宅データ（現況・改修案）
├── backend/                  # Go API（標準ライブラリのみ・Firestore移行前のメモリ実装）
└── frontend/                 # Vite / React / TypeScript / Three.js
```

## ローカル起動手順

必要なもの: **Go 1.22+**、**Node.js 20+**（npm含む）

### 1. バックエンド（Go API）を起動

Windows PowerShell:
```powershell
cd backend
go test ./...
go run ./cmd/server
```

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

## 現在のローカル版でできること

- 現況（独立したキッチン＋ダイニング）と改修案（間仕切り撤去・床材統一・カウンター追加）の切り替え比較
- 3D回転・ズーム・平行移動・同一視点の維持・壁の低表示モード・視点保存/復元
- 2D SVG図面と3Dモックの選択連動、寸法線表示切替、部材プロパティ確認
- 顧客向け提案モード（編集UI・社内向け操作を非表示、免責表記を表示）
- Goバックエンドによる建築モデル検証（単位・寸法正負・壁重複・開口部はみ出し/重複）

## まだ含まれていないもの（次の段階）

- Firestore / Firebase Authentication への接続
- AIチャット連携（変更Patch生成・並列レビュー）
- Cloud Run 2サービス分離デプロイ用 Dockerfile / Terraform
- DXF出力
