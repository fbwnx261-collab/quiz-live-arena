import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import { getDbPath, initDatabase } from './db/database';
import { questionSetsRouter } from './routes/questionSets';
import { createRoomsRouter } from './routes/rooms';
import { uploadsRouter } from './routes/uploads';
import { createSocketServer, QuizSocketServer } from './socket';
import { getLocalIpv4Address, rememberPublicBaseUrlFromHeaders } from './utils/network';
import { ensureUploadsDir, UPLOADS_DIR } from './utils/uploads';

const HOST = '0.0.0.0';
const PORT = Number(process.env.PORT || 3001);

// ビルド済みフロントエンド（client/dist）の探索（ts-node/tsx 実行時 & tsc ビルド後実行時の両対応）
function resolveClientDistDir(): string | null {
  const candidates = [
    path.resolve(__dirname, '../../../client/dist'),
    path.resolve(__dirname, '../../../../client/dist'),
    path.resolve(process.cwd(), 'client/dist'),
    path.resolve(process.cwd(), '../client/dist'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'index.html'))) {
      return dir;
    }
  }
  return null;
}

// SQLite データベース & 画像アップロードディレクトリ初期化
initDatabase();
ensureUploadsDir();

const app = express();
app.set('trust proxy', 1);

let ioInstance: QuizSocketServer | null = null;

app.use(cors({ origin: '*' }));
app.use(express.json({ limit: '25mb' }));

// リクエストヘッダーから本番公開URL（https://〜）を自動学習（QRコード生成用）
app.use((req, _res, next) => {
  rememberPublicBaseUrlFromHeaders(req.headers);
  next();
});

// アップロード画像の静的配信
app.use('/uploads', express.static(UPLOADS_DIR, { maxAge: '7d' }));

// ヘルスチェック
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    env: process.env.NODE_ENV || 'development',
    serverTime: Date.now(),
    localIp: getLocalIpv4Address(),
  });
});

// REST API ルート
app.use('/api/uploads', uploadsRouter);
app.use('/api/rooms', createRoomsRouter(() => ioInstance));
app.use('/api/question-sets', questionSetsRouter);

// 本番モード（または client/dist が存在する場合）はフロントエンドSPAも同一サーバーから配信
const clientDistDir = resolveClientDistDir();
const shouldServeClient = process.env.NODE_ENV === 'production' || process.env.SERVE_CLIENT === 'true';

if (shouldServeClient && clientDistDir) {
  app.use(express.static(clientDistDir, { index: false }));

  app.get('*', (req, res, next) => {
    if (
      req.path.startsWith('/api/') ||
      req.path.startsWith('/uploads/') ||
      req.path.startsWith('/socket.io/')
    ) {
      next();
      return;
    }
    res.sendFile(path.join(clientDistDir, 'index.html'));
  });
}

// HTTP + Socket.IO サーバー起動
const httpServer = http.createServer(app);
ioInstance = createSocketServer(httpServer);

httpServer.listen(PORT, HOST, () => {
  const lanIp = getLocalIpv4Address();
  console.log('======================================================');
  console.log('  Quiz Live Server (Express + Socket.IO + SQLite)');
  console.log(`  Mode:    ${shouldServeClient && clientDistDir ? 'PRODUCTION (Single Server)' : 'DEVELOPMENT (API + WS)'}`);
  console.log(`  Local:   http://localhost:${PORT}`);
  console.log(`  Network: http://${lanIp}:${PORT}`);
  console.log(`  DB Path: ${getDbPath()}`);
  console.log(`  Uploads: ${UPLOADS_DIR}`);
  if (shouldServeClient && clientDistDir) {
    console.log(`  Client:  ${clientDistDir}`);
  }
  console.log('======================================================');
});
