import { createClient, type RedisClientType } from "redis";
import superjson from "superjson";

export type ReadEvent = { userId: string; lastReadAt: Date };
export type ReactionEvent = { messageId: string; userId: string; emojiCipher: string | null };

export interface RealtimeBroker {
  readonly mode: "memory" | "redis";
  publishMessage(conversationId: string, message: unknown): void;
  publishRead(conversationId: string, event: ReadEvent): void;
  publishReaction(conversationId: string, event: ReactionEvent): void;
  subscribeMessages(conversationId: string, listener: (message: unknown) => void): () => void;
  subscribeReads(conversationId: string, listener: (event: ReadEvent) => void): () => void;
  subscribeReactions(conversationId: string, listener: (event: ReactionEvent) => void): () => void;
  clear?(): void;
}

function fanOut<T>(listeners: Set<(value: T) => void> | undefined, value: T): void {
  if (!listeners) return;
  for (const listener of listeners) {
    try {
      listener(value);
    } catch {
      // A broken listener must not break delivery to the rest.
    }
  }
}

class MemoryBroker implements RealtimeBroker {
  readonly mode = "memory" as const;
  private messageTopics = new Map<string, Set<(message: unknown) => void>>();
  private readTopics = new Map<string, Set<(event: ReadEvent) => void>>();
  private reactionTopics = new Map<string, Set<(event: ReactionEvent) => void>>();

  publishMessage(conversationId: string, message: unknown): void {
    fanOut(this.messageTopics.get(conversationId), message);
  }

  publishRead(conversationId: string, event: ReadEvent): void {
    fanOut(this.readTopics.get(conversationId), event);
  }

  publishReaction(conversationId: string, event: ReactionEvent): void {
    fanOut(this.reactionTopics.get(conversationId), event);
  }

  subscribeMessages(conversationId: string, listener: (message: unknown) => void): () => void {
    let set = this.messageTopics.get(conversationId);
    if (!set) {
      set = new Set();
      this.messageTopics.set(conversationId, set);
    }
    set.add(listener);
    return () => {
      set.delete(listener);
      if (set.size === 0) this.messageTopics.delete(conversationId);
    };
  }

  subscribeReads(conversationId: string, listener: (event: ReadEvent) => void): () => void {
    let set = this.readTopics.get(conversationId);
    if (!set) {
      set = new Set();
      this.readTopics.set(conversationId, set);
    }
    set.add(listener);
    return () => {
      set.delete(listener);
      if (set.size === 0) this.readTopics.delete(conversationId);
    };
  }

  subscribeReactions(conversationId: string, listener: (event: ReactionEvent) => void): () => void {
    let set = this.reactionTopics.get(conversationId);
    if (!set) {
      set = new Set();
      this.reactionTopics.set(conversationId, set);
    }
    set.add(listener);
    return () => {
      set.delete(listener);
      if (set.size === 0) this.reactionTopics.delete(conversationId);
    };
  }

  clear(): void {
    this.messageTopics.clear();
    this.readTopics.clear();
    this.reactionTopics.clear();
  }
}

class RedisBroker implements RealtimeBroker {
  readonly mode = "redis" as const;
  private pub: RedisClientType;
  private sub: RedisClientType;
  private ready: Promise<void>;
  private messageListeners = new Map<string, Set<(message: unknown) => void>>();
  private readListeners = new Map<string, Set<(event: ReadEvent) => void>>();
  private reactionListeners = new Map<string, Set<(event: ReactionEvent) => void>>();

  constructor(url: string) {
    const pub = createClient({ url });
    const sub = createClient({ url });
    this.pub = pub;
    this.sub = sub;
    pub.on("error", (error: unknown) => console.error("[Realtime] redis publish client error:", describeError(error)));
    sub.on("error", (error: unknown) => console.error("[Realtime] redis subscribe client error:", describeError(error)));
    this.ready = (async () => {
      await pub.connect();
      await sub.connect();
    })();
    this.ready.catch((error: unknown) => console.error("[Realtime] redis unavailable, retrying in background:", describeError(error)));
  }

  private channel(conversationId: string, kind: "messages" | "reads" | "reactions"): string {
    return `hami:conv:${conversationId}:${kind}`;
  }

