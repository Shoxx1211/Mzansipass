import { useEffect, useState } from "react";
import { Capacitor } from "@capacitor/core";

// Public OAuth Client IDs are not secrets. The backend is the authority:
// Render's runtime config can change without rebuilding old PWA assets.
const builtClientId = import.meta.env["VITE_GOOGLE_CLIENT_ID"]?.trim() ?? "";
let cached: string | null = null;

export function useGoogleClientId(): {
  clientId: string;
  checking: boolean;
} {
  const native = Capacitor.isNativePlatform();
  const [clientId, setClientId] = useState(
    native ? "" : cached ?? builtClientId,
  );
  const [checking, setChecking] = useState(!native && !cached);

  useEffect(() => {
    if (native) return;
    if (cached !== null) {
      setClientId(cached);
      setChecking(false);
      return;
    }
    const abort = new AbortController();
    const timeout = window.setTimeout(() => abort.abort(), 7000);
    void fetch("/api/auth/google/config", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      signal: abort.signal,
    }).then(async response => {
      if (!response.ok) throw new Error("Google config unavailable");
      const data = await response.json() as { clientId?: unknown };
      const id = typeof data.clientId === "string"
        && data.clientId.trim().endsWith(".apps.googleusercontent.com")
        ? data.clientId.trim() : "";
      cached = id;
      setClientId(id);
    }).catch(() => {
      // A web build may contain the public Client ID, so don't hide Google
      // sign-in merely because a free server is still waking up.
      setClientId(builtClientId);
    }).finally(() => {
      window.clearTimeout(timeout);
      setChecking(false);
    });
    return () => {
      abort.abort();
      window.clearTimeout(timeout);
    };
  }, [native]);

  return { clientId: native ? "" : clientId, checking: !native && checking };
}
