// In-process realtime fan-out for chat. Topics are scoped to a single
// conversation id; subscription resolvers verify membership before
// subscribing, so events only ever reach members.
//
// NOTE (Phase 5): this emitter is per-instance. Multi-instance hosting needs
// a shared broker (Redis pub/sub) behind this same interface.

type MessageListener = (message: unknown) => void;
type ReadListener = (event: { userId: string; lastReadAt: Date }) => void;

const messageTopics = new Map<string, Set<MessageListener>>();
const readTopics = new Map<string, Set<ReadListener>>();

function listeners<T>(topics: Map<string, Set<T>>, conversationId: string): Set<T> {
  let set = topics.get(conversationId);
  if (!set) {
    set = new Set();
    topics.set(conversationId, set);
  }
  return set;
}

export function publishMessage(conversationId: string, message: unknown): void {
  for (const listener of messageTopics.get(conversationId) ?? []) {
    try {
      listener(message);
    } catch {
      // A broken listener must not break delivery to the rest.
    }
  }
}

export function publishRead(conversationId: string, event: { userId: string; lastReadAt: Date }): void {
  for (const listener of readTopics.get(conversationId) ?? []) {
    try {
      listener(event);
    } catch {
      // A broken listener must not break delivery to the rest.
    }
  }
}

export function subscribeMessages(conversationId: string, listener: MessageListener): () => void {
  const set = listeners(messageTopics, conversationId);
  set.add(listener);
  return () => {
    set.delete(listener);
    if (set.size === 0) messageTopics.delete(conversationId);
  };
}

export function subscribeReads(
  conversationId: string,
  listener: ReadListener,
): () => void {
  const set = listeners(readTopics, conversationId);
  set.add(listener);
  return () => {
    set.delete(listener);
    if (set.size === 0) readTopics.delete(conversationId);
  };
}

/** Test hook: drops all listeners between tests. */
export function __clearRealtime(): void {
  messageTopics.clear();
  readTopics.clear();
}
