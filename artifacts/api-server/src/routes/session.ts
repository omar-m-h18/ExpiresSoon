/**
 * Session routes — status check + "reset demo / start fresh".
 *
 * `GET /session`  → confirms the ephemeral session layer is alive.
 * `POST /session/clear` → "start fresh": deletes the caller's room, clears
 *   the cookie, and seeds nothing (next request mints a new empty room).
 * `POST /session/reset` → starts a brand-new room for the visitor:
 *   in a single database transaction, the old room's items are deleted and the
 *   new room is seeded with the example roster; only after that transaction
 *   commits is the new signed session cookie issued.
 *
 * This is the ONLY path that writes example rows. Rooms are no longer seeded
 * automatically (see `middlewares/requireSession`), so this endpoint is what
 * backs the "show me examples" control in the empty state. It is also the
 * "start fresh" control, which is why it deletes the old room first.
 *
 * Because the caller can destroy their own room, the route is rate limited.
 */

import { Router, type IRouter, type Request, type Response } from "express";
import { randomUUID } from "node:crypto";
import { clearSession, setSessionCookie } from "../lib/session";
import { clearRoom, resetRoom } from "../seed";
import { createRateLimiter } from "../middlewares/rate-limit";
import { RATE_LIMIT_MAX_RESET, RATE_LIMIT_WINDOW_MS } from "../config";

const router: IRouter = Router();

/**
 * Resetting deletes the old room's rows and inserts four example rows into a
 * brand-new room, so each call is a delete plus four inserts. Cap it per IP.
 */
const resetLimiter = createRateLimiter({
  windowMs: RATE_LIMIT_WINDOW_MS,
  max: RATE_LIMIT_MAX_RESET,
  message: "Too many session resets. Please try again later.",
});

// GET /api/session
router.get("/session", async (_req: Request, res: Response): Promise<void> => {
  // The session layer is alive. We deliberately do NOT return the ephemeral
  // `ownerId` to the client — it's an internal identity, not something the
  // UI needs, and exposing it is unnecessary information disclosure.
  res.json({ demo: true });
});

// POST /api/session/reset
router.post("/session/reset", resetLimiter, async (req: Request, res: Response): Promise<void> => {
  const oldOwnerId = req.ownerId;
  const newOwnerId = randomUUID();

  // 1. Delete Room A and seed Room B atomically so a failure leaves the
  //    previous room intact instead of partially updated.
  await resetRoom(oldOwnerId, newOwnerId);

  // 2. Write the new signed room cookie only after the database commit
  //    succeeds, so a failed reset never switches the browser away from Room A.
  setSessionCookie(res, newOwnerId);

  res.json({ demo: true, reset: true });
});

// POST /api/session/clear
// "Start fresh": delete the caller's own room and clear the HttpOnly cookie
// server-side. Nothing is seeded — the next request mints a new empty room.
// This is the visible escape hatch for a shared/demo browser, where a
// browser-session cookie can otherwise resurrect the previous visitor's room
// after a tab close or session restore. Same per-IP cap as reset: it is a
// delete, so it gets the same rate limit.
router.post("/session/clear", resetLimiter, async (req: Request, res: Response): Promise<void> => {
  await clearRoom(req.ownerId);
  clearSession(res);
  res.json({ demo: true, cleared: true });
});

export default router;
