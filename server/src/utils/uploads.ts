import fs from 'node:fs';
import path from 'node:path';
import { generateUuid } from './id';

export const UPLOADS_DIR = process.env.UPLOADS_DIR
  ? path.resolve(process.env.UPLOADS_DIR)
  : process.env.DATA_DIR
    ? path.join(path.resolve(process.env.DATA_DIR), 'uploads')
    : path.resolve(__dirname, '../../uploads');
export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5MB

const MIME_TO_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
};

const EXT_TO_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

export function ensureUploadsDir(): void {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

function detectImageMimeFromMagicBytes(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  // WebP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

export function saveUploadedImageBuffer(buffer: Buffer, declaredMime?: string): string {
  if (!buffer || buffer.length === 0) {
    throw new Error('画像ファイルが空です。');
  }
  if (buffer.length > MAX_IMAGE_SIZE_BYTES) {
    throw new Error('画像サイズは5MB以内にしてください。');
  }

  const detectedMime = detectImageMimeFromMagicBytes(buffer);
  const mime = detectedMime ?? (declaredMime && MIME_TO_EXT[declaredMime] ? declaredMime : null);

  if (!mime || !MIME_TO_EXT[mime]) {
    throw new Error('対応している画像形式は PNG / JPG / WebP のみです。');
  }

  ensureUploadsDir();
  const filename = `${generateUuid()}${MIME_TO_EXT[mime]}`;
  fs.writeFileSync(path.join(UPLOADS_DIR, filename), buffer);
  return `/uploads/${filename}`;
}

/**
 * ローカルアップロード画像（/uploads/xxx）を Base64 Data URI として読み込む（JSONエクスポート用）
 */
export function readUploadAsDataUri(imageUrl: string | null | undefined): string | null {
  if (!imageUrl || !imageUrl.startsWith('/uploads/')) return null;

  const filename = path.basename(imageUrl);
  if (!filename || filename !== imageUrl.slice('/uploads/'.length)) {
    return null;
  }

  const filePath = path.join(UPLOADS_DIR, filename);
  if (!fs.existsSync(filePath)) return null;

  const ext = path.extname(filename).toLowerCase();
  const mime = EXT_TO_MIME[ext];
  if (!mime) return null;

  const buffer = fs.readFileSync(filePath);
  return `data:${mime};base64,${buffer.toString('base64')}`;
}

/**
 * JSONインポート時の Base64 Data URI から画像ファイルを復元し、新しい /uploads/... URL を返す
 */
export function restoreImageFromDataUri(dataUri: string | null | undefined): string | null {
  if (!dataUri) return null;
  const match = dataUri.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;

  const [, mime, base64Body] = match;
  const buffer = Buffer.from(base64Body, 'base64');
  return saveUploadedImageBuffer(buffer, mime);
}
