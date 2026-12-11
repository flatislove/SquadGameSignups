import { createContext, useContext, useMemo, type PropsWithChildren } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "./query-client";
import { getSelectedCommunityId } from "./../features/auth/session-store";
import { getTelegramInitData } from "./../shared/telegram/telegram-env";

const DEFAULT_API_BASE_URL = "https://volleyballrender.onrender.com";

export interface SignupSessionContextValue {
  apiBaseUrl: string;
  initDataRaw: string;
  communityId: string | null;
}

function resolveDefaultApiBaseUrl(): string {
  const envUrl = import.meta.env.VITE_API_BASE_URL;
  if (typeof envUrl === "string" && envUrl.trim().length > 0) {
    return envUrl.trim().replace(/\/+$/, "");
  }
  return DEFAULT_API_BASE_URL;
}

export function getDefaultApiBaseUrl(): string {
  return resolveDefaultApiBaseUrl();
}

export function buildApiUrl(
  apiBaseUrl: string | undefined | null,
  path: string
): string {
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  const base =
    typeof apiBaseUrl === "string" && apiBaseUrl.trim().length > 0
      ? apiBaseUrl.trim().replace(/\/+$/, "")
      : resolveDefaultApiBaseUrl();

  if (!base) {
    return cleanPath;
  }

  if (base.endsWith("/api") && cleanPath.startsWith("/api/")) {
    return `${base}${cleanPath.slice(4)}`;
  }

  return `${base}${cleanPath}`;
}

const SignupSessionContext = createContext<SignupSessionContextValue>({
  apiBaseUrl: resolveDefaultApiBaseUrl(),
  initDataRaw: "",
  communityId: null,
});

export function useSignupSession(): SignupSessionContextValue {
  return useContext(SignupSessionContext);
}

export interface AppProvidersProps extends PropsWithChildren {
  apiBaseUrl?: string;
  initDataRaw?: string;
  communityId?: string | null;
}

export function AppProviders({
  children,
  apiBaseUrl,
  initDataRaw,
  communityId,
}: AppProvidersProps) {
  const value = useMemo<SignupSessionContextValue>(() => {
    const resolvedBaseUrl =
      typeof apiBaseUrl === "string" && apiBaseUrl.trim().length > 0
        ? apiBaseUrl.trim().replace(/\/+$/, "")
        : resolveDefaultApiBaseUrl();

    const resolvedInitData =
      typeof initDataRaw === "string" && initDataRaw.trim().length > 0
        ? initDataRaw.trim()
        : getTelegramInitData() ?? "";

    const resolvedCommunityId =
      communityId !== undefined
        ? communityId && communityId.trim().length > 0
          ? communityId.trim()
          : null
        : getSelectedCommunityId();

    return {
      apiBaseUrl: resolvedBaseUrl,
      initDataRaw: resolvedInitData,
      communityId: resolvedCommunityId,
    };
  }, [apiBaseUrl, initDataRaw, communityId]);

  return (
    <QueryClientProvider client={queryClient}>
      <SignupSessionContext.Provider value={value}>
        {children}
      </SignupSessionContext.Provider>
    </QueryClientProvider>
  );
}
