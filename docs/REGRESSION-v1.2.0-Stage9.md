# Lume v1.2.0 Stage9 regression report

## Delivery

- APK: Lume-v1.2.0-Stage9-debug.apk (8,490,567 bytes).
- Application label: Lume. Application ID: com.lume.chat. Version: 1.2.0. Version code: 22.
- The Debug certificate matches Lume-v1.1.1-D3-debug.apk. Certificate SHA-256: 98f26b99d5e1e33a0093813a151cc3b393ffbabc62f8b0a50cb32ca8e26ab9bc.
- APK SHA-256: E2B400297216C9B1CD062A97830FFBBDEDCB6F01D6BD8C77291EEBBD01C5CADF.
- Built locally on main at b9857850551328d6764e06781ac65ae0ed98dbf6 (Release v1.1.1). This report covers the local acceptance APK. See [v1.2.0 release verification](REGRESSION-v1.2.0.md) for the separately signed release.

## Changes

The repository changelog and first-open update dialog now summarize v1.1.1 through v1.2.0 in one entry. The public download links still point to the published v1.1.1 APK. The README and usage guide describe the current model management, reasoning controls, media setup, one-task plans and optional cold-start animation.

The beginner guide retains the legacy seen marker and can be skipped. The guide covers plan review, official video presets, image roles and the reminders moved out of the composer. Ordinary retry and continuation controls are unavailable for confirmed plan outputs. The previously accepted launch animation remains in this build.

## Verification

| Area | Result |
| --- | --- |
| Source and build | Strict TypeScript and unused declaration checks passed. All 257 Vitest tests in 30 files passed. Next.js static export, Capacitor sync and offline Gradle Debug build passed. |
| Conversation persistence and responsiveness | Chromium fixtures for 100, 500 and 1000 messages passed. Each streaming fixture observed 20 renders and zero file index rebuilds or storage writes while the generated text changed. The suite exercises legacy migration, transaction rollback and recovery separately. |
| Preview upgrade | Android accepted the version code 21 to 22 upgrade and preserved the install timestamp and seeded Keystore credential. |
| Direct D3 upgrade | A fresh isolated Android 16 emulator installed D3 and generated a conversation through a local synthetic model. Upgrading directly to Stage9 preserved the install timestamp, chat and reply, encrypted fixture credential and guide marker. The combined notes appeared on first launch. |
| Update notes and onboarding | A prior guide marker prevented a repeat. An existing install with that marker absent showed the guide once. Skip saved the marker across reload, and the update dialog did not repeat after dismissal. |
| Plan execution | Checked review without tool execution, review cancellation with draft retention, rejection of invalid plans, pause and resume between requests, permission denial, scope rejection before tool dispatch, successful local document generation, restoration of ordinary chat and hidden ordinary retry controls on plan replies. |
| Media | The unconfigured Video view showed all six presets and the setup entry. A loopback OpenAI-compatible fixture generated a synthetic PNG and a playable MP4. The test sent a local PNG as the multipart first-frame attachment, queried the task, fetched the result and saved both media files to Android Downloads. Provider-specific request shapes, paired frames, reference limits, polling and provider errors were covered by mocked unit tests. |
| Attachments, export and plugins | A local text attachment reached the chat composer. A synthetic reply passed export preview and TXT save. Native plugin inventory, storage and architecture calls responded. No fresh install of the LibreOffice or runtime binaries was done in this pass. |
| Startup animation | Screen recordings passed for light and dark cold starts, same-process resume, a saved in-app opt-out after process death and Android animators disabled. The animation implementation is identical to the previous preview. Frame pacing was measured in that preview and remains subject to physical device performance. |

The checks used Android emulators and local synthetic data. No real API keys, private media, paid generation or physical devices were used. Live provider entitlements, account-specific endpoint behavior, installed Office binary compatibility and device frame pacing remain outside automated coverage. The Debug APK upgrades a D3-signed test package. A public release-signed installation requires the matching release-signed artifact.

## Device acceptance checklist

1. Upgrade a D3-signed test build. Verify existing conversations, provider settings and guide state.
2. Check the combined update notes and find the new features in the usage guide. Open Appearance to test the launch animation switch.
3. In Chat, confirm a harmless plan that produces a short local file. Exercise pause, resume and cancellation.
4. In Video, select a configured model with your intended input mode. Verify attachment count, generated playback and saving. Prefer short samples on paid services.
5. Verify a document export and an existing plugin on the device, if one is installed.

## Re-run local checks

From the workspace root, run the source suite.

    Set-Location lume-chat; node node_modules/typescript/bin/tsc --noEmit --incremental false --noUnusedLocals --noUnusedParameters && npm.cmd test && node scripts/check-browser.mjs

From the workspace root, run the launch recordings on the dedicated test emulator.

    python .tools/launch-preview2/check.py --output-dir .tools/stage9-verify

The Android plan fixture is scripts/check-task-plan-android.mjs. The supplemental media, direct D3 upgrade and attachment checks are in .tools/stage9-verify/check-android.mjs at the workspace root. Run only on isolated test profiles. See the script modes for the loopback fixture and WebView port requirements.

## Change inventory for Stage9 closeout

| Modified file | Change |
| --- | --- |
| E:/DSH的Lume工作区/lume-chat/CHANGELOG.md | Consolidates v1.2.0 user changes against v1.1.1. |
| E:/DSH的Lume工作区/lume-chat/README.md | Updates public-facing feature descriptions while keeping published download links. |
| E:/DSH的Lume工作区/lume-chat/USAGE.md | Places plan mode in Chat and documents the animation toggle. |
| E:/DSH的Lume工作区/lume-chat/lib/client/whats-new.ts | Shows the consolidated v1.2.0 update summary. |
| E:/DSH的Lume工作区/lume-chat/tests/whats-new.test.ts | Asserts one combined entry and the existing once-per-version behavior. |
| E:/DSH的Lume工作区/lume-chat/scripts/check-task-plan-android.mjs | Adds Stage9 upgrade notes, legacy guide marker and plan control assertions. |
| E:/DSH的Lume工作区/lume-chat/android/app/build.gradle | Advances the Debug delivery to version code 22. |
| E:/DSH的Lume工作区/lume-chat/docs/REGRESSION-v1.2.0-Stage9.md | Records verification, limitations and local delivery details. |

New local verification script: E:/DSH的Lume工作区/.tools/stage9-verify/check-android.mjs. It uses synthetic fixtures to exercise the Android WebView, upgrades, media, attachments and exports. The local reports, synthetic media, logs and status inventory remain under .tools/stage9-verify. No obsolete source files needed removal during this closeout. The complete uncommitted state is in E:/DSH的Lume工作区/.tools/stage9-verify/git-status.txt.
