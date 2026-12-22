# Lume v1.2.0 release verification

## Artifact

| Field | Value |
| --- | --- |
| APK | Lume-Chat-v1.2.0.apk |
| Application ID | `com.lume.chat` |
| Android | 8.0 and later, minSdk 26 |
| Version | 1.2.0, versionCode 23 |
| Size | 6,844,885 bytes |
| APK SHA-256 | `1C319DDBA594E62FDF3F69FC9D877E6AC615F71F907B2BFB837D464A09BBC197` |
| Release certificate SHA-256 | `39203f326df422c1a486ae96398b80fd5920752e327393423aae62c08e8563a1` |

The installed v1.1.1 baseline APK matched the digest of the GitHub release asset. The v1.2.0 APK passed Android signature verification and has the same application ID and signing certificate as v1.1.1. The release build is not debuggable.

## In-place upgrade

A fresh isolated Android 16 emulator installed official v1.1.1 (versionCode 6), completed onboarding and saved a synthetic provider credential and conversation. `adb install -r` upgraded it to the signed v1.2.0 APK without clearing data. The install timestamp and chat history were preserved. An authenticated request after upgrading proved that the provider configuration and encrypted credential remained usable. The combined update notes appeared once. The onboarding and guide state were retained across the upgrade and subsequent cold start.

## Regression

- Strict TypeScript and unused declaration checks passed. All 258 tests in 30 files passed. Real IndexedDB checks with 100, 500 and 1000 messages passed.
- Next.js static export, Capacitor sync and Gradle `assembleRelease` passed.
- The stable build uses the stable seen-version storage key for update notes. Debug stage notices can use a separate key by setting `NEXT_PUBLIC_LUME_DEBUG_STAGE` during the web build.
- [Stage9 regression](REGRESSION-v1.2.0-Stage9.md) covers plan execution, attachment handling, media generation with synthetic responses, export and the launch animation. Physical devices and live paid provider calls are outside the verified scope.

## Re-run

From the source folder on Windows, run:

    node node_modules/typescript/bin/tsc --noEmit --incremental false --noUnusedLocals --noUnusedParameters && npm.cmd test && node scripts/check-browser.mjs && npm.cmd run build && npx.cmd cap sync android

See the README for release signing and build instructions.
