import { io, Socket } from "socket.io-client";
import { getAccessToken } from "./axios";
import { DEFAULT_API_ORIGIN } from "./apiOrigin";

// The socket talks to the API origin directly (the browser does not proxy
// WebSockets), and authenticates with the in-memory access token. The token is
// never read from storage.
const getBaseUrl = () => {
  const explicit = process.env.NEXT_PUBLIC_SOCKET_URL;
  if (explicit) return explicit;

  const apiUrl = process.env.NEXT_PUBLIC_API_URL;
  if (apiUrl && apiUrl.startsWith("http")) {
    return apiUrl.replace(/\/api\/v1\/?$/, "");
  }

  return process.env.NODE_ENV === "production" ? DEFAULT_API_ORIGIN : "http://localhost:5000";
};

const resolveToken = (): string | null => getAccessToken();

let socket: Socket | null = null;

export const connectSocket = () => {
  if (socket?.connected) return socket;

  const token = resolveToken();
  if (!token) return null;

  socket = io(getBaseUrl(), {
    auth: { token },
    transports: ["websocket", "polling"],
  });

  socket.on("connect_error", (err) => {
    console.error("Socket connection error:", err.message);
  });

  return socket;
};

export const getSocket = () => socket;

export const disconnectSocket = () => {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
};

export const joinPostRoom = (postId: string) => {
  socket?.emit("join:post", postId);
};

export const leavePostRoom = (postId: string) => {
  socket?.emit("leave:post", postId);
};

export const joinConversationRoom = (conversationId: string) => {
  socket?.emit("join:conversation", conversationId);
};

export const leaveConversationRoom = (conversationId: string) => {
  socket?.emit("leave:conversation", conversationId);
};

export const emitTyping = (conversationId: string, userId: string) => {
  socket?.emit("message:typing", { conversationId, userId });
};
