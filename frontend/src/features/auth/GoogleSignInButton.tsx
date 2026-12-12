import { useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";

type GoogleCredential = { credential?: string };
type GoogleIdentityApi = {
  initialize(options: { client_id: string; callback: (response: GoogleCredential) => void; ux_mode: "popup" }): void;
  renderButton(element: HTMLElement, options: {
    type: "standard"; theme: "outline"; size: "large"; shape: "rectangular";
    text: "continue_with"; width: number;
  }): void;
};
type GoogleWindow = Window & { google?: { accounts?: { id?: GoogleIdentityApi } } };
const SCRIPT_ID = "pulse-google-identity-services-script";
const CLIENT_ID = import.meta.env["VITE_GOOGLE_CLIENT_ID"]?.trim() ?? "";

export function GoogleSignInButton({
  onCredential,
  disabled,
}: {
  onCredential: (idToken: string) => void;
  disabled: boolean;
}) {
  const element = useRef<HTMLDivElement>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    // Browser/PWA integration only. Android WebViews need a separate
    // Credential Manager flow and OAuth Android client registration.
    if (!CLIENT_ID || Capacitor.isNativePlatform() || !element.current) return;
    let active = true;
    const googleWindow = window as GoogleWindow;
    const draw = () => {
      if (!active || !element.current) return;
      const api = googleWindow.google?.accounts?.id;
      if (!api) {
        setLoadFailed(true);
        return;
      }
      setLoadFailed(false);
      element.current.replaceChildren();
      api.initialize({
        client_id: CLIENT_ID,
        ux_mode: "popup",
        callback: (result) => {
          if (active && typeof result.credential === "string") {
            onCredential(result.credential);
          }
        },
      });
      api.renderButton(element.current, {
        type: "standard",
        theme: "outline",
        size: "large",
        shape: "rectangular",
        text: "continue_with",
        width: 300,
      });
    };

    const existing = document.getElementById(SCRIPT_ID) as HTMLScriptElement | null;
    if (existing) {
      if (googleWindow.google?.accounts?.id) draw();
      else {
        existing.addEventListener("load", draw);
        existing.addEventListener("error", () => { if (active) setLoadFailed(true); });
      }
    } else {
      const script = document.createElement("script");
      script.id = SCRIPT_ID;
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      script.defer = true;
      script.addEventListener("load", draw);
      script.addEventListener("error", () => { if (active) setLoadFailed(true); });
      document.head.appendChild(script);
    }
    return () => {
      active = false;
      // Keep Google's script cached across sign-in/re-render.
      existing?.removeEventListener("load", draw);
    };
  }, [onCredential]);

  if (!CLIENT_ID || Capacitor.isNativePlatform()) return null;
  return (
    <div aria-label="Google sign-in" className={disabled ? "pointer-events-none opacity-50" : ""}>
      <div className="flex min-h-11 items-center justify-center" ref={element} />
      {loadFailed && (
        <p className="mt-2 text-center text-xs text-amber-100/85">
          Google sign-in is unavailable. You can still use email and password.
        </p>
      )}
    </div>
  );
}
