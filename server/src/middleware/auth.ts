import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import type { Env } from "../config/env.js";
import { UserModel } from "../models/User.js";
import { AppError } from "./errorHandler.js";

export const REFRESH_COOKIE_NAME = "sg_refresh";
export const CSRF_COOKIE_NAME = "sg_csrf";
export const CSRF_HEADER_NAME = "x-csrf-token";

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: "user" | "admin";
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

interface AccessPayload {
  sub: string;
  role: "user" | "admin";
  typ: "access";
}

export function createRequireAuth(env: Env) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const authHeader = req.header("authorization") ?? "";
    if (!authHeader.startsWith("Bearer ")) {
      next(new AppError(401, "UNAUTHORIZED", "Missing or invalid authorization token."));
      return;
    }
    const token = authHeader.slice(7).trim();
    try {
      const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as AccessPayload;
      if (decoded.typ !== "access" || !decoded.sub) {
        next(new AppError(401, "UNAUTHORIZED", "Invalid access token."));
        return;
      }
      const user = await UserModel.findById(decoded.sub).lean();
      if (!user || !user.active) {
        next(new AppError(401, "ACCOUNT_INACTIVE", "Account is inactive or no longer exists."));
        return;
      }
      req.user = {
        id: user._id.toString(),
        email: user.email,
        name: user.name,
        role: user.role,
      };
      next();
    } catch {
      next(new AppError(401, "TOKEN_EXPIRED_OR_INVALID", "Access token is invalid or expired."));
    }
  };
}

export function requireRole(role: "admin") {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new AppError(401, "UNAUTHORIZED", "Authentication required."));
      return;
    }
    if (req.user.role !== role) {
      next(new AppError(403, "FORBIDDEN", "You do not have permission for this action."));
      return;
    }
    next();
  };
}

function safeEqualStrings(a: string, b: string): boolean {
  const ab = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

/**
 * Double-submit CSRF check for cookie-authenticated endpoints (refresh/logout).
 * Also validates Origin allowlist when the browser sends an Origin header.
 */
export function createRequireCsrf(env: Env) {
  const allowedOrigins = new Set(
    env.CORS_ORIGIN.split(",")
      .map((o) => o.trim())
      .filter(Boolean),
  );
  return (req: Request, _res: Response, next: NextFunction): void => {
    const origin = req.header("origin");
    if (origin && allowedOrigins.size > 0 && !allowedOrigins.has(origin)) {
      next(new AppError(403, "CSRF_ORIGIN_DENIED", "Request origin is not allowed."));
      return;
    }
    const csrfCookie = req.cookies?.[CSRF_COOKIE_NAME];
    const csrfHeader = req.header(CSRF_HEADER_NAME);
    if (
      typeof csrfCookie !== "string" ||
      typeof csrfHeader !== "string" ||
      !csrfCookie ||
      !csrfHeader ||
      !safeEqualStrings(csrfCookie, csrfHeader)
    ) {
      next(new AppError(403, "CSRF_TOKEN_INVALID", "Missing or invalid CSRF token."));
      return;
    }
    next();
  };
}
