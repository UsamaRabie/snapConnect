"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useAuthStore } from "@/store/authStore";
import { LoadingSpinner } from "@/components/common/LoadingSpinner";

interface AuthGuardProps {
  children: ReactNode;
}

export function AuthGuard({ children }: AuthGuardProps) {
  const router = useRouter();
  const { isAuthenticated, isLoading, hasChecked, checkAuth } = useAuthStore();

  useEffect(() => {
    checkAuth();
  }, []);

  // Wait for the first check to finish before redirecting. Reading isLoading on
  // the very first render (false, not yet authenticated) bounced signed-in users
  // to /login on every hard load.
  useEffect(() => {
    if (hasChecked && !isAuthenticated) {
      router.replace("/login");
    }
  }, [isAuthenticated, hasChecked, router]);

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-dark-950">
        <div className="text-center">
          <LoadingSpinner size="lg" />
          <p className="mt-4 text-sm text-dark-400">Loading...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return null;
  }

  return <>{children}</>;
}
