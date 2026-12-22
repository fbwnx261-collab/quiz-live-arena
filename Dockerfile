# Node.js 24 LTS（組み込み node:sqlite 対応・ネイティブビルド不要）
FROM node:24-slim

WORKDIR /app

# 依存関係定義のみ先にコピーしてキャッシュ効率を最適化
COPY package.json package-lock.json ./
COPY server/package.json ./server/package.json
COPY client/package.json ./client/package.json

RUN npm ci

# ソースコードをコピーしてサーバー＆フロントエンドを一括ビルド
COPY shared ./shared
COPY server ./server
COPY client ./client

RUN npm run build

ENV NODE_ENV=production
ENV PORT=3001
ENV DATA_DIR=/app/data

RUN mkdir -p /app/data/uploads

EXPOSE 3001

CMD ["node", "server/dist/server/src/index.js"]
