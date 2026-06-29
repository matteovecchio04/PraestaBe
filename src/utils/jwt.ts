import jwt from 'jsonwebtoken';

const SECRET = process.env.JWT_SECRET || 'praesta-dev-secret-change-in-production';

export interface JwtPayload {
  id: string;
  email: string;
  iat?: number;
  exp?: number;
}

export function signToken(payload: Pick<JwtPayload, 'id' | 'email'>): string {
  return jwt.sign(payload, SECRET, { expiresIn: '7d' });
}

export function verifyToken(token: string): JwtPayload {
  return jwt.verify(token, SECRET) as JwtPayload;
}
