import { NOT_ADMIN_ERR_MSG, UNAUTHED_ERR_MSG } from "../../shared/const.js";
import { DatabaseNotConfiguredError, HttpError, NotConfiguredError, StorageNotConfiguredError } from "../../shared/_core/errors.js";
import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import { getDb } from "../db";
import { isStorageConfigured } from "../storage";
import type { TrpcContext } from "./context";

const t = initTRPC.context<TrpcContext>().create({
  transformer: superjson,
});

export const router = t.router;
export const publicProcedure = t.procedure;

const requireUser = t.middleware(async (opts) => {
  const { ctx, next } = opts;

  if (!ctx.user) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: UNAUTHED_ERR_MSG });
  }

  return next({
    ctx: {
      ...ctx,
      user: ctx.user,
    },
  });
});

export const protectedProcedure = t.procedure.use(requireUser);

/** Maps backend errors to explicit tRPC codes (HttpError statuses preserved, no stack traces leak). */
function toTRPCError(error: unknown): TRPCError {
  if (error instanceof TRPCError) return error;
  if (error instanceof NotConfiguredError) {
    return new TRPCError({ code: "PRECONDITION_FAILED", message: error.message, cause: error });
  }
  if (error instanceof HttpError) {
    const code = error.statusCode === 400 ? "BAD_REQUEST"
      : error.statusCode === 401 ? "UNAUTHORIZED"
      : error.statusCode === 403 ? "FORBIDDEN"
      : error.statusCode === 404 ? "NOT_FOUND"
      : error.statusCode === 409 ? "CONFLICT"
      : "INTERNAL_SERVER_ERROR";
    return new TRPCError({ code, message: error.message, cause: error });
  }
  throw error;
}

function toConfigError(error: unknown): TRPCError {
  return toTRPCError(error);
}

const requireDatabase = t.middleware(async (opts) => {
  try {
    if (!(await getDb())) throw DatabaseNotConfiguredError();
    return await opts.next();
  } catch (error) {
    throw toConfigError(error);
  }
});

const requireStorage = t.middleware(async (opts) => {
  try {
    if (!isStorageConfigured()) throw StorageNotConfiguredError();
    return await opts.next();
  } catch (error) {
    throw toConfigError(error);
  }
});

const mapHttpErrors = t.middleware(async (opts) => {
  try {
    return await opts.next();
  } catch (error) {
    throw toTRPCError(error);
  }
});

/** Authenticated + database-backed procedures (explicit "not configured" when DATABASE_URL is missing). */
export const dbProcedure = t.procedure.use(mapHttpErrors).use(requireUser).use(requireDatabase);

/** Authenticated + database + media-storage procedures. */
export const mediaProcedure = t.procedure.use(mapHttpErrors).use(requireUser).use(requireDatabase).use(requireStorage);

export const adminProcedure = t.procedure.use(
  t.middleware(async (opts) => {
    const { ctx, next } = opts;

    if (!ctx.user || ctx.user.role !== "admin") {
      throw new TRPCError({ code: "FORBIDDEN", message: NOT_ADMIN_ERR_MSG });
    }

    return next({
      ctx: {
        ...ctx,
        user: ctx.user,
      },
    });
  }),
);
