# Edcruiter on Google Play (Trusted Web Activity)

Status: groundwork only. Nothing has been built, signed or submitted. The Android app is a thin wrapper (TWA) that opens https://edcruiter.com full screen. A fully native app is a separate, much larger project (see the end).

What is already in the repo:
- `src/app/manifest.ts` (web app manifest, theme `#4f46e5`), `public/sw.js`, `public/offline.html`, `src/components/shared/PwaRegister.tsx` (mounted in layout).
- Icons in `public/icons/` (regenerate with `node scripts/make-pwa-icons.mjs`; replace with final brand art when ready).
- `public/.well-known/assetlinks.json` (placeholder fingerprint) and `android/twa-manifest.json` (bubblewrap config, package `com.edcruiter.app`, notifications enabled).
- Push groundwork: `src/lib/webPush.ts` (plan only; sending needs the `web-push` package and VAPID keys).

## Steps for the owner
1. Deploy this code so `https://edcruiter.com/manifest.webmanifest` and `/sw.js` load. Check with Chrome DevTools > Application > Manifest (installable, no errors).
2. Create a Google Play Console developer account (one-time US$25). You do this yourself; identity verification can take days. Organisation accounts need a D-U-N-S number.
3. Install tools: JDK 17, Node, then `npm i -g @bubblewrap/cli`. Bubblewrap downloads the Android SDK on first run.
4. From the `android/` folder run `bubblewrap init --manifest=https://edcruiter.com/manifest.webmanifest` (or reuse `twa-manifest.json`, then `bubblewrap update`). When asked, create a signing key (`edcruiter-release.keystore`, alias `edcruiter`). Back up the keystore and passwords somewhere safe; never commit them (`android/.gitignore` already excludes them).
5. `bubblewrap build` produces `app-release-bundle.aab` (upload this) and an APK for testing.
6. In Play Console create the app, enable Play App Signing, and upload the AAB to an Internal testing track first.
7. Get the SHA-256: Play Console > Setup > App signing > "App signing key certificate" SHA-256 (also add the upload key's if you test sideloaded builds: `bubblewrap fingerprint` / `keytool -list -v -keystore edcruiter-release.keystore`).
8. Paste it into `public/.well-known/assetlinks.json` (replace the TODO), deploy, and confirm `https://edcruiter.com/.well-known/assetlinks.json` returns JSON with content-type application/json. Without this the app shows a browser address bar instead of full screen.
9. Fill the store listing, content rating, data safety, target audience, then promote to Production.

## Store listing text
- App name: Edcruiter - Teacher Hiring
- Short description (80 chars): Apply to school teaching jobs and take AI-assisted assessments on your phone.
- Full description: Edcruiter helps teachers find jobs at schools across India and helps schools hire better. Teachers build a profile, apply to vacancies, complete short structured assessments (subject test, lesson plan, video or AI interview) and track every stage of their application in one place. Schools post vacancies, review scored results side by side and make offers, with clear audit trails. Get notified when a school moves your application forward.
- Category: Business (alternative: Education). Tags: jobs, recruitment, education.
- Contact: support email from the website, privacy policy URL `https://edcruiter.com/privacy`, account deletion URL `https://edcruiter.com/data-deletion` (Play requires this for apps with accounts).

## Content rating and audience
Questionnaire answers: no violence, no gambling, no user-to-user public content unless the messaging feature is enabled (answer honestly: users can message each other). Expect rating roughly "Everyone / 3+" to "Teen". Target audience: 18+ (job seekers and school staff). Not designed for children.

## Data safety (verify against `/privacy` before submitting)
- Collected: name, email, phone number, user ID (Google sign-in ID), professional info (qualifications, experience, salary band, location), resume files, photos/video/audio recorded in interviews, app activity (test scores, integrity warnings).
- Camera and microphone: used during assessments; camera frames for integrity checks are processed in the browser per the privacy page.
- Shared with service providers (hosting, email delivery, error monitoring) under contract; not sold.
- Encrypted in transit: yes. Data deletion: yes, request via `/data-deletion`.
- Declare permissions honestly: camera, microphone, notifications (a TWA inherits browser permission prompts).

## Screenshots and graphics
Phone screenshots (min 2, ideally 6-8, 1080x1920 or similar): landing/home, jobs list, job detail, candidate dashboard with stages, assessment screen, interview screen, notifications, school dashboard (optional). Plus: 512x512 icon, 1024x500 feature graphic. 7" and 10" tablet screenshots are optional.

## Review timeline
New personal developer accounts must run a closed test (currently 12+ testers for 14 days) before production access; organisation accounts are exempt. First review typically takes a few days up to a week or more. Check Google's current policy when you start.

## Notifications
`enableNotifications` delegates notifications to Chrome. Real push needs `web-push`, VAPID keys and a subscription table (plan in `src/lib/webPush.ts`).

## Honest limits
This is a website in a wrapper: it needs internet, uses the browser's camera/mic prompts, and updates whenever the site deploys. Google may reject thin wrappers that offer no more than the site, so keep install, push and offline page working. A native app (React Native/Kotlin: offline mode, background push, deeper device integration, separate release pipeline, iOS version) is a separate project of weeks, not days.