  private async ensureSubscribed(channel: string, dispatch: (payload: string) => void): Promise<void> {
    try {
      await this.ready;
      await this.sub.subscribe(channel, (message: string) => {
        try {
          dispatch(message);
        } catch (error) {
          console.error("[Realtime] subscriber dispatch failed:", describeError(error));
        }
      });
    } catch (error) {
      console.error("[Realtime] redis subscribe failed:", describeError(error));
    }
  }

  publishMessage(conversationId: string, message: unknown): void {
    const payload = superjson.stringify(message);
    void this.ready
      .then(() => this.pub.publish(this.channel(conversationId, "messages"), payload))
      .catch((error: unknown) => console.error("[Realtime] publish failed (clients fall back to list polling):", describeError(error)));
  }

  publishRead(conversationId: string, event: ReadEvent): void {
    const payload = superjson.stringify(event);
    void this.ready
      .then(() => this.pub.publish(this.channel(conversationId, "reads"), payload))
      .catch((error: unknown) => console.error("[Realtime] publish failed:", describeError(error)));
  }

  publishReaction(conversationId: string, event: ReactionEvent): void {
    const payload = superjson.stringify(event);
    void this.ready
      .then(() => this.pub.publish(this.channel(conversationId, "reactions"), payload))
      .catch((error: unknown) => console.error("[Realtime] publish failed:", describeError(error)));
  }

  subscribeMessages(conversationId: string, listener: (message: unknown) => void): () => void {
    const channel = this.channel(conversationId, "messages");
    let set = this.messageListeners.get(channel);
    if (!set) {
      set = new Set();
      this.messageListeners.set(channel, set);
      void this.ensureSubscribed(channel, (payload) => fanOut(this.messageListeners.get(channel), superjson.parse(payload)));
    }
    set.add(listener);
    return () => {
      set.delete(listener);
      if (set.size === 0) {
        this.messageListeners.delete(channel);
        void this.ready.then(() => this.sub.unsubscribe(channel)).catch(() => undefined);
      }
    };
  }

  subscribeReads(conversationId: string, listener: (event: ReadEvent) => void): () => void {
    const channel = this.channel(conversationId, "reads");
    let set = this.readListeners.get(channel);
    if (!set) {
      set = new Set();
      this.readListeners.set(channel, set);
      void this.ensureSubscribed(channel, (payload) => fanOut(this.readListeners.get(channel), superjson.parse<ReadEvent>(payload)));
    }
    set.add(listener);
    return () => {
      set.delete(listener);
      if (set.size === 0) {
        this.readListeners.delete(channel);
        void this.ready.then(() => this.sub.unsubscribe(channel)).catch(() => undefined);
      }
    };
  }

  subscribeReactions(conversationId: string, listener: (event: ReactionEvent) => void): () => void {
    const channel = this.channel(conversationId, "reactions");
    let set = this.reactionListeners.get(channel);
    if (!set) {
      set = new Set();
      this.reactionListeners.set(channel, set);
      void this.ensureSubscribed(channel, (payload) => fanOut(this.reactionListeners.get(channel), superjson.parse<ReactionEvent>(payload)));
    }
    set.add(listener);
    return () => {
      set.delete(listener);
      if (set.size === 0) {
        this.reactionListeners.delete(channel);
        void this.ready.then(() => this.sub.unsubscribe(channel)).catch(() => undefined);
      }
    };
  }
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

let broker: RealtimeBroker | null = null;
let loggedMode = false;

/**
 * Redis when REDIS_URL is set (multi-instance safe), otherwise an in-process
 * broker (single instance). Publish/subscribe never throw: failures are
 * logged loudly and clients converge through list polling.
 */
export function getBroker(): RealtimeBroker {
  if (!broker) {
    const url = process.env.REDIS_URL;
    if (url) {
      broker = new RedisBroker(url);
      if (!loggedMode) {
        loggedMode = true;
        console.info("[Realtime] using Redis broker");
      }
    } else {
      broker = new MemoryBroker();
    }
  }
  return broker;
}

/** Test hook: drops the singleton so the next call re-reads the environment. */
export function __resetBroker(): void {
  broker = null;
  loggedMode = false;
}
