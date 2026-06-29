import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { requireAuth } from '../middleware/auth';
import { formatItem } from '../utils/formatters';
import { AppError } from '../middleware/errorHandler';

const router = Router();

const VALID_CATEGORIES = [
  'electronics', 'sports', 'tools', 'events',
  'photography', 'travel', 'music', 'garden',
] as const;

const VALID_CONDITIONS = ['Eccellente', 'Ottimo', 'Buono', 'Discreto'] as const;

const itemSchema = z.object({
  title: z.string().min(1).max(200),
  description: z.string().min(1),
  category: z.enum(VALID_CATEGORIES),
  images: z.array(z.string()).default([]),
  pricePerDay: z.number().positive(),
  deposit: z.number().min(0).default(0),
  location: z.string().min(1),
  available: z.boolean().default(true),
  tags: z.array(z.string()).default([]),
  condition: z.enum(VALID_CONDITIONS).default('Buono'),
  minDays: z.number().int().positive().default(1),
  maxDays: z.number().int().positive().default(30),
});

const includeOwner = { owner: true } as const;

// GET /items/featured  — must be before /:id
router.get('/featured', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const items = await prisma.item.findMany({
      where: { available: true },
      include: includeOwner,
      orderBy: { rating: 'desc' },
      take: 12,
    });
    res.json({ data: items.map(formatItem) });
  } catch (err) {
    next(err);
  }
});

// GET /items/search  — must be before /:id
router.get('/search', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { q, category, priceMax, available } = req.query;
    const where: Record<string, unknown> = {};

    if (q && typeof q === 'string' && q.trim()) {
      where.OR = [
        { title: { contains: q.trim() } },
        { description: { contains: q.trim() } },
      ];
    }

    if (category && typeof category === 'string' && VALID_CATEGORIES.includes(category as typeof VALID_CATEGORIES[number])) {
      where.category = category;
    }

    if (priceMax) {
      const max = parseFloat(priceMax as string);
      if (!isNaN(max)) where.pricePerDay = { lte: max };
    }

    if (available !== undefined) {
      where.available = available === 'true';
    }

    const items = await prisma.item.findMany({
      where,
      include: includeOwner,
      orderBy: { createdAt: 'desc' },
    });

    res.json({ data: items.map(formatItem) });
  } catch (err) {
    next(err);
  }
});

// GET /items
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { category, q, page = '1', limit = '20' } = req.query;

    const pageNum = Math.max(1, parseInt(page as string) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit as string) || 20));
    const skip = (pageNum - 1) * limitNum;

    const where: Record<string, unknown> = {};

    if (category && typeof category === 'string' && VALID_CATEGORIES.includes(category as typeof VALID_CATEGORIES[number])) {
      where.category = category;
    }

    if (q && typeof q === 'string' && q.trim()) {
      where.OR = [
        { title: { contains: q.trim() } },
        { description: { contains: q.trim() } },
      ];
    }

    const [items, total] = await Promise.all([
      prisma.item.findMany({ where, include: includeOwner, orderBy: { createdAt: 'desc' }, skip, take: limitNum }),
      prisma.item.count({ where }),
    ]);

    res.json({
      data: items.map(formatItem),
      meta: { total, page: pageNum, limit: limitNum, totalPages: Math.ceil(total / limitNum) },
    });
  } catch (err) {
    next(err);
  }
});

// GET /items/:id
router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const item = await prisma.item.findUnique({ where: { id: req.params.id }, include: includeOwner });
    if (!item) throw new AppError(404, 'Item not found');
    res.json({ data: formatItem(item) });
  } catch (err) {
    next(err);
  }
});

// POST /items
router.post('/', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const body = itemSchema.safeParse(req.body);
    if (!body.success) throw new AppError(422, 'Validation failed', body.error.flatten() as Record<string, unknown>);

    const { images, tags, ...rest } = body.data;
    if (rest.minDays > rest.maxDays) throw new AppError(422, 'minDays cannot exceed maxDays');

    const item = await prisma.item.create({
      data: { ...rest, images: JSON.stringify(images), tags: JSON.stringify(tags), ownerId: req.user!.id },
      include: includeOwner,
    });

    res.status(201).json({ data: formatItem(item) });
  } catch (err) {
    next(err);
  }
});

// PUT /items/:id
router.put('/:id', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const existing = await prisma.item.findUnique({ where: { id: req.params.id } });
    if (!existing) throw new AppError(404, 'Item not found');
    if (existing.ownerId !== req.user!.id) throw new AppError(403, 'Forbidden');

    const body = itemSchema.partial().safeParse(req.body);
    if (!body.success) throw new AppError(422, 'Validation failed', body.error.flatten() as Record<string, unknown>);

    const { images, tags, ...rest } = body.data;
    const updateData: Record<string, unknown> = { ...rest };
    if (images !== undefined) updateData.images = JSON.stringify(images);
    if (tags !== undefined) updateData.tags = JSON.stringify(tags);

    const item = await prisma.item.update({
      where: { id: req.params.id },
      data: updateData,
      include: includeOwner,
    });

    res.json({ data: formatItem(item) });
  } catch (err) {
    next(err);
  }
});

// DELETE /items/:id
router.delete('/:id', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const existing = await prisma.item.findUnique({ where: { id: req.params.id } });
    if (!existing) throw new AppError(404, 'Item not found');
    if (existing.ownerId !== req.user!.id) throw new AppError(403, 'Forbidden');

    await prisma.item.delete({ where: { id: req.params.id } });
    res.json({ data: null, message: 'Item deleted' });
  } catch (err) {
    next(err);
  }
});

export default router;
