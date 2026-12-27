import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import type { Response } from "express";
import jwt from "jsonwebtoken";
import type { Env } from "../config/env.js";
import { CSRF_COOKIE_NAME, REFRESH_COOKIE_NAME } from "../middleware/auth.js";

const BCRYPT_ROUNDS = 12;

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function signAccessToken(userId: string, role: "user" | "admin", env: Env): string {
  return jwt.sign(
    { sub: userId, role, typ: "access" },
    env.JWT_ACCESS_SECRET,
    { expiresIn: `${env.ACCESS_TOKEN_TTL_MIN}m` },
  );
}

export function generateRefreshToken(): string {
  return crypto.randomBytes(48).toString("base64url");
}

export function generateCsrfToken(): string {
  return crypto.randomBytes(24).toString("base64url");
}

export function hashRefreshToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function setAuthCookies(
  res: Response,
  refreshToken: string,
  csrfToken: string,
  env: Env,
): void {
  const isProd = env.NODE_ENV === "production";
  const maxAgeMs = env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000;

  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/api/v1/auth",
    maxAge: maxAgeMs,
  });

  // Readable by frontend JS to send back in X-CSRF-Token header (double-submit pattern)
  res.cookie(CSRF_COOKIE_NAME, csrfToken, {
    httpOnly: false,
    secure: isProd,
    sameSite: "lax",
    path: "/",
    maxAge: maxAgeMs,
  });
}

export function clearAuthCookies(res: Response, env: Env): void {
  const isProd = env.NODE_ENV === "production";
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/api/v1/auth",
  });
  res.clearCookie(CSRF_COOKIE_NAME, {
    httpOnly: false,
    secure: isProd,
    sameSite: "lax",
    path: "/",
  });
}
