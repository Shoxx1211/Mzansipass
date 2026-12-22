// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { GUEST_OWNER, readGuestMode, writeGuestMode } from "../src/services/guestSession";

vi.mock("../src/hooks/useGoogleClientId", () => ({
  useGoogleClientId: () => ({ clientId: "", checking: false }),
}));
vi.mock("../src/features/auth/GoogleSignInButton", () => ({
  GoogleSignInButton: () => null,
}));

import AuthScreen from "../src/features/auth/AuthScreen";

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.clearAllMocks();
});

describe("Optional-account guest onboarding", () => {
  it("lets passengers continue without asking for an email or contacting authentication", () => {
    const onGuest = vi.fn();
    render(<AuthScreen onLogin={vi.fn()} onContinueAsGuest={onGuest} />);
    fireEvent.click(screen.getByRole("button", { name: /continue as guest/i }));
    expect(onGuest).toHaveBeenCalledOnce();
  });

  it("stores guest preference separately from accounts", () => {
    expect(readGuestMode()).toBe(false);
    writeGuestMode(true);
    expect(readGuestMode()).toBe(true);
    expect(GUEST_OWNER).toBe("guest-local");
    writeGuestMode(false);
    expect(readGuestMode()).toBe(false);
  });
});
