import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import express, { type Request, type Response, type NextFunction } from "express";
import cookieParser from "cookie-parser";
import { SESSION_COOKIE } from "../lib/session";

const { resetRoomMock, clearRoomMock } = vi.hoisted(() => ({
  resetRoomMock: vi.fn<(oldOwnerId: string, newOwnerId: string) => Promise<void>>(),
  clearRoomMock: vi.fn<(ownerId: string) => Promise<void>>(),
}));

vi.mock("../seed", () => ({
  resetRoom: resetRoomMock,
  clearRoom: clearRoomMock,
}));

import requireSession from "../middlewares/requireSession";
import { errorHandler } from "../middlewares/error-handler";
import sessionRouter from "./session";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function extractCookiePair(setCookieHeader: string): string {
  return setCookieHeader.split(";")[0];
}

function extractOwnerId(cookiePair: string): string {
  const value = decodeURIComponent(cookiePair.slice(`${SESSION_COOKIE}=`.length));
  return value.slice(0, value.lastIndexOf("."));
}

describe("POST /api/session/reset", () => {
  let server: Server;
  let baseUrl: string;
  let activeRes: Response | undefined;
  let activeReqOwnerId: string | undefined;

  beforeAll(async () => {
    const app = express();
    app.use(cookieParser());
    app.use(requireSession);
    app.use((req: Request, res: Response, next: NextFunction) => {
      activeReqOwnerId = req.ownerId;
      activeRes = res;
      next();
    });
    app.use("/api", sessionRouter);
    app.use(errorHandler);

    await new Promise<void>((resolve) => {
      server = app.listen(0, "127.0.0.1", () => resolve());
    });
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  beforeEach(() => {
    resetRoomMock.mockReset();
    clearRoomMock.mockReset();
    activeRes = undefined;
    activeReqOwnerId = undefined;
  });

  async function mintSessionCookie(): Promise<{ cookiePair: string; ownerId: string }> {
    const res = await fetch(`${baseUrl}/api/session`);
    expect(res.status).toBe(200);
    const setCookies = res.headers.getSetCookie();
    expect(setCookies).toHaveLength(1);
    const cookiePair = extractCookiePair(setCookies[0]);
    return { cookiePair, ownerId: extractOwnerId(cookiePair) };
  }

  it("resets the database room before issuing the new signed session cookie", async () => {
    const { cookiePair: roomACookie, ownerId: roomAId } = await mintSessionCookie();
    let cookieHeaderDuringReset: unknown = "unset";

    resetRoomMock.mockImplementation(async () => {
      cookieHeaderDuringReset = activeRes?.getHeader("set-cookie");
    });

    const res = await fetch(`${baseUrl}/api/session/reset`, {
      method: "POST",
      headers: { cookie: roomACookie },
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ demo: true, reset: true });

    // Set-Cookie must not have been written before resetRoom finished.
    expect(cookieHeaderDuringReset).toBeUndefined();

    expect(resetRoomMock).toHaveBeenCalledTimes(1);
    const [calledOldId, calledNewId] = resetRoomMock.mock.calls[0];
    expect(calledOldId).toBe(roomAId);
    expect(UUID_RE.test(calledNewId)).toBe(true);
    expect(calledNewId).not.toBe(roomAId);

    const setCookies = res.headers.getSetCookie();
    expect(setCookies).toHaveLength(1);
    const roomBCookie = extractCookiePair(setCookies[0]);
    expect(extractOwnerId(roomBCookie)).toBe(calledNewId);
    expect(setCookies[0]).toContain("HttpOnly");
  });

  it("does not send a new cookie when the database reset fails", async () => {
    const { cookiePair: roomACookie, ownerId: roomAId } = await mintSessionCookie();

    resetRoomMock.mockRejectedValue(new Error("database write failed"));

    const res = await fetch(`${baseUrl}/api/session/reset`, {
      method: "POST",
      headers: { cookie: roomACookie },
    });

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Internal server error" });

    // No Set-Cookie header on error, so the browser keeps Room A's cookie.
    expect(res.headers.getSetCookie()).toEqual([]);

    // Confirm the browser's existing Room A cookie still maps to Room A.
    const followUp = await fetch(`${baseUrl}/api/session`, {
      headers: { cookie: roomACookie },
    });
    expect(followUp.status).toBe(200);
    expect(followUp.headers.getSetCookie()).toEqual([]);
    expect(activeReqOwnerId).toBe(roomAId);
  });

  it("clears only the caller's room and expires the HttpOnly cookie", async () => {
    const { cookiePair: roomACookie, ownerId: roomAId } = await mintSessionCookie();

    const res = await fetch(`${baseUrl}/api/session/clear`, {
      method: "POST",
      headers: { cookie: roomACookie },
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ demo: true, cleared: true });
    expect(clearRoomMock).toHaveBeenCalledTimes(1);
    expect(clearRoomMock).toHaveBeenCalledWith(roomAId);

    const setCookies = res.headers.getSetCookie();
    expect(setCookies).toHaveLength(1);
    expect(setCookies[0]).toContain(`${SESSION_COOKIE}=;`);
    expect(setCookies[0]).toContain("HttpOnly");
    expect(setCookies[0]).toMatch(/Expires=Thu, 01 Jan 1970|Max-Age=0/);
  });

  it("does not clear the cookie when deleting the room fails", async () => {
    const { cookiePair: roomACookie } = await mintSessionCookie();
    clearRoomMock.mockRejectedValue(new Error("database delete failed"));

    const res = await fetch(`${baseUrl}/api/session/clear`, {
      method: "POST",
      headers: { cookie: roomACookie },
    });

    expect(res.status).toBe(500);
    expect(res.headers.getSetCookie()).toEqual([]);
  });
});
