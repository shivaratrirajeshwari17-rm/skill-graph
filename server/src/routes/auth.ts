import crypto from "node:crypto";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import type { Env } from "../config/env.js";
import {
  createRequireAuth,
  createRequireCsrf,
  REFRESH_COOKIE_NAME,
} from "../middleware/auth.js";
import { AppError } from "../middleware/errorHandler.js";
import { validateBody } from "../middleware/validate.js";
import { ProfileModel } from "../models/Profile.js";
import { RefreshTokenModel } from "../models/RefreshToken.js";
import { UserModel } from "../models/User.js";
import {
  clearAuthCookies,
  generateCsrfToken,
  generateRefreshToken,
  hashPassword,
  hashRefreshToken,
  setAuthCookies,
  signAccessToken,
  verifyPassword,
} from "../services/authTokens.js";

const registerSchema = z.object({
  email: z.string().email().max(254).transform((s) => s.toLowerCase().trim()),
  password: z.string().min(8).max(128),
  name: z.string().trim().min(1).max(120),
});

const loginSchema = z.object({
  email: z.string().email().max(254).transform((s) => s.toLowerCase().trim()),
  password: z.string().min(1).max(128),
});

export function createAuthRouter(env: Env): Router {
  const router = Router();
  const requireAuth = createRequireAuth(env);
  const requireCsrf = createRequireCsrf(env);

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: env.NODE_ENV === "test" ? 1000 : 30,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
      res.status(429).json({
        error: {
          code: "RATE_LIMITED",
          message: "Too many authentication requests. Please try again later.",
          details: null,
          requestId: req.requestId ?? "unknown",
        },
      });
    },
  });

  async function issueSession(
    userId: string,
    role: "user" | "admin",
    family: string,
    res: Parameters<typeof setAuthCookies>[0],
  ): Promise<string> {
    const accessToken = signAccessToken(userId, role, env);
    const refreshToken = generateRefreshToken();
    const csrfToken = generateCsrfToken();
    const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);

    await RefreshTokenModel.create({
      userId,
      tokenHash: hashRefreshToken(refreshToken),
      family,
      expiresAt,
      revokedAt: null,
    });

    setAuthCookies(res, refreshToken, csrfToken, env);
    return accessToken;
  }

  router.post("/register", authLimiter, validateBody(registerSchema), async (req, res, next) => {
    try {
      const { email, password, name } = req.body as z.infer<typeof registerSchema>;
      const existing = await UserModel.findOne({ email }).lean();
      if (existing) {
        next(new AppError(409, "EMAIL_EXISTS", "An account with this email already exists."));
        return;
      }

      const passwordHash = await hashPassword(password);
      // Public registration always creates a standard "user" account
      const user = await UserModel.create({
        email,
        passwordHash,
        name,
        role: "user",
        active: true,
      });
      await ProfileModel.create({ userId: user._id });

      const family = crypto.randomUUID();
      const accessToken = await issueSession(user._id.toString(), user.role, family, res);

      res.status(201).json({
        accessToken,
        expiresInSeconds: env.ACCESS_TOKEN_TTL_MIN * 60,
        user: {
          id: user._id.toString(),
          email: user.email,
          name: user.name,
          role: user.role,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/login", authLimiter, validateBody(loginSchema), async (req, res, next) => {
    try {
      const { email, password } = req.body as z.infer<typeof loginSchema>;
      const user = await UserModel.findOne({ email });
      if (!user || !(await verifyPassword(password, user.passwordHash))) {
        next(new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password."));
        return;
      }
      if (!user.active) {
        next(new AppError(403, "ACCOUNT_INACTIVE", "This account has been deactivated."));
        return;
      }

      const family = crypto.randomUUID();
      const accessToken = await issueSession(user._id.toString(), user.role, family, res);

      res.json({
        accessToken,
        expiresInSeconds: env.ACCESS_TOKEN_TTL_MIN * 60,
        user: {
          id: user._id.toString(),
          email: user.email,
          name: user.name,
          role: user.role,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/refresh", authLimiter, requireCsrf, async (req, res, next) => {
    try {
      const rawToken = req.cookies?.[REFRESH_COOKIE_NAME];
      if (typeof rawToken !== "string" || !rawToken) {
        clearAuthCookies(res, env);
        next(new AppError(401, "REFRESH_TOKEN_MISSING", "Refresh token is missing."));
        return;
      }

      const tokenHash = hashRefreshToken(rawToken);
      const record = await RefreshTokenModel.findOne({ tokenHash });
      if (!record) {
        clearAuthCookies(res, env);
        next(new AppError(401, "REFRESH_TOKEN_INVALID", "Refresh token is invalid."));
        return;
      }

      // Reuse detection: if an already-revoked token is replayed, revoke the entire family
      if (record.revokedAt !== null) {
        await RefreshTokenModel.updateMany(
          { family: record.family, revokedAt: null },
          { $set: { revokedAt: new Date() } },
        );
        clearAuthCookies(res, env);
        next(
          new AppError(
            401,
            "REFRESH_TOKEN_REUSE",
            "Session invalidated due to refresh token reuse. Please sign in again.",
          ),
        );
        return;
      }

      if (record.expiresAt.getTime() <= Date.now()) {
        record.revokedAt = new Date();
        await record.save();
        clearAuthCookies(res, env);
        next(new AppError(401, "REFRESH_TOKEN_EXPIRED", "Refresh token has expired."));
        return;
      }

      const user = await UserModel.findById(record.userId).lean();
      if (!user || !user.active) {
        record.revokedAt = new Date();
        await record.save();
        clearAuthCookies(res, env);
        next(new AppError(401, "ACCOUNT_INACTIVE", "Account is inactive or no longer exists."));
        return;
      }

      // Rotate token inside the same family
      record.revokedAt = new Date();
      await record.save();
      const accessToken = await issueSession(
        user._id.toString(),
        user.role,
        record.family,
        res,
      );

      res.json({
        accessToken,
        expiresInSeconds: env.ACCESS_TOKEN_TTL_MIN * 60,
        user: {
          id: user._id.toString(),
          email: user.email,
          name: user.name,
          role: user.role,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.post("/logout", requireCsrf, async (req, res, next) => {
    try {
      const rawToken = req.cookies?.[REFRESH_COOKIE_NAME];
      if (typeof rawToken === "string" && rawToken) {
        const tokenHash = hashRefreshToken(rawToken);
        const record = await RefreshTokenModel.findOne({ tokenHash }).lean();
        if (record) {
          await RefreshTokenModel.updateMany(
            { family: record.family, revokedAt: null },
            { $set: { revokedAt: new Date() } },
          );
        }
      }
      clearAuthCookies(res, env);
      res.status(204).send();
    } catch (err) {
      next(err);
    }
  });

  router.get("/me", requireAuth, (req, res) => {
    res.json({ user: req.user });
  });

  return router;
}
