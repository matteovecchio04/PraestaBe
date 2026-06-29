import { Router, Request, Response, NextFunction } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { signToken } from '../utils/jwt';
import { revokedTokens } from '../utils/revokedTokens';
import { requireAuth } from '../middleware/auth';
import { formatUser } from '../utils/formatters';
import { AppError } from '../middleware/errorHandler';

const router = Router();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const registerSchema = z.object({
  name: z.string().min(1).max(100),
  email: z.string().email(),
  password: z.string().min(6),
});

// POST /auth/login
router.post('/login', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const body = loginSchema.safeParse(req.body);
    if (!body.success) throw new AppError(400, 'Invalid request body', body.error.flatten() as Record<string, unknown>);

    const { email, password } = body.data;
    const user = await prisma.user.findUnique({ where: { email } });

    if (!user || !(await bcrypt.compare(password, user.password))) {
      throw new AppError(401, 'Invalid email or password');
    }

    const token = signToken({ id: user.id, email: user.email });
    res.json({ data: { token, user: formatUser(user) } });
  } catch (err) {
    next(err);
  }
});

// POST /auth/register
router.post('/register', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const body = registerSchema.safeParse(req.body);
    if (!body.success) throw new AppError(400, 'Invalid request body', body.error.flatten() as Record<string, unknown>);

    const { name, email, password } = body.data;

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) throw new AppError(409, 'Email already in use');

    const hashedPassword = await bcrypt.hash(password, 12);
    const now = new Date();
    const memberSince = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

    const user = await prisma.user.create({
      data: { name, email, password: hashedPassword, memberSince },
    });

    const token = signToken({ id: user.id, email: user.email });
    res.status(201).json({ data: { token, user: formatUser(user) } });
  } catch (err) {
    next(err);
  }
});

// POST /auth/logout
router.post('/logout', requireAuth, (req: Request, res: Response) => {
  const token = req.headers.authorization!.substring(7);
  revokedTokens.add(token);
  res.json({ data: null, message: 'Logged out successfully' });
});

// GET /auth/me
router.get('/me', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!user) throw new AppError(404, 'User not found');

    const token = req.headers.authorization!.substring(7);
    res.json({ data: { token, user: formatUser(user) } });
  } catch (err) {
    next(err);
  }
});

// POST /auth/refresh
router.post('/refresh', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!user) throw new AppError(404, 'User not found');

    const oldToken = req.headers.authorization!.substring(7);
    revokedTokens.add(oldToken);

    const token = signToken({ id: user.id, email: user.email });
    res.json({ data: { token, user: formatUser(user) } });
  } catch (err) {
    next(err);
  }
});

export default router;
