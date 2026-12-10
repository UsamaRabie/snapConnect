import crypto from "crypto";
import jwt from "jsonwebtoken";
import User from "../models/user.model";
import RefreshToken from "../models/refreshToken.model";
import { config } from "../config/env";
import { ApiError } from "../utils/apiError";

interface TokenPayload {
  id: string;
  jti: string;
  /** The user's tokenVersion at issue time; a mismatch means the token is dead. */
  tv?: number;
}

interface Tokens {
  accessToken: string;
  refreshToken: string;
}

const durationToMs = (value: string): number => {
  const match = /^(\d+)\s*([smhd])?$/i.exec(String(value).trim());
  if (!match) return 7 * 24 * 60 * 60 * 1000;
  const amount = parseInt(match[1], 10);
  const unit = (match[2] || "s").toLowerCase();
  const multipliers: Record<string, number> = {
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000,
  };
  return amount * multipliers[unit];
};

const generateAccessToken = (payload: TokenPayload): string => {
  return jwt.sign(payload, config.jwtAccessSecret, {
    expiresIn: config.jwtAccessExpiresIn as any,
  });
};

const generateRefreshToken = (payload: TokenPayload): string => {
  return jwt.sign(payload, config.jwtRefreshSecret, {
    expiresIn: config.jwtRefreshExpiresIn as any,
  });
};

const issueTokens = async (userId: string, tokenVersion = 0): Promise<Tokens> => {
  const jti = crypto.randomUUID();
  const payload: TokenPayload = { id: userId, jti, tv: tokenVersion };

  await RefreshToken.create({
    user: userId,
    jti,
    expiresAt: new Date(Date.now() + durationToMs(config.jwtRefreshExpiresIn)),
  });

  return {
    accessToken: generateAccessToken(payload),
    refreshToken: generateRefreshToken(payload),
  };
};

const sanitizeUser = (user: any) => ({
  id: user._id,
  username: user.username,
  email: user.email,
  fullName: user.fullName,
  avatar: user.avatar,
  bio: user.bio,
  followersCount: user.followersCount,
  followingCount: user.followingCount,
  createdAt: user.createdAt,
});

export const registerUser = async (
  username: string,
  email: string,
  password: string,
  fullName: string
) => {
  const existingUser = await User.findOne({
    $or: [{ email }, { username }],
  });

  if (existingUser) {
    const field = existingUser.email === email ? "email" : "username";
    throw new ApiError(409, `A user with this ${field} already exists`);
  }

  const user = await User.create({ username, email, password, fullName });
  const tokens = await issueTokens(user._id.toString(), user.tokenVersion ?? 0);

  return {
    user: sanitizeUser(user),
    tokens,
  };
};

export const loginUser = async (email: string, password: string) => {
  const user = await User.findOne({ email }).select("+password");

  if (!user) {
    throw new ApiError(401, "Invalid email or password");
  }

  const isMatch = await user.comparePassword(password);
  if (!isMatch) {
    throw new ApiError(401, "Invalid email or password");
  }

  const tokens = await issueTokens(user._id.toString(), user.tokenVersion ?? 0);

  return {
    user: sanitizeUser(user),
    tokens,
  };
};

/**
 * Verifies a refresh token against its stored record, revokes it, and issues a
 * new pair (rotation). A replayed or revoked token is rejected instead of being
 * silently accepted forever.
 */
export const refreshUserToken = async (refreshToken: string) => {
  let decoded: TokenPayload;
  try {
    decoded = jwt.verify(refreshToken, config.jwtRefreshSecret) as TokenPayload;
  } catch {
    throw new ApiError(401, "Invalid or expired refresh token");
  }

  if (!decoded?.id || !decoded?.jti) {
    throw new ApiError(401, "Invalid or expired refresh token");
  }

  const stored = await RefreshToken.findOne({
    jti: decoded.jti,
    user: decoded.id,
    revokedAt: null,
    expiresAt: { $gt: new Date() },
  });

  if (!stored) {
    throw new ApiError(401, "Invalid or expired refresh token");
  }

  const user = await User.findById(decoded.id);
  if (!user) {
    throw new ApiError(401, "User not found");
  }

  stored.revokedAt = new Date();
  await stored.save();

  return issueTokens(user._id.toString(), user.tokenVersion ?? 0);
};

/** Ends one session (the pair that owns this refresh token id). */
export const logoutUser = async (userId: string, jti?: string) => {
  if (jti) {
    await RefreshToken.updateOne(
      { user: userId, jti, revokedAt: null },
      { revokedAt: new Date() }
    );
    return;
  }
  await RefreshToken.updateMany(
    { user: userId, revokedAt: null },
    { revokedAt: new Date() }
  );
};

/** Ends every session, used when a password changes. */
export const revokeAllSessions = async (userId: string) => {
  await RefreshToken.updateMany(
    { user: userId, revokedAt: null },
    { revokedAt: new Date() }
  );
};

export const changeUserPassword = async (
  userId: string,
  currentPassword: string,
  newPassword: string
) => {
  const user = await User.findById(userId).select("+password");

  if (!user) {
    throw new ApiError(404, "User not found");
  }

  const isMatch = await user.comparePassword(currentPassword);
  if (!isMatch) {
    throw new ApiError(401, "Current password is incorrect");
  }

  if (currentPassword === newPassword) {
    throw new ApiError(400, "New password must be different from the current one");
  }

  user.password = newPassword;
  await user.save();

  // Bumping the version invalidates every access token that was already issued,
  // so a password change ends sessions immediately instead of after 15 minutes.
  await User.updateOne({ _id: userId }, { $inc: { tokenVersion: 1 } });
  await revokeAllSessions(userId);

  return { message: "Password updated. Please log in again." };
};

export const getCurrentUser = async (userId: string) => {
  const user = await User.findById(userId);

  if (!user) {
    throw new ApiError(404, "User not found");
  }

  return sanitizeUser(user);
};
