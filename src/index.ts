import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import { errorHandler } from './middleware/errorHandler';
import authRouter from './routes/auth';
import itemsRouter from './routes/items';
import requestsRouter from './routes/requests';
import usersRouter from './routes/users';
import chatRouter from './routes/chat';

// Ensure upload directories exist before multer tries to write to them
fs.mkdirSync('uploads/avatars', { recursive: true });

const app = express();
const PORT = process.env.PORT || 8000;

app.use(
  cors({
    origin: ['http://localhost:5173', 'http://localhost:3000', 'http://localhost:5174'],
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    credentials: true,
  })
);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve uploaded avatars as static files
app.use('/uploads', express.static(path.resolve('uploads')));

// API routes
app.use('/api/auth', authRouter);
app.use('/api/items', itemsRouter);
app.use('/api/requests', requestsRouter);
app.use('/api/users', usersRouter);
app.use('/api/chat', chatRouter);

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Global error handler — must be last
app.use(errorHandler);

app.listen(PORT, () => {
  console.log(`\n🚀  Praesta API is running`);
  console.log(`    http://localhost:${PORT}/api\n`);
});

export default app;
