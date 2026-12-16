import { describe, expect, it, vi } from "vitest";

const envState = vi.hoisted(() => ({
  url: undefined as string | undefined,
  key: undefined as string | undefined,
}));

vi.mock("@/config/env", () => ({
  get clientEnv() {
    return {
      VITE_APP_NAME: "Gym Management",
      VITE_SUPABASE_URL: envState.url,
      VITE_SUPABASE_PUBLISHABLE_KEY: envState.key,
    };
  },
}));

import { getSupabaseBrowserClient, isSupabaseBrowserConfigured } from "@/integrations/supabase/browser";

describe("browser Supabase client", () => {
  it("is null when VITE_SUPABASE_* are not configured (mock mode)", () => {
    expect(isSupabaseBrowserConfigured()).toBe(false);
    expect(getSupabaseBrowserClient()).toBeNull();
  });

  it("creates a client when URL + publishable key are configured", () => {
    envState.url = "http://localhost:8005";
    envState.key = "sb_publishable_test";
    expect(isSupabaseBrowserConfigured()).toBe(true);
    expect(getSupabaseBrowserClient()).not.toBeNull();
  });
});
