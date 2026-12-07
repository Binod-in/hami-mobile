import { COOKIE_NAME } from "../shared/const.js";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { publicProcedure, router } from "./_core/trpc";
import { chatRouter } from "./routers/chat";
import { connectionsRouter } from "./routers/connections";
import { conversationsRouter } from "./routers/conversations";
import { datesRouter } from "./routers/dates";
import { galleryRouter } from "./routers/gallery";
import { giftsRouter } from "./routers/gifts";
import { lettersRouter } from "./routers/letters";
import { memoriesRouter } from "./routers/memories";
import { profileRouter } from "./routers/profile";
import { relationshipsRouter } from "./routers/relationships";
import { updatesRouter } from "./routers/updates";

export const appRouter = router({
  system: systemRouter,
  auth: router({
    me: publicProcedure.query((opts) => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return { success: true } as const;
    }),
  }),
  profile: profileRouter,
  chat: chatRouter,
  connections: connectionsRouter,
  relationships: relationshipsRouter,
  dates: datesRouter,
  conversations: conversationsRouter,
  memories: memoriesRouter,
  gallery: galleryRouter,
  updates: updatesRouter,
  letters: lettersRouter,
  gifts: giftsRouter,
});

export type AppRouter = typeof appRouter;
