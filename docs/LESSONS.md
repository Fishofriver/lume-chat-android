# Maintenance lessons

- Verify the package ID, signing certificate and version code independently. A new APK filename does not imply a new application ID. Preserve the installed package and launcher label for upgrades. Use a separate application ID only when the user explicitly requests side-by-side installation. Test the signed APK over the previous build with sample data.
- Scope automated cleanups to the specific declaration and call site. Review the diff, run strict TypeScript checks and exercise both image and video requests before packaging.
- Test storage changes with an interrupted transaction and a stale fallback. Keep the source snapshot until migration has been verified.
- Measure stream updates separately from end-to-end device performance. Always record the fixture, number of commits and benchmark limitations.
- Test provider declarations separately from the resolved model use. A generic endpoint alone is not proof of the output type. Check each channel variant independently, including Flash limits.
- Resolve supported reasoning levels with the actual outgoing model and protocol. A general reasoning capability does not establish a particular wire value. Repeat the check after a fallback. Keep opaque tool continuation data scoped to the active turn and its protocol.
- Measure bottom composer changes on the same viewport before and after packaging. Keep the system inset intact and exercise Android Back with overlapping image previews and confirmation dialogs.
- Verify the relay's model-specific request examples even when it advertises a standard endpoint. Keep authenticated result downloads on the configured origin and test credential removal when redirected to a separate media origin.
## Video input roles and limits

- Distinguish provider channel fields from the original model's capabilities. Intersect remote declarations with supported request fields so a reference-only channel remains usable.
- Test the exact reference-image limit and the first rejected count. Verify that permitted images arrive in order and that paired frames remain separately labeled.

## Third-party uploads and onboarding

- Test policy acceptance, per-operation consent and expiry independently. Use a local calendar date for a same-day preference and omit credentials and file metadata from third-party uploads.
- Verify that a cancelled or failed transfer never triggers generation. Use synthetic attachments and mock external responses during automated checks.
- Use the legacy shown marker when expanding onboarding to existing installs. Keep release notes, policy acceptance and guide state separate.
- Distinguish an upload preflight from acceptance of the actual request. Keep sanitized HTTP status codes visible during third-party integration and avoid retrying a potentially accepted upload automatically.
- Compare upload encodings with synthetic bytes across available HTTP clients. Confirm the expiration and anonymous delivery URL in a real success response, then delete the synthetic fixture.


## Official video integrations

- Confirm exact model capabilities against each submission endpoint. A provider may use a separate API for keyframes, reference inputs or newer models.
- Preserve documented int64 asset and task IDs across the JavaScript bridge. Test with IDs above the safe integer range.
- Cover request cancellation before a pre-uploaded asset becomes part of a billable generation task. Keep result downloads unauthenticated for CDN URLs.

## Confirmed task plans

- Keep drafting and execution separate. Validate a concrete plan before review and enforce the confirmed tool set where the executor is called.
- Suspend at boundaries between model or tool operations. Make cancellation release waiting checkpoints and clear temporary grants.
- Keep review state in memory. Persist only the confirmed plan and concrete results. Use synthetic requests to exercise the timing between review, approval and execution.

## Android launch animation

- Use the native process as the cold-start boundary. A WebView render or Activity resume does not establish a cold start.
- Test the running app with a force-stop launch, a same-process resume, and system animators disabled. Restore the emulator's original system setting after testing.
- Check the actual split and assembled states in captured frames. A visible mark alone cannot distinguish the custom motion from the Android starting window. Render with host graphics where available and use a physical device to evaluate frame pacing.
- Compare the packaged certificate to the accepted Debug APK before installing. Changing Android's user home can select a different debug keystore.
- Separate the static WebView loading mark from the animated overlay when evaluating recorded frames. Check a cold restart after changing the in-app preference, since a warm resume cannot demonstrate persistence.
- On Windows, give Gradle a writable temporary directory through its JVM property if compressing changed web assets fails under the default temporary directory.
- Benchmark the app surface using compositor presentation timestamps with screen recording disabled. A 60 fps video export or a 60 Hz display setting does not establish the frame rate of the animation. When testing startup rendering, keep the same launch fixture and sampling window across builds.

## Production upgrades

- Verify the published baseline APK digest, package ID and signing certificate before testing an in-place upgrade. Make a request using a synthetic credential after the upgrade to prove both metadata and secure storage survived.
- Use isolated device fixtures for signing checks. Keep release assets in draft until the uploaded digest matches the verified APK.
