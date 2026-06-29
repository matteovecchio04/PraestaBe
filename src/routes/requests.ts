import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { requireAuth } from '../middleware/auth';
import { formatRequest } from '../utils/formatters';
import { AppError } from '../middleware/errorHandler';

const router = Router();

const includeRelations = {
  item: { include: { owner: true } },
  borrower: true,
} as const;

function daysBetween(start: string, end: string): number {
  return Math.ceil((new Date(end).getTime() - new Date(start).getTime()) / 86_400_000);
}

const createSchema = z.object({
  itemId: z.string().min(1),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'startDate must be YYYY-MM-DD'),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'endDate must be YYYY-MM-DD'),
  message: z.string().optional(),
});

// GET /requests/mine — before /:id
router.get('/mine', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const requests = await prisma.borrowRequest.findMany({
      where: { borrowerId: req.user!.id },
      include: includeRelations,
      orderBy: { createdAt: 'desc' },
    });
    res.json({ data: requests.map(formatRequest) });
  } catch (err) {
    next(err);
  }
});

// GET /requests/loans — before /:id
router.get('/loans', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const requests = await prisma.borrowRequest.findMany({
      where: { item: { ownerId: req.user!.id } },
      include: includeRelations,
      orderBy: { createdAt: 'desc' },
    });
    res.json({ data: requests.map(formatRequest) });
  } catch (err) {
    next(err);
  }
});

// POST /requests
router.post('/', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const body = createSchema.safeParse(req.body);
    if (!body.success) throw new AppError(400, 'Invalid request body', body.error.flatten() as Record<string, unknown>);

    const { itemId, startDate, endDate, message } = body.data;

    const item = await prisma.item.findUnique({ where: { id: itemId }, include: { owner: true } });
    if (!item) throw new AppError(404, 'Item not found');
    if (!item.available) throw new AppError(422, 'Item is not available for borrowing');
    if (item.ownerId === req.user!.id) throw new AppError(422, 'You cannot borrow your own item');

    const days = daysBetween(startDate, endDate);
    if (days <= 0) throw new AppError(422, 'End date must be after start date');
    if (days < item.minDays) throw new AppError(422, `Minimum rental period is ${item.minDays} day(s)`);
    if (days > item.maxDays) throw new AppError(422, `Maximum rental period is ${item.maxDays} day(s)`);

    const totalPrice = Math.round(item.pricePerDay * days * 100) / 100;

    const request = await prisma.borrowRequest.create({
      data: { itemId, borrowerId: req.user!.id, startDate, endDate, message, totalPrice, status: 'pending' },
      include: includeRelations,
    });

    res.status(201).json({ data: formatRequest(request) });
  } catch (err) {
    next(err);
  }
});

// GET /requests/:id
router.get('/:id', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const request = await prisma.borrowRequest.findUnique({
      where: { id: req.params.id },
      include: includeRelations,
    });
    if (!request) throw new AppError(404, 'Request not found');

    const uid = req.user!.id;
    if (request.borrowerId !== uid && request.item.ownerId !== uid) throw new AppError(403, 'Forbidden');

    res.json({ data: formatRequest(request) });
  } catch (err) {
    next(err);
  }
});

// PATCH /requests/:id/accept
router.patch('/:id/accept', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const request = await prisma.borrowRequest.findUnique({
      where: { id: req.params.id },
      include: includeRelations,
    });
    if (!request) throw new AppError(404, 'Request not found');
    if (request.item.ownerId !== req.user!.id) throw new AppError(403, 'Forbidden');
    if (request.status !== 'pending') throw new AppError(422, 'Only pending requests can be accepted');

    const [updated] = await prisma.$transaction([
      prisma.borrowRequest.update({
        where: { id: req.params.id },
        data: { status: 'accepted' },
        include: includeRelations,
      }),
      prisma.item.update({ where: { id: request.itemId }, data: { available: false } }),
    ]);

    res.json({ data: formatRequest(updated) });
  } catch (err) {
    next(err);
  }
});

// PATCH /requests/:id/reject
router.patch('/:id/reject', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const request = await prisma.borrowRequest.findUnique({
      where: { id: req.params.id },
      include: includeRelations,
    });
    if (!request) throw new AppError(404, 'Request not found');
    if (request.item.ownerId !== req.user!.id) throw new AppError(403, 'Forbidden');
    if (request.status !== 'pending') throw new AppError(422, 'Only pending requests can be rejected');

    const updated = await prisma.borrowRequest.update({
      where: { id: req.params.id },
      data: { status: 'rejected' },
      include: includeRelations,
    });

    res.json({ data: formatRequest(updated) });
  } catch (err) {
    next(err);
  }
});

// PATCH /requests/:id/cancel
router.patch('/:id/cancel', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const request = await prisma.borrowRequest.findUnique({
      where: { id: req.params.id },
      include: includeRelations,
    });
    if (!request) throw new AppError(404, 'Request not found');
    if (request.borrowerId !== req.user!.id) throw new AppError(403, 'Forbidden');
    if (!['pending', 'accepted'].includes(request.status)) {
      throw new AppError(422, 'This request cannot be cancelled');
    }

    if (request.status === 'accepted') {
      const [updated] = await prisma.$transaction([
        prisma.borrowRequest.update({
          where: { id: req.params.id },
          data: { status: 'cancelled' },
          include: includeRelations,
        }),
        prisma.item.update({ where: { id: request.itemId }, data: { available: true } }),
      ]);
      res.json({ data: formatRequest(updated) });
    } else {
      const updated = await prisma.borrowRequest.update({
        where: { id: req.params.id },
        data: { status: 'cancelled' },
        include: includeRelations,
      });
      res.json({ data: formatRequest(updated) });
    }
  } catch (err) {
    next(err);
  }
});

// PATCH /requests/:id/complete
router.patch('/:id/complete', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const request = await prisma.borrowRequest.findUnique({
      where: { id: req.params.id },
      include: includeRelations,
    });
    if (!request) throw new AppError(404, 'Request not found');

    const uid = req.user!.id;
    if (request.borrowerId !== uid && request.item.ownerId !== uid) throw new AppError(403, 'Forbidden');
    if (request.status !== 'accepted') throw new AppError(422, 'Only accepted requests can be completed');

    const [updated] = await prisma.$transaction([
      prisma.borrowRequest.update({
        where: { id: req.params.id },
        data: { status: 'completed' },
        include: includeRelations,
      }),
      prisma.item.update({ where: { id: request.itemId }, data: { available: true } }),
    ]);

    res.json({ data: formatRequest(updated) });
  } catch (err) {
    next(err);
  }
});

export default router;
