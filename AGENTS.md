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

## ローカル検証コマンド

- Backend: `cd backend && go test ./...`
- Frontend: `cd frontend && npm run build`
