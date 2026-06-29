import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { requireAuth } from '../middleware/auth';
import { formatConversation, formatMessage } from '../utils/formatters';
import { AppError } from '../middleware/errorHandler';

const router = Router();

const includeConversation = {
  item: { include: { owner: true } },
  participants: { include: { user: true } },
} as const;

// GET /chat/conversations
router.get('/conversations', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const conversations = await prisma.conversation.findMany({
      where: { participants: { some: { userId: req.user!.id } } },
      include: includeConversation,
      orderBy: { lastMessageAt: 'desc' },
    });
    res.json({ data: conversations.map((c) => formatConversation(c, req.user!.id)) });
  } catch (err) {
    next(err);
  }
});

// GET /chat/conversations/:id/messages
router.get('/conversations/:id/messages', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const conv = await prisma.conversation.findUnique({
      where: { id: req.params.id },
      include: { participants: true },
    });
    if (!conv) throw new AppError(404, 'Conversation not found');
    if (!conv.participants.some((p) => p.userId === req.user!.id)) throw new AppError(403, 'Forbidden');

    const messages = await prisma.message.findMany({
      where: { conversationId: req.params.id },
      orderBy: { createdAt: 'asc' },
    });

    res.json({ data: messages.map(formatMessage) });
  } catch (err) {
    next(err);
  }
});

// POST /chat/conversations
router.post('/conversations', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const schema = z.object({
      participantId: z.string().min(1),
      itemId: z.string().min(1),
      message: z.string().min(1),
    });

    const body = schema.safeParse(req.body);
    if (!body.success) throw new AppError(400, 'Invalid request body', body.error.flatten() as Record<string, unknown>);

    const { participantId, itemId, message } = body.data;
    const myId = req.user!.id;

    if (participantId === myId) throw new AppError(422, 'Cannot start a conversation with yourself');

    const [item, otherUser] = await Promise.all([
      prisma.item.findUnique({ where: { id: itemId }, include: { owner: true } }),
      prisma.user.findUnique({ where: { id: participantId } }),
    ]);
    if (!item) throw new AppError(404, 'Item not found');
    if (!otherUser) throw new AppError(404, 'User not found');

    // Return existing conversation if one already exists for this item between these two users
    const existing = await prisma.conversation.findFirst({
      where: {
        itemId,
        AND: [
          { participants: { some: { userId: myId } } },
          { participants: { some: { userId: participantId } } },
        ],
      },
      include: includeConversation,
    });

    if (existing) {
      await prisma.$transaction([
        prisma.message.create({ data: { conversationId: existing.id, senderId: myId, text: message } }),
        prisma.conversation.update({
          where: { id: existing.id },
          data: { lastMessage: message, lastMessageAt: new Date() },
        }),
        prisma.conversationParticipant.updateMany({
          where: { conversationId: existing.id, userId: { not: myId } },
          data: { unreadCount: { increment: 1 } },
        }),
      ]);

      const updated = await prisma.conversation.findUnique({
        where: { id: existing.id },
        include: includeConversation,
      });
      return res.status(201).json({ data: formatConversation(updated!, myId) });
    }

    // New conversation
    const conversation = await prisma.conversation.create({
      data: {
        itemId,
        lastMessage: message,
        lastMessageAt: new Date(),
        participants: {
          create: [
            { userId: myId, unreadCount: 0 },
            { userId: participantId, unreadCount: 1 },
          ],
        },
        messages: {
          create: { senderId: myId, text: message },
        },
      },
      include: includeConversation,
    });

    res.status(201).json({ data: formatConversation(conversation, myId) });
  } catch (err) {
    next(err);
  }
});

// POST /chat/conversations/:id/messages
router.post('/conversations/:id/messages', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const schema = z.object({ text: z.string().min(1) });
    const body = schema.safeParse(req.body);
    if (!body.success) throw new AppError(400, 'Invalid request body', body.error.flatten() as Record<string, unknown>);

    const conv = await prisma.conversation.findUnique({
      where: { id: req.params.id },
      include: { participants: true },
    });
    if (!conv) throw new AppError(404, 'Conversation not found');
    if (!conv.participants.some((p) => p.userId === req.user!.id)) throw new AppError(403, 'Forbidden');

    const myId = req.user!.id;
    const [message] = await prisma.$transaction([
      prisma.message.create({
        data: { conversationId: req.params.id, senderId: myId, text: body.data.text },
      }),
      prisma.conversation.update({
        where: { id: req.params.id },
        data: { lastMessage: body.data.text, lastMessageAt: new Date() },
      }),
      prisma.conversationParticipant.updateMany({
        where: { conversationId: req.params.id, userId: { not: myId } },
        data: { unreadCount: { increment: 1 } },
      }),
    ]);

    res.status(201).json({ data: formatMessage(message) });
  } catch (err) {
    next(err);
  }
});

// PATCH /chat/conversations/:id/read
router.patch('/conversations/:id/read', requireAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const conv = await prisma.conversation.findUnique({
      where: { id: req.params.id },
      include: { participants: true },
    });
    if (!conv) throw new AppError(404, 'Conversation not found');
    if (!conv.participants.some((p) => p.userId === req.user!.id)) throw new AppError(403, 'Forbidden');

    const myId = req.user!.id;
    await prisma.$transaction([
      prisma.conversationParticipant.updateMany({
        where: { conversationId: req.params.id, userId: myId },
        data: { unreadCount: 0 },
      }),
      prisma.message.updateMany({
        where: { conversationId: req.params.id, senderId: { not: myId } },
        data: { read: true },
      }),
    ]);

    res.json({ data: null, message: 'Conversation marked as read' });
  } catch (err) {
    next(err);
  }
});

export default router;
