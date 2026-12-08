import {
  boolean,
  date,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

export const roleEnum = pgEnum("role", ["user", "admin"]);
export const connectionModeEnum = pgEnum("connection_mode", ["Partner", "Family", "Friends", "Private group"]);
export const inviteStatusEnum = pgEnum("invite_status", ["pending", "accepted", "declined", "revoked", "expired"]);
export const relationshipModeEnum = pgEnum("relationship_mode", ["Partner", "Family", "Friends", "Private group"]);
export const conversationKindEnum = pgEnum("conversation_kind", ["personal", "private"]);
export const messageKindEnum = pgEnum("message_kind", ["text", "image", "video", "voice", "event"]);
export const dateKindEnum = pgEnum("important_date_kind", ["anniversary", "birthday", "custom"]);

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull().$onUpdate(() => new Date()),
};

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  openId: varchar("open_id", { length: 128 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }).unique(),
  passwordHash: varchar("password_hash", { length: 255 }),
  emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true, mode: "date" }),
  loginMethod: varchar("login_method", { length: 64 }),
  role: roleEnum("role").default("user").notNull(),
  createdAt: timestamps.createdAt,
  updatedAt: timestamps.updatedAt,
  lastSignedIn: timestamp("last_signed_in", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
});

export const emailVerificationOtps = pgTable("email_verification_otps", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  codeHash: varchar("code_hash", { length: 128 }).notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
  attempts: integer("attempts").default(0).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true, mode: "date" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
}, (table) => ({ userIdx: index("email_verification_otps_user_idx").on(table.userId) }));

export const passwordResetOtps = pgTable("password_reset_otps", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  codeHash: varchar("code_hash", { length: 128 }).notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
  attempts: integer("attempts").default(0).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true, mode: "date" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
}, (table) => ({ userIdx: index("password_reset_otps_user_idx").on(table.userId) }));

export const refreshTokens = pgTable("refresh_tokens", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  tokenHash: varchar("token_hash", { length: 128 }).notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true, mode: "date" }),
  replacedBy: uuid("replaced_by"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true, mode: "date" }),
}, (table) => ({ userIdx: index("refresh_tokens_user_idx").on(table.userId) }));

export const oauthGrants = pgTable("oauth_grants", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  tokenHash: varchar("token_hash", { length: 128 }).notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true, mode: "date" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
}, (table) => ({ userIdx: index("oauth_grants_user_idx").on(table.userId) }));

export const rateLimitBuckets = pgTable("rate_limit_buckets", {
  bucketKey: varchar("bucket_key", { length: 320 }).primaryKey(),
  windowMs: integer("window_ms").notNull(),
  resetAt: timestamp("reset_at", { withTimezone: true, mode: "date" }).notNull(),
  count: integer("count").notNull().default(0),
});

export const userKeys = pgTable("user_keys", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  identityPublicKey: varchar("identity_public_key", { length: 64 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).defaultNow().notNull().$onUpdate(() => new Date()),
});

export const profiles = pgTable("profiles", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().unique().references(() => users.id, { onDelete: "cascade" }),
  username: varchar("username", { length: 64 }).notNull(),
  displayName: varchar("display_name", { length: 120 }).notNull(),
  connectionMode: connectionModeEnum("connection_mode").default("Partner").notNull(),
  bio: varchar("bio", { length: 280 }),
  city: varchar("city", { length: 120 }),
  timezone: varchar("timezone", { length: 64 }),
  dobPersonal: text("dob_personal"),
  dobConnection: text("dob_connection"),
  avatarUrl: varchar("avatar_url", { length: 500 }),
  avatarStorageKey: varchar("avatar_storage_key", { length: 500 }),
  avatarDekPersonal: text("avatar_dek_personal"),
  avatarDekConnection: text("avatar_dek_connection"),
  createdAt: timestamps.createdAt,
  updatedAt: timestamps.updatedAt,
}, (table) => ({ usernameIdx: uniqueIndex("profiles_username_idx").on(table.username) }));

export const connectionInvites = pgTable("connection_invites", {
  id: uuid("id").defaultRandom().primaryKey(),
  code: varchar("code", { length: 16 }).notNull(),
  createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "cascade" }),
  recipientId: uuid("recipient_id").references(() => users.id, { onDelete: "set null" }),
  status: inviteStatusEnum("status").default("pending").notNull(),
  createdAt: timestamps.createdAt,
  expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
  respondedAt: timestamp("responded_at", { withTimezone: true, mode: "date" }),
}, (table) => ({
  codeIdx: uniqueIndex("connection_invites_code_idx").on(table.code),
  creatorIdx: index("connection_invites_creator_idx").on(table.createdBy, table.status),
}));

