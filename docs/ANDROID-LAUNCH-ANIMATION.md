# Android cold-start animation

The five-second sequence opens on a pale lavender gradient with a soft violet glow. The dark palette uses plum and violet. The tile uses the original Lume violet, pink and gold stops. The empty rounded tile rolls clockwise from beyond the left edge while making progressively smaller hops. It settles at 2.05 seconds. A white four-point star flies in from the upper right with a fading trail and lands at 2.55 seconds. The tile briefly compresses on impact. The white star expands to cover the screen before the overlay fades into the existing WebView. The Android starting window uses the matching violet tint and a blank icon so the assembled mark appears after the star lands.

The launch view draws the stationary gradient and glow into a small texture at layout time, reuses the comet path, and uses the display-synchronized Android animator. The mounted WebView continues loading, with its layer hidden behind the opaque launch sequence until the white frame. After that frame the overlay's opacity changes without replaying the vector drawing. Dismissing the sequence early also restores the WebView's original opacity.

The animation plays on the first MainActivity creation of a new process. The overlay is removed if Lume enters the background, and does not restart when the same process resumes. The application skips the sequence when Android animators are disabled.

Android users can switch the animation off under Settings > Appearance > Launch animation. The switch defaults to on. The preference is device-local and is available before the WebView starts. The native overlay uses the appearance mode last set in Lume, with the current Android night mode used for the System option. The background behind the system bars follows the sequence and returns to the regular canvas after dismissal. The brief window drawn by Android before the app starts uses the Android theme.

## Local verification

1. On the dedicated Android emulator, install the new Debug APK in place and force-stop Lume. Launch it with system animations enabled. Check the lavender opening and tile contrast, the simultaneous roll and hops, the landing order and the fade into the main screen.
2. Return from Home in the same app process. The custom animation should be absent.
3. Open Settings > Appearance, switch off the launch animation and force-stop Lume. Launch again and check that the setting persists and the animation is absent. Switch it on again.
4. Temporarily disable Android animators and repeat the cold start. The five-second sequence should be absent. Restore the previous setting afterward.
5. Select the dark theme and repeat the cold start to check the matching canvas. Switch back to the original theme after the test.

## Release validation

The final animation is retained in v1.2.0. The Stage9 Debug build verified the light and dark cold starts, same-process resume, the enabled preference after process death, and the system animation setting. The formal build was then tested with a signed upgrade from v1.1.1.

A 60 Hz Android emulator measured 58.7 to 59.6 effective frames per second over three cold launches of the final animation. The same compositor measurement window yielded 54.4 to 56.0 frames per second before caching the backdrop and avoiding covered WebView drawing. A physical-device frame rate is not established.

See [Stage9 verification](REGRESSION-v1.2.0-Stage9.md) and [formal release verification](REGRESSION-v1.2.0.md).
