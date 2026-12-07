import type { Express, Request, Response } from "express";
import { getMediaViewerAccess } from "../db";
import { getMediaDownloadUrl } from "../storage";
import { HttpError, NotConfiguredError } from "../../shared/_core/errors.js";
import { authenticateHamiRequest } from "../auth/session";

const STORAGE_KEY_PATTERN = /^hami\/(chat|memory|gallery|avatar)\/[0-9a-f-]+\.(jpg|png|webp)$/;

/**
 * Authorized media access. The caller must hold a valid session AND be
 * entitled to the object (owner, conversation member, or accepted
 * connection peer, depending on scope). Unauthorized or unknown keys
 * return 404 so keys cannot be probed.
 */
export function registerMediaRoutes(app: Express) {
  app.get("/api/media", async (req: Request, res: Response) => {
    const key = typeof req.query.key === "string" ? req.query.key : "";
    if (!key || !STORAGE_KEY_PATTERN.test(key)) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    try {
      const { user } = await authenticateHamiRequest(req);
      const access = await getMediaViewerAccess(user.id, key);
      if (!access) {
        res.status(404).json({ error: "Not found" });
        return;
      }
      const url = await getMediaDownloadUrl(key);
      res.set("Cache-Control", "no-store");
      res.redirect(307, url);
    } catch (error) {
      if (error instanceof NotConfiguredError) {
        res.status(503).json({ error: error.message });
        return;
      }
      if (error instanceof HttpError) {
        res.status(error.statusCode).json({ error: error.message });
        return;
      }
      console.error("[Media] request failed");
      res.status(500).json({ error: "Media request failed" });
    }
  });
}
