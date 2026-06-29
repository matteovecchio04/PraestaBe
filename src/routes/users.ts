import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import multer from 'multer';
import path from 'path';
import { prisma } from '../lib/prisma';
import { requireAuth } from '../middleware/auth';
import { formatUser, formatItem, formatReview } from '../utils/formatters';
import { AppError } from '../middleware/errorHandler';

const router = Router();

const storage = multer.diskStorage({
  destination: 'uploads/avatars/',
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (/^image\/(jpeg|png|webp|gif)$/.test(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Only image files (jpeg, png, webp, gif) are allowed'));
    }
  },
});

const updateProfileSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  location: z.string().max(200).optional(),
  bio: z.string().max(1000).optional(),
  responseTime: z.string().max(50).optional(),
});

// /me routes MUST be registered before /:id — otherwise "me" is treated as an id param.

// POST /users/me/avatar
router.post(
  '/me/avatar',
  requireAuth,
  upload.single('avatar'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!req.file) throw new AppError(400, 'No file uploaded');

      const avatarUrl = `${req.protocol}://${req.get('host')}/uploads/avatars/${req.file.filename}`;

      const user = await prisma.user.update({
        where: { id: req.user!.id },
        data: { avatar: avatarUrl },
      });

      res.json({ data: formatUser(user) });
    } catch (err) {
      next(err);
    }
  }
);

// PUT /users/me
router.put('/me', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const body = updateProfileSchema.safeParse(req.body);
    if (!body.success) throw new AppError(422, 'Validation failed', body.error.flatten() as Record<string, unknown>);

    const user = await prisma.user.update({
      where: { id: req.user!.id },
      data: body.data,
    });

    res.json({ data: formatUser(user) });
  } catch (err) {
    next(err);
  }
});

// GET /users/:id/items
router.get('/:id/items', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const items = await prisma.item.findMany({
      where: { ownerId: req.params.id },
      include: { owner: true },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ data: items.map(formatItem) });
  } catch (err) {
    next(err);
  }
});

// GET /users/:id/reviews
router.get('/:id/reviews', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const reviews = await prisma.review.findMany({
      where: { targetId: req.params.id },
      include: { author: true },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ data: reviews.map(formatReview) });
  } catch (err) {
    next(err);
  }
});

// GET /users/:id
router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!user) throw new AppError(404, 'User not found');
    res.json({ data: formatUser(user) });
  } catch (err) {
    next(err);
  }
});

export default router;
