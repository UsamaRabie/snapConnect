import { create } from "zustand";
import type { IUser, LoginInput, RegisterInput } from "@/types";
import { authApi } from "@/lib/api.service";
import { refreshSession, setAccessToken } from "@/lib/axios";
import { connectSocket, disconnectSocket } from "@/lib/socket";

// The access token is held in memory by lib/axios and never written to
// localStorage, so page scripts cannot read it. A reload rebuilds the session by
// trading the httpOnly refresh cookie for a new access token.

interface AuthState {
  user: IUser | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  /** True once the first session check has finished, success or failure. */
  hasChecked: boolean;
  error: string | null;

  setUser: (user: IUser | null) => void;
  login: (input: LoginInput) => Promise<void>;
  register: (input: RegisterInput) => Promise<void>;
  logout: () => Promise<void>;
  checkAuth: () => Promise<void>;
  clearError: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  isAuthenticated: false,
  isLoading: false,
  hasChecked: false,
  error: null,

  setUser: (user) => set({ user, isAuthenticated: !!user }),

  login: async (input) => {
    set({ isLoading: true, error: null });
    try {
      const result = await authApi.login(input);
      setAccessToken(result.accessToken);
      set({
        user: result.user,
        isAuthenticated: true,
        isLoading: false,
      });
      connectSocket();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Invalid email or password";
      set({ isLoading: false, error: message });
      throw error;
    }
  },

  register: async (input) => {
    set({ isLoading: true, error: null });
    try {
      const result = await authApi.register(input);
      setAccessToken(result.accessToken);
      set({
        user: result.user,
        isAuthenticated: true,
        isLoading: false,
      });
      connectSocket();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Registration failed";
      set({ isLoading: false, error: message });
      throw error;
    }
  },

  logout: async () => {
    try {
      await authApi.logout();
    } catch {
      // Proceed with local logout even if API fails
    } finally {
      setAccessToken(null);
      disconnectSocket();
      set({ user: null, isAuthenticated: false, error: null });
    }
  },

  checkAuth: async () => {
    set({ isLoading: true });
    try {
      // Recover the session from the httpOnly refresh cookie, then read the user.
      const token = await refreshSession();
      if (!token) throw new Error("No session");

      const user = await authApi.getMe();
      set({ user, isAuthenticated: true, isLoading: false, hasChecked: true });
      connectSocket();
    } catch {
      setAccessToken(null);
      disconnectSocket();
      set({
        user: null,
        isAuthenticated: false,
        isLoading: false,
        hasChecked: true,
      });
    }
  },

  clearError: () => set({ error: null }),
}));
