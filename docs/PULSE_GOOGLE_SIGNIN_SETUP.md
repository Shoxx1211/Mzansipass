# Pulse Google sign-in — web/PWA pilot, NOT live yet

## Why

A commuter should not need to type a new password when they can securely
identify themselves through Google. Keep ordinary email/password login as an
alternative, but show Google's official button first when configured.

## Google Cloud setup (owner action required)

1. Open https://console.cloud.google.com/apis/credentials and create/select a
   dedicated `Pulse` project.
2. Configure **Google Auth Platform → Branding / Audience** for the pilot
   (app name, support email, required privacy information, external testing
   accounts where appropriate). Only request basic OpenID profile/email.
3. Create an **OAuth 2.0 Client ID**, application type **Web application**,
   name `Pulse Beta Web`.
4. Add **Authorized JavaScript origins**:
   `https://pulse-commuter-beta.onrender.com`
   and the appropriate localhost development origin (only if needed).
   No redirect endpoint is needed for the popup credential callback used here.
5. Copy the **client ID** (ending `.apps.googleusercontent.com`), NOT the
   OAuth client secret.
6. In Render's `pulse-commuter-beta` environment set:
   - `GOOGLE_CLIENT_ID` — used for backend audience verification.
   - `VITE_GOOGLE_CLIENT_ID` — same PUBLIC web client ID compiled into the UI.
   Both must exactly match. Google OAuth client IDs are public, not passwords.
   **Never add an OAuth client secret, service-account JSON or refresh tokens
   to GitHub, chat or VITE_ variables.**
7. Confirm Google has authorized the live HTTPS origin before testing the
   callback. Review billing/privacy controls and the Google branding policy.
8. Do not merge this draft until real browser sign-in, linking and deletion
   are tested against a disposable test account on Render.

## Implemented in this feature branch

- Official Google Identity Services web button; missing client ID keeps it
  hidden so existing email/password login still works.
- Pulse Flask backend verifies the ID token **signature, expiry, audience,
  issuer, email_verified and stable Google subject** using google-auth.
  The frontend never authenticates itself based on decoded email claims.
- Separate `google_identities` table with subject + user ID, and a reviewed
  additive migration for this table only.
- Password accounts with matching email are NEVER silently taken over.
  Existing account users sign in normally then explicitly link Google in
  the Travel Stats account settings using a new verified Google credential.
- Google-only accounts have an inaccessible random password hash to satisfy
  the existing non-null schema. Deletion can be confirmed through a fresh
  Google credential in account settings.
- Existing password sign-in remains available. A show/hide toggle helps
  users entering long passwords. We do NOT shorten the 12-character
  password-only requirement just to mask a cumbersome sign-in experience.
- Browser/PWA only; **native Android requires a separate Credential Manager
  implementation**, Android OAuth client and SHA certificate registration.
  Do not claim this web button works in installed APKs.

## Tests and release gates

Automated: Google ID token verification, invalid email claims/issuer,
new account creation, subject reuse, password-account email collision,
explicit link, wrong account deletion and frontend build. All test tokens
are fake; they do NOT verify real Google Cloud setup.

Human tests before release:
- Verify a fresh Gmail account through the official Google button.
- Verify an existing email/password account can link Google and then log in
  without entering its password.
- Wrong Google account must NOT link or delete data.
- Verify session persistence, sign-out, account deletion and local trip-data
  cleanup.
- Check Render free-instance cold start and mobile-browser UI.
- Confirm POPIA-facing notices, Google identity data minimization and the
  published privacy policy.
- Keep this unreleased until Google client configuration is verified.
  **No live deployment by merging this PR automatically**; Render is currently
  configured for manual deploys.
