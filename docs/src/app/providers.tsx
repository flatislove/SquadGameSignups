import { createContext, useContext, useMemo, type PropsWithChildren } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "./query-client";

export interface SignupSessionContextValue {
  apiBaseUrl: string;
  initDataRaw: string;
  communityId?: string;
}

const SignupSessionContext = createContext<SignupSessionContextValue>({
  apiBaseUrl: import.meta.env.VITE_API_BASE_URL ?? "",
  initDataRaw: "",
  communityId: undefined,
});

export function useSignupSession(): SignupSessionContextValue {
  return useContext(SignupSessionContext);
}

interface AppProvidersProps extends PropsWithChildren {
  apiBaseUrl?: string;
  initDataRaw?: string;
  communityId?: string;
}

export function AppProviders({
  children,
  apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? "",
  initDataRaw = "",
  communityId,
}: AppProvidersProps) {
  const value = useMemo(
    () => ({ apiBaseUrl, initDataRaw, communityId }),
    [apiBaseUrl, initDataRaw, communityId]
  );

  return (
    <QueryClientProvider client={queryClient}>
      <SignupSessionContext.Provider value={value}>
        {children}
      </SignupSessionContext.Provider>
    </QueryClientProvider>
  );
}