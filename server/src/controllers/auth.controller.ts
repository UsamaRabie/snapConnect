import { Request, Response } from "express";
import { catchAsync } from "../utils/catchAsync";
import { sendResponse } from "../utils/apiResponse";
import * as authService from "../services/auth.service";
import { config } from "../config/env";
import { AuthRequest } from "../middleware/auth";

const ACCESS_TOKEN_MAX_AGE = 15 * 60 * 1000;
const REFRESH_TOKEN_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

// The client is deployed on a different origin from the API, so the refresh
// cookie has to be SameSite=None in production or the browser will never send it
// back (and every session would die after 15 minutes). SameSite=None requires
// Secure, which is only set in production where the API is served over HTTPS.
const cookieOptions = {
  httpOnly: true,
  secure: config.nodeEnv === "production",
  sameSite: config.nodeEnv === "production" ? ("none" as const) : ("strict" as const),
  path: "/",
};

const setAuthCookies = (res: Response, accessToken: string, refreshToken: string) => {
  res.cookie("accessToken", accessToken, { ...cookieOptions, maxAge: ACCESS_TOKEN_MAX_AGE });
  res.cookie("refreshToken", refreshToken, { ...cookieOptions, maxAge: REFRESH_TOKEN_MAX_AGE });
};

const clearAuthCookies = (res: Response) => {
  res.clearCookie("accessToken", { path: "/" });
  res.clearCookie("refreshToken", { path: "/" });
};

export const register = catchAsync(async (req: Request, res: Response) => {
  const { username, email, password, fullName } = req.body;

  const result = await authService.registerUser(
    username,
    email,
    password,
    fullName
  );

  setAuthCookies(res, result.tokens.accessToken, result.tokens.refreshToken);

  sendResponse(res, {
    statusCode: 201,
    message: "User registered successfully",
    data: {
      user: result.user,
      accessToken: result.tokens.accessToken,
    },
  });
});

export const login = catchAsync(async (req: Request, res: Response) => {
  const { email, password } = req.body;

  const result = await authService.loginUser(email, password);

  setAuthCookies(res, result.tokens.accessToken, result.tokens.refreshToken);

  sendResponse(res, {
    statusCode: 200,
    message: "Login successful",
    data: {
      user: result.user,
      accessToken: result.tokens.accessToken,
    },
  });
});

export const refresh = catchAsync(async (req: Request, res: Response) => {
  const incomingToken =
    req.body.refreshToken || req.cookies?.refreshToken;

  if (!incomingToken) {
    return sendResponse(res, {
      statusCode: 400,
      message: "Refresh token is required",
    });
  }

  const tokens = await authService.refreshUserToken(incomingToken);

  setAuthCookies(res, tokens.accessToken, tokens.refreshToken);

  sendResponse(res, {
    statusCode: 200,
    data: {
      accessToken: tokens.accessToken,
    },
  });
});

export const logout = catchAsync(async (req: AuthRequest, res: Response) => {
  if (req.user) {
    await authService.logoutUser(req.user.id, req.user.jti);
  }

  clearAuthCookies(res);

  sendResponse(res, {
    statusCode: 200,
    message: "Logged out successfully",
  });
});

export const changePassword = catchAsync(async (req: AuthRequest, res: Response) => {
  const { currentPassword, newPassword } = req.body;

  const result = await authService.changeUserPassword(
    req.user!.id,
    currentPassword,
    newPassword
  );

  clearAuthCookies(res);

  sendResponse(res, {
    statusCode: 200,
    message: result.message,
  });
});

export const getMe = catchAsync(async (req: AuthRequest, res: Response) => {
  const user = await authService.getCurrentUser(req.user!.id);

  sendResponse(res, {
    statusCode: 200,
    data: { user },
  });
});
