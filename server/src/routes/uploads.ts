import { Router } from 'express';
import multer from 'multer';
import { MAX_IMAGE_SIZE_BYTES, saveUploadedImageBuffer } from '../utils/uploads';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_IMAGE_SIZE_BYTES,
  },
});

export const uploadsRouter = Router();

/**
 * POST /api/uploads/image
 * 問題用画像のアップロード（PNG/JPG/WebP、上限5MB）
 */
uploadsRouter.post('/image', (req, res) => {
  upload.single('image')(req, res, (err: unknown) => {
    if (err) {
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        res.status(400).json({ error: '画像サイズは5MB以内にしてください。' });
        return;
      }
      const message = err instanceof Error ? err.message : '画像のアップロードに失敗しました。';
      res.status(400).json({ error: message });
      return;
    }

    if (!req.file) {
      res.status(400).json({ error: '画像ファイルが指定されていません。' });
      return;
    }

    try {
      const imageUrl = saveUploadedImageBuffer(req.file.buffer, req.file.mimetype);
      res.status(201).json({ imageUrl });
    } catch (error) {
      const message = error instanceof Error ? error.message : '画像の保存に失敗しました。';
      res.status(400).json({ error: message });
    }
  });
});