export const connections = pgTable("connections", {
  id: uuid("id").defaultRandom().primaryKey(),
  requesterId: uuid("requester_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  recipientId: uuid("recipient_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamps.createdAt,
  acceptedAt: timestamp("accepted_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
}, (table) => ({
  pairIdx: uniqueIndex("connections_pair_idx").on(table.requesterId, table.recipientId),
  requesterIdx: index("connections_requester_idx").on(table.requesterId),
  recipientIdx: index("connections_recipient_idx").on(table.recipientId),
}));

export const relationships = pgTable("relationships", {
  id: uuid("id").defaultRandom().primaryKey(),
  connectionId: uuid("connection_id").notNull().unique().references(() => connections.id, { onDelete: "cascade" }),
  name: text("name"),
  startDate: date("start_date", { mode: "date" }),
  anniversaryCipher: text("anniversary_cipher"),
  mode: relationshipModeEnum("mode").default("Partner").notNull(),
  createdAt: timestamps.createdAt,
  updatedAt: timestamps.updatedAt,
});

export const importantDates = pgTable("important_dates", {
  id: uuid("id").defaultRandom().primaryKey(),
  ownerId: uuid("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  relationshipId: uuid("relationship_id").references(() => relationships.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  eventDate: date("event_date", { mode: "date" }).notNull(),
  kind: dateKindEnum("kind").default("custom").notNull(),
  recurring: boolean("recurring").default(true).notNull(),
  createdAt: timestamps.createdAt,
}, (table) => ({
  ownerIdx: index("important_dates_owner_idx").on(table.ownerId),
  relationshipIdx: index("important_dates_relationship_idx").on(table.relationshipId),
}));

export const conversations = pgTable("conversations", {
  id: uuid("id").defaultRandom().primaryKey(),
  connectionId: uuid("connection_id").references(() => connections.id, { onDelete: "set null" }),
  kind: conversationKindEnum("kind").default("personal").notNull(),
  // Set only for personal conversations; the unique constraint allows many
  // NULLs, so private conversations are unaffected while each user can own
  // exactly one personal conversation (race-safe upsert target).
  personalOwnerId: uuid("personal_owner_id").unique(),
  title: varchar("title", { length: 160 }),
  createdBy: uuid("created_by").notNull().references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamps.createdAt,
  updatedAt: timestamps.updatedAt,
}, (table) => ({
  createdByIdx: index("conversations_created_by_idx").on(table.createdBy),
  // One private conversation per connection; NULLs (personal conversations)
  // are exempt from the unique constraint (race-safe upsert target).
  connectionIdx: uniqueIndex("conversations_connection_idx").on(table.connectionId),
}));

export const conversationMembers = pgTable("conversation_members", {
  id: uuid("id").defaultRandom().primaryKey(),
  conversationId: uuid("conversation_id").notNull().references(() => conversations.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  joinedAt: timestamp("joined_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  lastReadAt: timestamp("last_read_at", { withTimezone: true, mode: "date" }),
}, (table) => ({
  memberIdx: uniqueIndex("conversation_members_idx").on(table.conversationId, table.userId),
  userIdx: index("conversation_members_user_idx").on(table.userId),
}));

export const messages = pgTable("messages", {
  id: uuid("id").defaultRandom().primaryKey(),
  conversationId: uuid("conversation_id").notNull().references(() => conversations.id, { onDelete: "cascade" }),
  senderId: uuid("sender_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  body: text("body"),
  kind: messageKindEnum("kind").default("text").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
}, (table) => ({
  conversationIdx: index("messages_conversation_idx").on(table.conversationId, table.createdAt),
  senderIdx: index("messages_sender_idx").on(table.senderId),
}));

export const messageAttachments = pgTable("message_attachments", {
  id: uuid("id").defaultRandom().primaryKey(),
  messageId: uuid("message_id").notNull().unique().references(() => messages.id, { onDelete: "cascade" }),
  storageKey: varchar("storage_key", { length: 500 }).notNull(),
  mimeType: varchar("mime_type", { length: 100 }).notNull(),
  byteSize: integer("byte_size").notNull(),
  wrappedDek: text("wrapped_dek").notNull(),
  width: integer("width"),
  height: integer("height"),
  durationMs: integer("duration_ms"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
}, (table) => ({ storageKeyIdx: uniqueIndex("message_attachments_key_idx").on(table.storageKey) }));

export const messageReactions = pgTable("message_reactions", {
  id: uuid("id").defaultRandom().primaryKey(),
  messageId: uuid("message_id").notNull().references(() => messages.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  emojiCipher: text("emoji_cipher").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
}, (table) => ({
  messageUserIdx: uniqueIndex("message_reactions_message_user_idx").on(table.messageId, table.userId),
}));

export const memories = pgTable("memories", {
  id: uuid("id").defaultRandom().primaryKey(),
  authorId: uuid("author_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  connectionId: uuid("connection_id").references(() => connections.id, { onDelete: "set null" }),
  title: text("title").notNull(),
  memoryDate: date("memory_date", { mode: "date" }),
  location: varchar("location", { length: 200 }),
  description: text("description"),
  createdAt: timestamps.createdAt,
  updatedAt: timestamps.updatedAt,
}, (table) => ({
  authorIdx: index("memories_author_idx").on(table.authorId, table.memoryDate),
  connectionIdx: index("memories_connection_idx").on(table.connectionId),
}));

export const memoryAttachments = pgTable("memory_attachments", {
  id: uuid("id").defaultRandom().primaryKey(),
  memoryId: uuid("memory_id").notNull().references(() => memories.id, { onDelete: "cascade" }),
  storageKey: varchar("storage_key", { length: 500 }).notNull(),
  mimeType: varchar("mime_type", { length: 100 }).notNull(),
  byteSize: integer("byte_size").notNull(),
  wrappedDek: text("wrapped_dek").notNull(),
  width: integer("width"),
  height: integer("height"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
}, (table) => ({
  memoryIdx: index("memory_attachments_memory_idx").on(table.memoryId),
  storageKeyIdx: uniqueIndex("memory_attachments_key_idx").on(table.storageKey),
}));

export const galleryPhotos = pgTable("gallery_photos", {
  id: uuid("id").defaultRandom().primaryKey(),
  connectionId: uuid("connection_id").notNull().references(() => connections.id, { onDelete: "cascade" }),
  uploadedBy: uuid("uploaded_by").notNull().references(() => users.id, { onDelete: "cascade" }),
  storageKey: varchar("storage_key", { length: 500 }).notNull(),
  caption: text("caption"),
  mimeType: varchar("mime_type", { length: 100 }).notNull(),
  byteSize: integer("byte_size").notNull(),
  wrappedDek: text("wrapped_dek").notNull(),
  width: integer("width"),
  height: integer("height"),
  durationMs: integer("duration_ms"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
}, (table) => ({
  connectionIdx: index("gallery_photos_connection_idx").on(table.connectionId, table.createdAt),
  storageKeyIdx: uniqueIndex("gallery_photos_key_idx").on(table.storageKey),
}));

export const dailyUpdates = pgTable("daily_updates", {
  id: uuid("id").defaultRandom().primaryKey(),
  authorId: uuid("author_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  connectionId: uuid("connection_id").references(() => connections.id, { onDelete: "set null" }),
  title: text("title").notNull(),
  body: text("body"),
  moodLabel: text("mood_label"),
  occurredAt: timestamp("occurred_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
}, (table) => ({
  authorIdx: index("daily_updates_author_idx").on(table.authorId, table.occurredAt),
  connectionIdx: index("daily_updates_connection_idx").on(table.connectionId),
}));

export const letters = pgTable("letters", {
  id: uuid("id").defaultRandom().primaryKey(),
  authorId: uuid("author_id").references(() => users.id, { onDelete: "set null" }),
  recipientId: uuid("recipient_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  body: text("body").notNull(),
  deliverAt: timestamp("deliver_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
  openedAt: timestamp("opened_at", { withTimezone: true, mode: "date" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
}, (table) => ({
  recipientIdx: index("letters_recipient_idx").on(table.recipientId, table.deliverAt),
  authorIdx: index("letters_author_idx").on(table.authorId),
}));

export const giftCatalog = pgTable("gift_catalog", {
  slug: varchar("slug", { length: 64 }).primaryKey(),
  name: varchar("name", { length: 120 }).notNull(),
  emoji: varchar("emoji", { length: 16 }),
  isActive: boolean("is_active").default(true).notNull(),
});

export const giftTransactions = pgTable("gift_transactions", {
  id: uuid("id").defaultRandom().primaryKey(),
  senderId: uuid("sender_id").references(() => users.id, { onDelete: "set null" }),
  recipientId: uuid("recipient_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  giftSlug: varchar("gift_slug", { length: 64 }).notNull().references(() => giftCatalog.slug),
  message: text("message"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
}, (table) => ({
  recipientIdx: index("gift_transactions_recipient_idx").on(table.recipientId, table.createdAt),
  senderIdx: index("gift_transactions_sender_idx").on(table.senderId),
}));

export const questionCategoryEnum = pgEnum("question_category", ["fun", "deep", "future", "memories", "gratitude", "distance"]);

export const questionBank = pgTable("question_bank", {
  id: uuid("id").defaultRandom().primaryKey(),
  category: questionCategoryEnum("category").notNull(),
  textEn: text("text_en").notNull(),
  textNe: text("text_ne").notNull(),
  active: boolean("active").default(true).notNull(),
  createdAt: timestamps.createdAt,
});

export const coupleQuestions = pgTable("couple_questions", {
  id: uuid("id").defaultRandom().primaryKey(),
  connectionId: uuid("connection_id").notNull().references(() => connections.id, { onDelete: "cascade" }),
  dayStart: timestamp("day_start", { withTimezone: true, mode: "date" }).notNull(),
  bankId: uuid("bank_id").notNull().references(() => questionBank.id, { onDelete: "restrict" }),
  createdAt: timestamps.createdAt,
}, (table) => ({
  connectionDayIdx: uniqueIndex("couple_questions_connection_day_idx").on(table.connectionId, table.dayStart),
}));

export const questionAnswers = pgTable("question_answers", {
  id: uuid("id").defaultRandom().primaryKey(),
  coupleQuestionId: uuid("couple_question_id").notNull().references(() => coupleQuestions.id, { onDelete: "cascade" }),
  authorId: uuid("author_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  answerCipher: text("answer_cipher").notNull(),
  answeredAt: timestamp("answered_at", { withTimezone: true, mode: "date" }).defaultNow().notNull(),
}, (table) => ({
  questionAuthorIdx: uniqueIndex("question_answers_question_author_idx").on(table.coupleQuestionId, table.authorId),
}));

export const coupleVisits = pgTable("couple_visits", {
  connectionId: uuid("connection_id").primaryKey().references(() => connections.id, { onDelete: "cascade" }),
  visitDate: date("visit_date", { mode: "date" }).notNull(),
  placeCipher: text("place_cipher"),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
  updatedAt: timestamps.updatedAt,
  createdAt: timestamps.createdAt,
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;
export type Profile = typeof profiles.$inferSelect;
export type InsertProfile = typeof profiles.$inferInsert;
export type ConnectionInvite = typeof connectionInvites.$inferSelect;
export type InsertConnectionInvite = typeof connectionInvites.$inferInsert;
export type Connection = typeof connections.$inferSelect;
export type InsertConnection = typeof connections.$inferInsert;
export type Relationship = typeof relationships.$inferSelect;
export type InsertRelationship = typeof relationships.$inferInsert;
export type ImportantDate = typeof importantDates.$inferSelect;
export type InsertImportantDate = typeof importantDates.$inferInsert;
export type Conversation = typeof conversations.$inferSelect;
export type InsertConversation = typeof conversations.$inferInsert;
export type ConversationMember = typeof conversationMembers.$inferSelect;
export type Message = typeof messages.$inferSelect;
export type InsertMessage = typeof messages.$inferInsert;
export type MessageAttachment = typeof messageAttachments.$inferSelect;
export type MessageReaction = typeof messageReactions.$inferSelect;
export type Memory = typeof memories.$inferSelect;
export type InsertMemory = typeof memories.$inferInsert;
export type MemoryAttachment = typeof memoryAttachments.$inferSelect;
export type GalleryPhoto = typeof galleryPhotos.$inferSelect;
export type InsertGalleryPhoto = typeof galleryPhotos.$inferInsert;
export type DailyUpdate = typeof dailyUpdates.$inferSelect;
export type InsertDailyUpdate = typeof dailyUpdates.$inferInsert;
export type Letter = typeof letters.$inferSelect;
export type InsertLetter = typeof letters.$inferInsert;
export type GiftCatalogEntry = typeof giftCatalog.$inferSelect;
export type GiftTransaction = typeof giftTransactions.$inferSelect;
export type InsertGiftTransaction = typeof giftTransactions.$inferInsert;
export type EmailVerificationOtp = typeof emailVerificationOtps.$inferSelect;
export type PasswordResetOtp = typeof passwordResetOtps.$inferSelect;
export type RefreshToken = typeof refreshTokens.$inferSelect;
export type RateLimitBucket = typeof rateLimitBuckets.$inferSelect;
export type UserKey = typeof userKeys.$inferSelect;
export type OauthGrant = typeof oauthGrants.$inferSelect;
export type QuestionBankEntry = typeof questionBank.$inferSelect;
export type CoupleQuestion = typeof coupleQuestions.$inferSelect;
export type QuestionAnswer = typeof questionAnswers.$inferSelect;
export type CoupleVisit = typeof coupleVisits.$inferSelect;
