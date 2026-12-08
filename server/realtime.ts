// Realtime fan-out for chat. Topics are scoped to a single conversation id;
// subscription resolvers verify membership before subscribing, so events
// only ever reach members. Delivery runs over Redis when REDIS_URL is set
// (multi-instance safe) and in-process otherwise (single instance).

import { getBroker, type ReactionEvent, type ReadEvent } from "./realtime-broker";

export function publishMessage(conversationId: string, message: unknown): void {
  getBroker().publishMessage(conversationId, message);
}

export function publishRead(conversationId: string, event: ReadEvent): void {
  getBroker().publishRead(conversationId, event);
}

export function publishReaction(conversationId: string, event: ReactionEvent): void {
  getBroker().publishReaction(conversationId, event);
}

export function subscribeMessages(conversationId: string, listener: (message: unknown) => void): () => void {
  return getBroker().subscribeMessages(conversationId, listener);
}

export function subscribeReads(conversationId: string, listener: (event: ReadEvent) => void): () => void {
  return getBroker().subscribeReads(conversationId, listener);
}

export function subscribeReactions(conversationId: string, listener: (event: ReactionEvent) => void): () => void {
  return getBroker().subscribeReactions(conversationId, listener);
}

/**
 * Shared subscription loop: buffers events published while the consumer is
 * busy, yields them in order, and unsubscribes when the client goes away.
 */
export async function* channel<T>(
  subscribe: (listener: (value: T) => void) => () => void,
  signal?: AbortSignal,
): AsyncGenerator<T> {
  const queue: T[] = [];
  let notify: (() => void) | null = null;
  const unsubscribe = subscribe((value) => {
    queue.push(value);
    notify?.();
  });
  signal?.addEventListener("abort", unsubscribe, { once: true });
  try {
    while (!signal?.aborted) {
      let next: T | undefined;
      while ((next = queue.shift()) !== undefined) yield next;
      await new Promise<void>((resolve) => {
        notify = resolve;
        if (signal?.aborted) resolve();
      });
      notify = null;
    }
  } finally {
    unsubscribe();
  }
}

/** Test hook: drops all listeners between tests (memory broker only). */
export function __clearRealtime(): void {
  getBroker().clear?.();
}
