import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import User from "../models/user.model";
import { config } from "../config/env";
import { ApiError } from "../utils/apiError";

export interface AuthRequest extends Request {
  user?: {
    id: string;
    username: string;
    email: string;
    jti?: string;
  };
}

export const protect = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction
) => {
  try {
    // Bearer only. Accepting the cookie here as well would make every state
    // changing route reachable by a cross-site form post (CSRF); the cookie is
    // used for exactly one thing, POST /auth/refresh.
    const token =
      req.headers.authorization && req.headers.authorization.startsWith("Bearer")
        ? req.headers.authorization.split(" ")[1]
        : undefined;

    if (!token) {
      throw new ApiError(401, "Not authorized. No token provided.");
    }

    const decoded = jwt.verify(token, config.jwtAccessSecret) as {
      id: string;
      jti?: string;
      tv?: number;
    };

    const user = await User.findById(decoded.id).select("-password");

    if (!user) {
      throw new ApiError(401, "User belonging to this token no longer exists.");
    }

    // Tokens issued before a password change carry an older version and are dead.
    if ((decoded.tv ?? 0) !== (user.tokenVersion ?? 0)) {
      throw new ApiError(401, "Session ended. Please log in again.");
    }

    req.user = {
      id: user._id.toString(),
      username: user.username,
      email: user.email,
      jti: decoded.jti,
    };
    next();
  } catch (error) {
    next(error);
  }
};

export const optionalAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction
) => {
  try {
    const token = req.headers.authorization?.startsWith("Bearer")
      ? req.headers.authorization.split(" ")[1]
      : undefined;

    if (!token) return next();

    const decoded = jwt.verify(token, config.jwtAccessSecret) as {
      id: string;
      tv?: number;
    };
    const user = await User.findById(decoded.id).select("-password");

    if (user && (decoded.tv ?? 0) === (user.tokenVersion ?? 0)) {
      req.user = {
        id: user._id.toString(),
        username: user.username,
        email: user.email,
      };
    }
    next();
  } catch {
    next();
  }
};
