# Local P2P Call

*Written for: the AstroKarma reviewers and engineers setting up this project.*

Android video calls between two phones on the same Wi-Fi. No cloud, no accounts, no internet connection. One phone hosts, the other joins, and they talk over WebRTC.

- **Discovery:** Android NSD (mDNS). The host shows up in the join list. Manual address entry is the fallback when a Wi-Fi network blocks discovery.
- **Signaling:** newline-delimited JSON over local TCP, implemented in Kotlin.
- **Media:** WebRTC two-way audio and video, with a fallback to audio only if the camera fails.
- **Stack:** React Native 0.81 on Expo SDK 54, TypeScript, expo-router, react-native-webrtc, and a local Kotlin Expo module.
- **Architecture:** Clean Architecture with a simple MVVM layer on top.

Documentation:

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): layers, MVVM mapping, and a worked example
- [docs/SIGNALING.md](docs/SIGNALING.md): discovery, handshake, hang-up and reconnect flows, state machine, message reference
- [docs/DESIGN_NOTES.md](docs/DESIGN_NOTES.md): connection handling, lifecycle, resources, known limitations

## Requirements

| Tool | Version |
| --- | --- |
| Node.js | 20 or newer (tested on 22) |
| JDK | 17 or newer (tested on 21) |
| Android SDK | Platform 36 or newer, build-tools 34 or newer, NDK 27.1 (React Native 0.81 default) |
| Android device | Android 7.0 (API 24) or newer, with a camera and microphone |
| Network | Both phones on the same Wi-Fi, with client isolation turned off |

Set `ANDROID_HOME` to your SDK location, or create `android/local.properties` with `sdk.dir=…` after prebuild.

## Setup

```bash
npm install
npx expo prebuild --platform android   # generates android/ from app.json and the local module
npx expo run:android                    # builds a debug build and installs it on a connected phone
```

Build the release APK for sharing and testing:

```bash
npm run apk
```

The APK is copied to `release/local-p2p-call-release.apk`. It is signed with the debug keystore, so it installs for testing but is not a Play Store build.

> **Path length:** if the project sits in a synced folder with a long path, such as OneDrive, Gradle can fail with "path too long" errors. Copy the project to a short path (for example `C:\p2p-call`) before building, then copy the APK back.

## Using the app (two phones)

1. Install the APK on both phones and grant camera and microphone access when asked.
2. **Phone A:** tap **Host a call**. Note the address shown on the screen, for example `192.168.1.20:53124`.
3. **Phone B:** tap **Join a call**.
   - If Phone A appears under *Nearby hosts*, tap it.
   - Otherwise, type the host address and port under *Enter an address*.
4. The call starts on both phones. Use the bottom bar for mic, camera, camera flip, speaker, and end call.
5. Hang up on either phone. The host stays on the hosting screen and can take another call.

Behaviour to try:

- **Background:** switch apps on one phone. Audio continues. The camera pauses and resumes when you return.
- **Network blip:** turn Wi-Fi off and on. The call shows "Reconnecting" and recovers if the link comes back within about 20 seconds.
- **Third device:** a second device joining a busy host is told the host is busy.

## Tests and checks

```bash
npm run typecheck    # tsc --noEmit, strict mode
npm test             # Jest: domain state machine, wire codec, ViewModels, mappers
```

## Project layout

```
app/                       routes (expo-router): thin wrappers around screens
src/core/                  shared primitives (errors, results, clock, logger, timing config)
src/domain/                entities, ports, the CallCoordinator state machine, use cases. No platform code
src/data/                  adapters: NSD, TCP signaling, WebRTC, permissions, network, audio, keep-awake
src/presentation/          ViewModels, mappers, screens, components, theme
src/di/container.ts        composition root: the only place adapters are created
modules/p2p-native/        local Kotlin Expo module: NSD, TCP server and client, heartbeat, network, audio, service
scripts/build-apk.js       release build helper (npm run apk)
docs/                      architecture, signaling, design notes
```

## Troubleshooting

| Symptom | Likely cause and fix |
| --- | --- |
| The host does not appear in the list | Discovery is blocked on this Wi-Fi (some routers filter multicast). Join by address instead. |
| "Could not reach that host" | Check that both phones are on the same network, the port is correct, and client isolation is off. Guest networks often isolate clients. |
| "Host is already in a call" | The host takes one caller at a time. Hang up on the other device first. |
| Camera is unavailable | Another app is using the camera. The call continues with audio only. |
| Build fails with a path error | Move the project to a short path. See Setup. |
| Native build fails with `undefined symbol: operator new` (or `__cxa_*`) | The NDK path contains a space, which is common when the Windows user name has one. CMake then cannot link the C++ runtime. Create a space-free junction and point Gradle at it: `mklink /J C:\ndk-p2p "%LOCALAPPDATA%\Android\Sdk\ndk\<version>"`, then set `ndk.dir=C\:\\ndk-p2p` in `android/local.properties`. |
| Gradle cannot find the SDK | Set `ANDROID_HOME`, or add `sdk.dir` to `android/local.properties`. |

## Known limitations

The full list, with reasons, is in [docs/DESIGN_NOTES.md](docs/DESIGN_NOTES.md#4-known-limitations). The main ones:

- Works only on one local network. There are no STUN or TURN servers, so calls cannot cross subnets, NAT, or mobile data.
- One caller per host. Group calls are out of scope.
- The signaling channel is not authenticated. Anyone on the same network who can reach the host port could take the single slot. A pairing code is the planned fix.
- The camera pauses while the app is in the background, which is an Android restriction.
- Android only.

## Deliverables checklist

- [x] React Native and Kotlin source (this repository)
- [x] README with setup instructions
- [x] Architecture and signaling diagrams ([docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/SIGNALING.md](docs/SIGNALING.md))
- [x] Documentation: connection handling, lifecycle management, known limitations ([docs/DESIGN_NOTES.md](docs/DESIGN_NOTES.md))
- [ ] Release APK: produced by `npm run apk`, attached separately (`release/` is not committed)
- [ ] Screen recording of a successful two-device video call. Link: _to be added_
