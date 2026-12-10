import { Server as HttpServer } from "http";
import { Server } from "socket.io";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { config } from "../config/env";
import Conversation from "../models/conversation.model";

let io: Server | null = null;

const parseCookies = (cookieHeader?: string): Record<string, string> => {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) return cookies;
  for (const pair of cookieHeader.split(";")) {
    const [key, ...rest] = pair.trim().split("=");
    if (key) cookies[key.trim()] = rest.join("=");
  }
  return cookies;
};

// A room may only be joined by a participant. Without this check any authenticated
// socket could subscribe to another pair's conversation and read their messages.
const isConversationParticipant = async (
  conversationId: string,
  userId: string
): Promise<boolean> => {
  if (typeof conversationId !== "string" || !mongoose.isValidObjectId(conversationId)) {
    return false;
  }
  const conversation = await Conversation.exists({
    _id: conversationId,
    participants: userId,
  });
  return !!conversation;
};

export const initSocket = (httpServer: HttpServer) => {
  const corsOrigins = config.corsOrigin.split(",").map((o) => o.trim());

  io = new Server(httpServer, {
    cors: {
      origin: corsOrigins,
      credentials: true,
    },
  });

  io.use(async (socket, next) => {
    try {
      let token = socket.handshake.auth.token;

      if (!token) {
        const cookies = parseCookies(socket.handshake.headers.cookie);
        token = cookies.accessToken;
      }

      if (!token) {
        return next(new Error("Authentication required"));
      }

      const decoded = jwt.verify(token, config.jwtAccessSecret) as { id: string };
      (socket as any).userId = decoded.id;
      next();
    } catch {
      next(new Error("Invalid token"));
    }
  });

  io.on("connection", (socket) => {
    const userId = (socket as any).userId;

    socket.join(`user:${userId}`);

    socket.on("join:post", (postId: string) => {
      socket.join(`post:${postId}`);
    });

    socket.on("leave:post", (postId: string) => {
      socket.leave(`post:${postId}`);
    });

    socket.on("join:conversation", async (conversationId: string) => {
      try {
        if (await isConversationParticipant(conversationId, userId)) {
          socket.join(`conversation:${conversationId}`);
        }
      } catch {
        // A bad id or a database blip must never crash the socket handler.
      }
    });

    socket.on("leave:conversation", (conversationId: string) => {
      socket.leave(`conversation:${conversationId}`);
    });

    socket.on("message:typing", (data: { conversationId: string }) => {
      if (!data || typeof data.conversationId !== "string") return;
      const room = `conversation:${data.conversationId}`;
      // Only relay from a socket that is actually in that conversation, and always
      // send the authenticated user id so typing events cannot be spoofed.
      if (!socket.rooms.has(room)) return;
      socket.to(room).emit("message:typing", { conversationId: data.conversationId, userId });
    });

    socket.on("disconnect", () => {});
  });

  return io;
};

export const getIO = (): Server => {
  if (!io) throw new Error("Socket.io not initialized");
  return io;
};

export const emitPostLike = (postId: string, userId: string, likesCount: number, isLiked: boolean) => {
  if (!io) return;
  io.to(`post:${postId}`).emit("post:like", { postId, userId, likesCount, isLiked });
};

export const emitCommentCreated = (postId: string, comment: any) => {
  if (!io) return;
  io.to(`post:${postId}`).emit("comment:created", { postId, comment });
};

export const emitCommentUpdated = (postId: string, commentId: string, text: string, updatedAt: string) => {
  if (!io) return;
  io.to(`post:${postId}`).emit("comment:updated", { postId, commentId, text, updatedAt });
};

export const emitCommentDeleted = (postId: string, commentId: string, deletedCount?: number) => {
  if (!io) return;
  io.to(`post:${postId}`).emit("comment:deleted", { postId, commentId, deletedCount });
};

export const emitNotification = (recipientId: string, notification: any) => {
  if (!io) return;
  io.to(`user:${recipientId}`).emit("notification:new", notification);
};

export const emitNewMessage = (conversationId: string, message: any, participants: string[]) => {
  if (!io) return;
  const srv = io;
  srv.to(`conversation:${conversationId}`).emit("message:new", { conversationId, message });
  participants.forEach((pid) => {
    srv.to(`user:${pid}`).emit("message:new", { conversationId, message });
  });
};
