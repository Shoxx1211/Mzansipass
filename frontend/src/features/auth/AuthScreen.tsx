import React, { useCallback, useEffect, useState } from "react";
import { GoogleSignInButton } from "./GoogleSignInButton";
import { useGoogleClientId } from "../../hooks/useGoogleClientId";
import { AuthApi, type PassengerAccount } from "../../services/authApi";

interface AuthScreenProps {
  onLogin: (user: PassengerAccount) => void;
  onContinueAsGuest: () => void;
  restoreDelayed?: boolean;
}

const AuthScreen: React.FC<AuthScreenProps> = ({ onLogin, onContinueAsGuest, restoreDelayed = false }) => {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const { clientId: googleClientId, checking: checkingGoogle } = useGoogleClientId();
  const hasGoogleOption = Boolean(googleClientId);
  const [isLoading, setIsLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [slowRequest, setSlowRequest] = useState(false);

  useEffect(() => {
    if (!isLoading) {
      setSlowRequest(false);
      return;
    }
    const id = window.setTimeout(() => setSlowRequest(true), 6000);
    return () => window.clearTimeout(id);
  }, [isLoading]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isLoading) return;
    setIsLoading(true);
    setMessage(null);

    try {
      const account =
        mode === "register"
          ? await AuthApi.signUp(email.trim().toLowerCase(), password)
          : await AuthApi.signIn(email.trim().toLowerCase(), password);
      setPassword("");
      onLogin(account);
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "Could not contact the account server. Check your connection.",
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleCredential = useCallback(async (credential: string) => {
    if (isLoading) return;
    setIsLoading(true);
    setMessage(null);
    try {
      const account = await AuthApi.signInWithGoogle(credential);
      setPassword("");
      onLogin(account);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Google sign-in is unavailable. Use email and password.");
    } finally {
      setIsLoading(false);
    }
  }, [isLoading, onLogin]);

  return (
    <main className="flex min-h-[100dvh] items-center justify-center bg-[#040917] px-4 py-10 text-white">
      <div className="w-full max-w-[430px]">
        <div className="mb-7 text-center">
          <span className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-cyan-300 to-emerald-300 text-lg font-black text-[#07101d]">P</span>
          <h1 className="mt-4 text-3xl font-black tracking-tight">Pulse</h1>
          <p className="mt-2 text-sm text-white/45">The rhythm of movement.</p>
        </div>

        <div className="premium-glass compact-card p-6 sm:p-7">
          <h2 className="text-xl font-black">
            {mode === "register" ? "Create your account" : "Welcome back"}
          </h2>
          <p className="mt-1 text-xs leading-5 text-white/45">
            Explore transport as a guest, or sign in securely to your Pulse account.
          </p>

          <button
            type="button"
            onClick={onContinueAsGuest}
            className="mt-6 min-h-12 w-full rounded-xl bg-gradient-to-r from-cyan-300 to-emerald-300 px-4 text-sm font-black text-slate-950"
          >
            Continue as guest
          </button>
          <p className="mt-2 text-center text-xs leading-5 text-white/50">
            Plan and track journeys without an account. Guest trip history stays on this device, not in the cloud.
          </p>
          <div className="my-5 flex items-center gap-3 text-xs text-white/40">
            <span className="h-px flex-1 bg-white/10" />
            <span>Or use your Pulse account</span>
            <span className="h-px flex-1 bg-white/10" />
          </div>

          {restoreDelayed && (
            <p role="status" className="mt-4 rounded-xl border border-cyan-300/20 bg-cyan-300/10 px-3 py-3 text-xs leading-5 text-cyan-100">
              The account server is taking longer than expected. You can sign in here instead; the free hosting service may still be waking up.
            </p>
          )}

          {checkingGoogle && !hasGoogleOption && (
            <p role="status" className="mt-4 text-center text-xs text-cyan-200/75">Checking Google sign-in…</p>
          )}
          {hasGoogleOption && (
            <>
              <div className="mt-6">
                <GoogleSignInButton clientId={googleClientId} onCredential={(token) => void handleGoogleCredential(token)} disabled={isLoading}/>
              </div>
              <div className="my-4 flex items-center gap-3 text-xs text-white/40">
                <span className="h-px flex-1 bg-white/10"/>
                <span>Or sign in with email</span>
                <span className="h-px flex-1 bg-white/10"/>
              </div>
            </>
          )}
          <form onSubmit={(event) => void handleSubmit(event)} className="mt-4 space-y-4">
            <label className="block text-xs font-semibold text-white/65">
              Email
              <input
                type="email"
                autoComplete="email"
                required
                maxLength={180}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="mt-2 h-12 w-full rounded-xl border border-white/10 bg-black/25 px-4 text-sm text-white outline-none focus:border-cyan-300/40"
                placeholder="you@example.com"
              />
            </label>
            <label className="block text-xs font-semibold text-white/65">
              Password
              <input
                type={showPassword ? "text" : "password"}
                autoComplete={mode === "register" ? "new-password" : "current-password"}
                required
                minLength={mode === "register" ? 12 : undefined}
                maxLength={128}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="mt-2 h-12 w-full rounded-xl border border-white/10 bg-black/25 px-4 text-sm text-white outline-none focus:border-cyan-300/40"
                placeholder={mode === "register" ? "A memorable passphrase (12+ characters)" : "Your password"}
              />
              <button type="button" onClick={() => setShowPassword(v => !v)}
                className="mt-2 text-xs font-semibold text-cyan-200/85">
                {showPassword ? "Hide password" : "Show password"}
              </button>
            </label>

            {slowRequest && (
              <p role="status" className="rounded-xl bg-cyan-400/10 px-3 py-2 text-xs leading-5 text-cyan-100">
                Pulse's free test server may be starting after inactivity. Your request is still being checked; there's no need to submit it twice.
              </p>
            )}
            {message && (
              <p role="alert" className="rounded-xl bg-red-400/10 px-3 py-2 text-xs leading-5 text-red-200">
                {message}
              </p>
            )}

            <button
              disabled={isLoading}
              type="submit"
              className="min-h-12 w-full rounded-xl bg-gradient-to-r from-cyan-300 to-emerald-300 text-sm font-black text-slate-950 disabled:opacity-50"
            >
              {isLoading ? (slowRequest ? "Checking with the server…" : "Connecting securely…") :
                mode === "register" ? "Create account" : "Sign in"}
            </button>
          </form>

          <button
            type="button"
            className="mt-5 w-full text-center text-xs font-bold text-cyan-200/80 hover:text-cyan-100"
            onClick={() => {
              setMode((current) => current === "login" ? "register" : "login");
              setPassword("");
              setMessage(null);
            }}
          >
            {mode === "login" ? "New to Pulse? Create an account" : "Already registered? Sign in"}
          </button>
        </div>
        <p className="mt-4 text-center text-[11px] leading-5 text-white/35">
          Location is requested only when you use journey planning or tracking.
        </p>
      </div>
    </main>
  );
};

export default AuthScreen;
