import { expect } from "vitest";

/** Asserts a tRPC call fails with the given error code; returns the message. */
export async function expectCode(promise: Promise<unknown>, code: string): Promise<string>;
export async function expectCode(code: string, fn: () => Promise<unknown>, messageMatch?: RegExp): Promise<string>;
export async function expectCode(
  promiseOrCode: Promise<unknown> | string,
  codeOrFn: string | (() => Promise<unknown>),
  messageMatch?: RegExp,
): Promise<string> {
  const run = typeof promiseOrCode === "string" ? (codeOrFn as () => Promise<unknown>) : () => promiseOrCode;
  const code = (typeof promiseOrCode === "string" ? promiseOrCode : codeOrFn) as string;
  try {
    await run();
  } catch (error) {
    const actual = (error as { code?: string }).code;
    expect(actual).toBe(code);
    const message = (error as Error).message ?? "";
    if (messageMatch) expect(message).toMatch(messageMatch);
    return message;
  }
  throw new Error(`expected ${code} but the call succeeded`);
}
