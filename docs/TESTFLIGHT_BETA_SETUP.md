# Pulse iPhone beta: TestFlight setup

This is the **existing React + TypeScript + Capacitor** application. Do **not** rewrite Pulse in Flutter. The Android APK and existing Android workflows are unaffected.

## What already works

- The `ios/` Capacitor Xcode project exists.
- `.github/workflows/verify-ios.yml` has produced an unsigned **iOS simulator** build.
- An iOS simulator artifact is **not** an installable iPhone app.

## Before the first physical-iPhone beta

1. Enrol in the **Apple Developer Program** and access [App Store Connect](https://appstoreconnect.apple.com/). Distribution through TestFlight requires Apple Developer Program access and appropriate roles.
2. In Apple Developer, register an iOS App ID with the **bundle ID `com.pulse.transit`**. Confirm that this identifier belongs to your Apple team. If it is unavailable or already used for a different app, coordinate changing **both** `capacitor.config.ts` and `ios/App/App.xcodeproj/project.pbxproj` before proceeding.
3. Create an iOS app record in App Store Connect with that same bundle ID. A build cannot be uploaded without an app record.
4. In App Store Connect, create a **team App Store Connect API key** with the minimum permissions your team needs to manage signing and upload builds. Check that the key's role/permissions allow access to cloud-managed certificates; the account holder may need to enable API access or cloud signing.
5. In the GitHub repository, go to **Settings → Secrets and variables → Actions → New repository secret** and add:

   | Secret | What it contains |
   | --- | --- |
   | `APPLE_TEAM_ID` | 10-character Apple Developer Team ID |
   | `ASC_KEY_ID` | App Store Connect API key's Key ID |
   | `ASC_ISSUER_ID` | App Store Connect API Issuer ID |
   | `ASC_PRIVATE_KEY` | Full contents of the downloaded `.p8` private-key file, including BEGIN/END PRIVATE KEY lines |
   | `VITE_MAPBOX_TOKEN` | Existing Mapbox **public** token, usually already configured for simulator builds |

**Security:** Never commit the `.p8` file, send it over WhatsApp, or paste credentials into a ChatGPT message or pull-request comments. Configure GitHub Actions secrets directly in GitHub. Apple allows the API key private key to be downloaded only once.

## Uploading Pulse to TestFlight

**Only after reviewing and merging the TestFlight workflow PR into `pulse-mvp-integration`:**

1. Go to **GitHub → Actions → Upload Pulse iOS to TestFlight**.
2. Select **Run workflow** and choose `pulse-mvp-integration`.
3. Enter exactly `UPLOAD` in the confirmation field.
4. The workflow checks the secrets, selects Xcode 26, builds and syncs the existing web code, archives a signed physical-iPhone app, then attempts to upload it to App Store Connect using Apple's API key.
5. Check the run's logs. A simulator build passing **does not guarantee** automatic signing/upload will pass; investigate any Apple Team, App ID, signing, entitlement, API-key or distribution errors rather than bypassing them.
6. After successful upload and processing, open **App Store Connect → Apps → Pulse Transit → TestFlight**.

The workflow only runs when manually started with the `UPLOAD` confirmation. It does **not** submit an App Store release, invite testers or modify Android.

## Inviting an iPhone friend

Your friend is an **external tester** unless they are a permitted internal App Store Connect team member.

- Create an external-testing group in TestFlight.
- Provide the necessary beta app-review information, including how to sign in/test.
- Submit the first eligible build for TestFlight beta review if Apple requires it. Once approved, invite the tester by email or a private invitation link.
- The tester installs the **TestFlight** app on their iPhone and accepts the invitation. The APK sent previously cannot be installed on iOS.

## First iPhone acceptance checks

Test on the actual iPhone, not only in a simulator:

- Install, launch, onboarding, log in with the chosen account provider, log out and reopen.
- Start-point search in township areas and GPS permission prompts.
- Routes, boarding and transfers, estimated fares and verified-versus-estimated labels.
- Start a trip, lock the screen, continue for a period, resume and end; confirm distance and trip-cost totals. iOS background location is configured in `Info.plist` but **not yet field-verified**.
- Recover after weak/mobile data interruptions, and verify the same account resumes the correct trip.
- Check privacy and data-retention notices before inviting a broader pilot.

Keep beta distribution restricted while route accuracy, authentication and location privacy are still being tested.

## Official Apple references

- [Prepare an app for distribution](https://developer.apple.com/documentation/xcode/preparing-your-app-for-distribution)
- [Create an App Store provisioning profile](https://developer.apple.com/help/account/provisioning-profiles/create-an-app-store-provisioning-profile)
- [Upload builds to App Store Connect](https://developer.apple.com/help/app-store-connect/manage-builds/upload-builds/)
- [Invite external TestFlight testers](https://developer.apple.com/help/app-store-connect/test-a-beta-version/invite-external-testers)
