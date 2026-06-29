import {
  User,
  Item,
  BorrowRequest,
  Review,
  Conversation,
  Message,
  ConversationParticipant,
} from '@prisma/client';

export function formatUser(user: User) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    avatar: user.avatar,
    location: user.location,
    bio: user.bio,
    rating: user.rating,
    reviewCount: user.reviewCount,
    memberSince: user.memberSince,
    verified: user.verified,
    responseRate: user.responseRate,
    responseTime: user.responseTime,
  };
}

export function formatItem(item: Item & { owner: User }) {
  return {
    id: item.id,
    title: item.title,
    description: item.description,
    category: item.category,
    images: JSON.parse(item.images) as string[],
    pricePerDay: item.pricePerDay,
    deposit: item.deposit,
    location: item.location,
    available: item.available,
    rating: item.rating,
    reviewCount: item.reviewCount,
    ownerId: item.ownerId,
    owner: formatUser(item.owner),
    tags: JSON.parse(item.tags) as string[],
    condition: item.condition,
    minDays: item.minDays,
    maxDays: item.maxDays,
  };
}

export function formatRequest(
  req: BorrowRequest & { item: Item & { owner: User }; borrower: User }
) {
  return {
    id: req.id,
    itemId: req.itemId,
    item: formatItem(req.item),
    borrowerId: req.borrowerId,
    borrower: formatUser(req.borrower),
    startDate: req.startDate,
    endDate: req.endDate,
    status: req.status,
    totalPrice: req.totalPrice,
    message: req.message,
    createdAt: req.createdAt.toISOString(),
  };
}

export function formatReview(review: Review & { author: User }) {
  return {
    id: review.id,
    authorId: review.authorId,
    author: formatUser(review.author),
    targetId: review.targetId,
    rating: review.rating,
    comment: review.comment,
    createdAt: review.createdAt.toISOString(),
  };
}

export function formatConversation(
  conv: Conversation & {
    item: Item & { owner: User };
    participants: (ConversationParticipant & { user: User })[];
  },
  currentUserId: string
) {
  const me = conv.participants.find((p) => p.userId === currentUserId);
  return {
    id: conv.id,
    participants: conv.participants.map((p) => formatUser(p.user)),
    item: formatItem(conv.item),
    lastMessage: conv.lastMessage,
    lastMessageAt: conv.lastMessageAt.toISOString(),
    unread: me?.unreadCount ?? 0,
  };
}

export function formatMessage(msg: Message) {
  return {
    id: msg.id,
    senderId: msg.senderId,
    text: msg.text,
    time: msg.createdAt.toISOString(),
    read: msg.read,
  };
}
