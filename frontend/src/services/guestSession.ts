// Guest access is a local-only choice, never a synthetic authenticated account.
// This storage owner must remain separate from every server account ID.
export const GUEST_OWNER = "guest-local";
const GUEST_MODE_KEY = "pulse_guest_mode_v1";

export const readGuestMode = (): boolean => {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(GUEST_MODE_KEY) === "1";
  } catch {
    return false;
  }
};

export const writeGuestMode = (enabled: boolean): void => {
  if (typeof window === "undefined") return;
  try {
    if (enabled) {
      window.localStorage.setItem(GUEST_MODE_KEY, "1");
    } else {
      window.localStorage.removeItem(GUEST_MODE_KEY);
    }
  } catch {
    // Browsing still works if private-mode storage is unavailable.
  }
};
