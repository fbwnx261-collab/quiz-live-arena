# QUIZ LIVE ARENA — リアルタイムクイズ大会Webアプリ

出題者1名・投影モニター・回答者（スマートフォン最大30名程度）でリアルタイムに遊べるクイズ大会Webアプリです。

## プロジェクト構成（モノレポ）

- `shared/types.ts` : フロントエンド・バックエンド共有の型定義・ステートマシン定義
- `server/` : Express + Socket.IO + SQLite（Node.js標準組み込み `node:sqlite`）サーバー（ポート `3001` / `0.0.0.0` バインド）
- `client/` : React + Vite + TypeScript + Tailwind CSS フロントエンド（ポート `5173` / `0.0.0.0` バインド）

## 画面ルーティング

| パス | 用途 |
| --- | --- |
| `/` | トップページ（新規ルーム作成、ルームコード参加、問題セット管理導線） |
| `/host/:roomId` | 出題者・操作画面（`hostToken` を `localStorage` に保存） |
| `/monitor/:roomId` | 投影用スクリーン画面（操作ボタン・正解ネタバレなし） |
| `/play/:roomId` | 回答者画面（スマホ最適化、`sessionToken` で自動復帰） |

## ドキュメント

- [操作説明書（MANUAL.md）](./MANUAL.md) : 事前準備・当日進行・複数人ホスト・チーム戦2モード・結果書き出し・トラブル対処法
- [デプロイ手順書（DEPLOY.md）](./DEPLOY.md) : 会場でスマホだけで使うためのクラウド公開手順

## セットアップと起動

> 前提：Node.js 22.5+（推奨：v22 LTS / v26）がインストールされていること
> ※Windows PowerShell で `npm` が実行ポリシーによりブロックされる場合は `npm.cmd install` / `npm.cmd run dev` を使用してください。

```bash
# 依存関係の一括インストール
npm install

# サーバー＆フロントエンドを1コマンドで同時起動
npm run dev
```

起動後、PCからは `http://localhost:5173`、同一Wi-Fi上のスマートフォンからはホスト画面／モニター画面に表示されるQRコード（`http://<ローカルIP>:5173/play/<ルームコード>`）からアクセスできます。
