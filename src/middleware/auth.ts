import { Request, Response, NextFunction } from 'express';
import { verifyToken } from '../utils/jwt';
import { revokedTokens } from '../utils/revokedTokens';

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;

  if (!authHeader?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required', details: {} });
    return;
  }

  const token = authHeader.substring(7);

  if (revokedTokens.has(token)) {
    res.status(401).json({ error: 'Token has been revoked', details: {} });
    return;
  }

  try {
    const payload = verifyToken(token);
    req.user = { id: payload.id, email: payload.email };
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token', details: {} });
  }
}
