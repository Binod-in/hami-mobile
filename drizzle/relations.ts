import { relations } from "drizzle-orm";
import {
  connectionInvites,
  connections,
  conversationMembers,
  conversations,
  dailyUpdates,
  galleryPhotos,
  giftCatalog,
  giftTransactions,
  importantDates,
  letters,
  memories,
  memoryAttachments,
  messageAttachments,
  messages,
  profiles,
  relationships,
  users,
} from "./schema";

export const usersRelations = relations(users, ({ one, many }) => ({
  profile: one(profiles, { fields: [users.id], references: [profiles.userId] }),
  sentInvites: many(connectionInvites),
}));

export const profilesRelations = relations(profiles, ({ one }) => ({
  user: one(users, { fields: [profiles.userId], references: [users.id] }),
}));

export const connectionInvitesRelations = relations(connectionInvites, ({ one }) => ({
  creator: one(users, { fields: [connectionInvites.createdBy], references: [users.id] }),
  recipient: one(users, { fields: [connectionInvites.recipientId], references: [users.id] }),
}));

export const connectionsRelations = relations(connections, ({ one, many }) => ({
  requester: one(users, { fields: [connections.requesterId], references: [users.id] }),
  recipient: one(users, { fields: [connections.recipientId], references: [users.id] }),
  relationship: one(relationships),
  conversations: many(conversations),
  galleryPhotos: many(galleryPhotos),
}));

export const relationshipsRelations = relations(relationships, ({ one, many }) => ({
  connection: one(connections, { fields: [relationships.connectionId], references: [connections.id] }),
  importantDates: many(importantDates),
}));

export const importantDatesRelations = relations(importantDates, ({ one }) => ({
  owner: one(users, { fields: [importantDates.ownerId], references: [users.id] }),
  relationship: one(relationships, { fields: [importantDates.relationshipId], references: [relationships.id] }),
}));

export const conversationsRelations = relations(conversations, ({ one, many }) => ({
  connection: one(connections, { fields: [conversations.connectionId], references: [connections.id] }),
  members: many(conversationMembers),
  messages: many(messages),
}));

export const conversationMembersRelations = relations(conversationMembers, ({ one }) => ({
  conversation: one(conversations, { fields: [conversationMembers.conversationId], references: [conversations.id] }),
  user: one(users, { fields: [conversationMembers.userId], references: [users.id] }),
}));

export const messagesRelations = relations(messages, ({ one }) => ({
  conversation: one(conversations, { fields: [messages.conversationId], references: [conversations.id] }),
  sender: one(users, { fields: [messages.senderId], references: [users.id] }),
  attachment: one(messageAttachments),
}));

export const messageAttachmentsRelations = relations(messageAttachments, ({ one }) => ({
  message: one(messages, { fields: [messageAttachments.messageId], references: [messages.id] }),
}));

export const memoriesRelations = relations(memories, ({ one, many }) => ({
  author: one(users, { fields: [memories.authorId], references: [users.id] }),
  attachments: many(memoryAttachments),
}));

export const memoryAttachmentsRelations = relations(memoryAttachments, ({ one }) => ({
  memory: one(memories, { fields: [memoryAttachments.memoryId], references: [memories.id] }),
}));

export const galleryPhotosRelations = relations(galleryPhotos, ({ one }) => ({
  connection: one(connections, { fields: [galleryPhotos.connectionId], references: [connections.id] }),
  uploader: one(users, { fields: [galleryPhotos.uploadedBy], references: [users.id] }),
}));

export const dailyUpdatesRelations = relations(dailyUpdates, ({ one }) => ({
  author: one(users, { fields: [dailyUpdates.authorId], references: [users.id] }),
}));

export const lettersRelations = relations(letters, ({ one }) => ({
  author: one(users, { fields: [letters.authorId], references: [users.id] }),
  recipient: one(users, { fields: [letters.recipientId], references: [users.id] }),
}));

export const giftTransactionsRelations = relations(giftTransactions, ({ one }) => ({
  sender: one(users, { fields: [giftTransactions.senderId], references: [users.id] }),
  recipient: one(users, { fields: [giftTransactions.recipientId], references: [users.id] }),
  gift: one(giftCatalog, { fields: [giftTransactions.giftSlug], references: [giftCatalog.slug] }),
}));
