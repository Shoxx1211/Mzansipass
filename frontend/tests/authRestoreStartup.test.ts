import { afterEach, describe, expect, it, vi } from "vitest";

// These tests cover browser startup. Native cookie handling is asynchronous.
vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => false },
  CapacitorCookies: { getCookies: vi.fn() },
  CapacitorHttp: { request: vi.fn() },
}));

import { AuthApi } from "../src/services/authApi";

const authResponse = (token: string, email: string) => ({
  ok: true,
  status: 200,
  headers: { get: () => "application/json" },
  json: async () => ({
    access_token: token,
    user: { id: "test-user", name: "Pulse test passenger", email, role: "passenger" },
  }),
});

afterEach(() => vi.unstubAllGlobals());

describe("Pulse account startup avoids unnecessary server delays", () => {
  it("does not contact the sleeping backend if no refresh CSRF cookie exists", async () => {
    const fetcher = vi.fn();
    vi.stubGlobal("document", { cookie: "" });
    vi.stubGlobal("fetch", fetcher);

    expect(await AuthApi.restore()).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("attempts real server verification when the refresh cookie exists", async () => {
    const fetcher = vi.fn().mockResolvedValue(authResponse("verified-session", "sample@example.com"));
    vi.stubGlobal("document", { cookie: "pulse_refresh_csrf=confirmed-csrf" });
    vi.stubGlobal("fetch", fetcher);

    const account = await AuthApi.restore();
    expect(account?.email).toBe("sample@example.com");
    expect(AuthApi.accessToken).toBe("verified-session");
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [uri, options] = fetcher.mock.calls[0] as [string, RequestInit];
    expect(uri).toBe("/api/auth/refresh");
    expect(options.credentials).toBe("include");
    expect(options.headers).toMatchObject({ "X-CSRF-TOKEN": "confirmed-csrf" });
  });

  it("discards a refresh response after startup was cancelled", async () => {
    let resolveRefresh!: (response: unknown) => void;
    const fetcher = vi.fn().mockImplementation(() =>
      new Promise(resolve => { resolveRefresh = resolve; }));
    vi.stubGlobal("document", { cookie: "pulse_refresh_csrf=old-csrf" });
    vi.stubGlobal("fetch", fetcher);
    const controller = new AbortController();
    const pending = AuthApi.restore(controller.signal);
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));

    controller.abort();
    resolveRefresh(authResponse("late-token", "old@example.com"));
    expect(await pending).toBeNull();
    expect(AuthApi.accessToken).not.toBe("late-token");
  });

  it("late refresh responses cannot overwrite a newer successful sign-in", async () => {
    let resolveRefresh!: (response: unknown) => void;
    const fetcher = vi.fn().mockImplementation((uri: string) => {
      if (uri.endsWith("/refresh")) {
        return new Promise(resolve => { resolveRefresh = resolve; });
      }
      return Promise.resolve(authResponse("new-login-token", "new@example.com"));
    });
    vi.stubGlobal("document", { cookie: "pulse_refresh_csrf=old-csrf" });
    vi.stubGlobal("fetch", fetcher);
    const pending = AuthApi.restore();
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));

    const signedIn = await AuthApi.signIn("new@example.com", "test-only-password");
    expect(signedIn.email).toBe("new@example.com");
    resolveRefresh(authResponse("old-token", "old@example.com"));
    expect(await pending).toBeNull();
    expect(AuthApi.accessToken).toBe("new-login-token");
  });
});
