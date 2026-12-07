import { argon2id, hash, verify } from "argon2";

const OPTIONS = { type: argon2id as 2, memoryCost: 65_536, timeCost: 3, parallelism: 1 };

export async function hashPassword(password: string): Promise<string> {
  return hash(password, OPTIONS);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

let _dummyHash: string | null = null;

/**
 * Runs a real verification against a dummy hash so unknown-email logins cost
 * the same as real ones (no timing oracle for account enumeration).
 */
export async function verifyAgainstDummy(password: string): Promise<boolean> {
  _dummyHash ??= await hashPassword(`dummy:${Date.now()}:${Math.random()}`);
  await verifyPassword(_dummyHash, password);
  return false;
}
