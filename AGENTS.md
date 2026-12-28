# AGENTS.md — 複数AI並列開発ルール

このリポジトリは、`shared/` の契約を境界として複数AIで並列開発することを前提としています。

## ディレクトリ所有権

| 領域 | 担当 | 変更対象 |
| --- | --- | --- |
| 契約 | 先に確定（勝手に破壊的変更しない） | `shared/schema/`, `shared/fixtures/` |
| フロントエンド | Frontend担当 | `frontend/` |
| バックエンド | Backend担当 | `backend/` |
| 設計書 | 設計・全体調整 | `DESIGN.md`, `README.md`, `AGENTS.md` |

## 共通ルール

1. 座標系は `mm`、平面 `X-Y`、上方向 `Z`（Z-up）。Three.js表示時は `frontend/src/lib/coords.ts` のみで `m / Y-up` に変換する。
2. 建築モデルを変更する際は、必ず `backend/internal/model/validate.go` の検証を通す。
3. 版（revision）は上書きせず、新しい版として追加する。
4. 個人名・住所・連絡先はAI送信データに含めない。
5. `shared/` のスキーマを変更する場合は、`frontend/src/types/model.ts` と `backend/internal/model/types.go` を同時に更新する。
6. AIの呼び出しは `backend/internal/claude` に限定し、結果は `backend/internal/assist` で検証してから返す。APIキーをフロントエンドに置かない。
7. 診断のAI入力に、要望の発案者（顧客・会社）の区分や変更理由を含めない。
8. 配信はルートの `Dockerfile` による1イメージ、Cloud Run 1サービス（`familyhouse-app`）に統一する。`frontend/` と `backend/` はソースコードの置き場所であり、個別のDockerfile、Nginx設定、Cloud Runサービスを作らない。

## ローカル検証コマンド

- Backend: `cd backend && go test ./...`
- Frontend: `cd frontend && npm run build`
