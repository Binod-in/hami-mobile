import { NOT_ADMIN_ERR_MSG, UNAUTHED_ERR_MSG } from "../../shared/const.js";
import { DatabaseNotConfiguredError, HttpError, StorageNotConfiguredError } from "../../shared/_core/errors.js";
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

type HttpErrorShape = { name: string; statusCode: number; message: string };

function asHttpError(error: unknown): HttpErrorShape | null {
  if (error instanceof HttpError) return error;
  // Duck-typed fallback: bundlers and dev loaders can instantiate a second
  // copy of the errors module, which defeats instanceof across the boundary.
  const candidate = error as Partial<HttpErrorShape> | null;
  if (
    candidate &&
    (candidate.name === "HttpError" || candidate.name === "NotConfiguredError") &&
    typeof candidate.statusCode === "number" &&
    typeof candidate.message === "string"
  ) {
    return candidate as HttpErrorShape;
  }
  return null;
}

/** Remaps an INTERNAL failure whose cause chain carries an HttpError to its explicit code. */
function remapFromCause(error: TRPCError): TRPCError | null {
  if (error.code !== "INTERNAL_SERVER_ERROR") return null;
  const httpError = asHttpError(error.cause);
  if (!httpError) return null;
  if (httpError.name === "NotConfiguredError") {
    return new TRPCError({ code: "PRECONDITION_FAILED", message: httpError.message, cause: error.cause });
  }
  const code = httpError.statusCode === 400 ? "BAD_REQUEST"
    : httpError.statusCode === 401 ? "UNAUTHORIZED"
    : httpError.statusCode === 403 ? "FORBIDDEN"
    : httpError.statusCode === 404 ? "NOT_FOUND"
    : httpError.statusCode === 409 ? "CONFLICT"
    : "INTERNAL_SERVER_ERROR";
  return new TRPCError({ code, message: httpError.message, cause: error.cause });
}

const requireDatabase = t.middleware(async (opts) => {
  if (!(await getDb())) throw DatabaseNotConfiguredError();
  return opts.next();
});

const requireStorage = t.middleware(async (opts) => {
  if (!isStorageConfigured()) throw StorageNotConfiguredError();
  return opts.next();
});

// tRPC converts downstream throws into {ok:false} results instead of
// rethrowing, so mapping must inspect the result (a try/catch here would
// never run). Thrown TRPCErrors are preserved as-is by tRPC.
const mapHttpErrors = t.middleware(async (opts) => {
  const result = await opts.next();
  if (!result.ok) {
    const remapped = remapFromCause(result.error);
    if (remapped) throw remapped;
  }
  return result;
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
