import { systemRouter } from "./_core/systemRouter";
import { router } from "./_core/trpc";
import { accountRouter } from "./routers/account";
import { authRouter } from "./routers/auth";
import { chatRouter } from "./routers/chat";
import { connectionsRouter } from "./routers/connections";
import { conversationsRouter } from "./routers/conversations";
import { datesRouter } from "./routers/dates";
import { galleryRouter } from "./routers/gallery";
import { giftsRouter } from "./routers/gifts";
import { keysRouter } from "./routers/keys";
import { lettersRouter } from "./routers/letters";
import { memoriesRouter } from "./routers/memories";
import { profileRouter } from "./routers/profile";
import { relationshipsRouter } from "./routers/relationships";
import { ritualRouter } from "./routers/ritual";
import { updatesRouter } from "./routers/updates";

export const appRouter = router({
  system: systemRouter,
  auth: authRouter,
  account: accountRouter,
  keys: keysRouter,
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
  ritual: ritualRouter,
});

export type AppRouter = typeof appRouter;
