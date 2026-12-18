# Design notes

*Written for: reviewers assessing how the app handles connections, lifecycle and resources, and what it does not do.*

This note describes what the code does and why. For the message flow, see [SIGNALING.md](SIGNALING.md). For the layers, see [ARCHITECTURE.md](ARCHITECTURE.md).

## 1. Connection handling

### Finding a host
- A host registers a Bonjour-style service (`_p2pcall._tcp`) through Android NSD. The TXT record carries the protocol version, a stable host id and the display name.
- Discovery resolves one service at a time. NSD allows only one resolve in flight, so the Kotlin side queues them. A `FAILURE_ALREADY_ACTIVE` error re-queues the service after a short delay instead of dropping it.
- Only IPv4 addresses are used. The host list is keyed by host id, so a host that re-registers with a new port replaces its entry rather than duplicating it.
- Discovery is best-effort. If registration fails, the host still runs and shows *"not visible to nearby phones"* with its address, so the manual path always works.

### Joining
- A client connects over TCP with an 8 s timeout, sends `hello` and waits for `welcome`. Each step has its own timeout.
- **One call per host.** A second device receives `busy` and is disconnected. The host remains available for the first device.
- Manual join takes an IPv4 address and a port (1024–65535). Invalid input is rejected before any network call.

### Recovering from a drop
- The Kotlin layer sends a heartbeat every 3 s and treats a peer silent for 10 s as gone. Plain TCP can take minutes to notice a Wi-Fi drop without this.
- When the client's socket drops, the host keeps the call (and its peer connection) for a 20 s grace window. The client retries with backoff (1 s, 2 s, 4 s, 8 s) within a 30 s budget, presenting the same `sessionId` with `resume: true`.
- A resume with a matching session takes over the call and closes the stale socket. A resume with a different session is refused.
- On resume the host always sends a new offer with `iceRestart: true`, so media is renegotiated on the new path.

### Media layer
- Peer connection: `iceServers: []`, `bundlePolicy: max-bundle`. Only host (LAN) candidates are used.
- ICE `disconnected` waits 5 s before restarting ICE, because it is often transient. ICE `failed` restarts immediately. More than 3 restarts in one episode ends the call with a connection-lost error.
- Remote ICE candidates that arrive before the remote description are queued. Candidates that no longer apply after a restart are ignored, not treated as errors.
- If the camera cannot be opened, the call continues with audio only and the UI says so.

## 2. Lifecycle management

### Permissions
- Camera and microphone are requested before hosting or joining. Notifications are requested on Android 13+ and are optional, since they only keep the call visible.
- If the user chose "don't ask again", the app says so and points to app settings, instead of asking again in a loop.

### Backgrounding
- Android limits camera access in the background. When the app goes to the background, the camera is turned off and the remote peer is told via `media-state`. It is turned back on when the app returns, unless the user had already switched it off.
- Audio continues through a foreground service (`camera|microphone` type). The service is started before the call begins, because Android 14 requires camera and microphone permissions to be granted first.
- The service and the screen-on lock are released when hosting stops and the call ends.

### Screens and hardware back
- Hardware back during a live call asks for confirmation. After a call has ended, it leaves directly.
- Leaving the host screen stops hosting, but only when no call is running. A call started from the host screen keeps the host alive after it ends.
- Leaving the client screen during a join cancels the join.

### Network changes
- A network monitor watches the default network. Wi-Fi or Ethernet with an IPv4 address counts as online. Cellular-only devices are reported as offline, because LAN calls cannot run over them.
- Loss of network is shown as a banner and is part of the reconnect logic.

### Process death
- If Android kills the app, its sockets close. The other device sees a drop and goes through the same grace-window path as a Wi-Fi drop. If the app does not return in time, the call ends.

## 3. Resource handling

| Resource | Acquired | Released |
| --- | --- | --- |
| TCP server (host) | Start hosting | Stop hosting, or the JS runtime is destroyed |
| TCP socket (client) | Join | Hang-up, failure, or a new join. Listeners are removed before the socket closes, so an intentional close is never reported as a failure |
| Peer connection and local tracks | Call setup | Call end. Tracks are stopped and the connection is closed. Callbacks are guarded so nothing fires after close |
| NSD registration and discovery | Host start, or client browse | Stop, or the JS runtime is destroyed |
| Multicast lock | First discovery or registration | Last one stopped (reference-counted) |
| Network monitor | First observer | Last observer (reference-counted, since the coordinator and the home screen both observe) |
| Audio focus and communication mode | Call start | Call end |
| Foreground service | Hosting or joining | Hosting stops, and the call has ended |
| Screen-on lock | Hosting or in a call | Release is called on the same paths |

Teardown runs in one order: the coordinator closes the call, then hosting, then the native module releases its sockets, registrations and monitors in `OnDestroy`.

## 4. Known limitations

These are deliberate scope limits or real gaps. A reviewer should weigh them against the brief.

1. **Same local network only.** There are no STUN or TURN servers, so calls cannot cross subnets, NAT boundaries or mobile data. This is the brief's "no cloud" constraint taken literally.
2. **Client isolation blocks calls.** Many guest, hotel and corporate Wi-Fi networks stop devices from reaching each other. Nothing in the app can work around that, and the failure shows as "could not connect".
3. **Discovery needs multicast.** Some routers block mDNS. The manual address and port path covers this, but the port changes each time the host starts, so the host must share it again.
4. **One call at a time, two people.** A host takes one client. Others get `busy`. Group calls are out of scope.
5. **The signaling channel is not authenticated or encrypted.** It is plain TCP on the LAN. Anyone on the same network who can reach the host's port can take the single slot first. Media is still DTLS-SRTP encrypted, but a hostile device on the LAN could alter the SDP exchange. A short pairing code, shown on the host and sent in `hello`, would close this gap. It is not implemented.
6. **Speakerphone is best effort.** On Android 12+ the app uses `setCommunicationDevice`. Some OEM builds ignore it.
7. **Camera stops in the background.** That is an Android restriction, not a bug. The remote sees the camera-off state until the app returns.
8. **Release APK is signed with the debug keystore.** It is fine for testing and sharing. It is not a Play Store build.
9. **NSD on some phones is unreliable.** Some OEM firmware filters multicast or drops services. The app falls back to the manual address.
10. **`resolveService` is deprecated on Android 14+.** The app uses it because `minSdk` is 24. Moving to the newer resolve API is a follow-up.
11. **Not run on two physical phones in this build environment.** See the verification section below.
12. **Android only.** iOS is out of scope, as the brief asked.

## 5. Decisions and alternatives

| Decision | Why | Alternative considered |
| --- | --- | --- |
| Raw TCP with newline-delimited JSON, implemented in Kotlin | Full control of framing, heartbeat and size limits. No extra native dependency. No HTTP policy to configure | A WebSocket library. More moving parts for a single peer |
| No STUN or TURN | Local-only by brief. No dependency on the internet | Public STUN would make some networks work, but would contradict the brief |
| Expo SDK 54 | The `react-native-webrtc` config plugin in use targets Expo 54 | Expo 56 and the newest WebRTC release. Upgrading would have meant changing the plugin and its peers |
| Host always creates the offer | Removes offer glare when both ends act at once | Symmetric negotiation. More race conditions |
| A coordinator state machine instead of effects in React | Call rules are testable without a device, and the UI cannot race the signaling | Hooks and effects. Hard to test, and easy to leave a socket open |
| Versioned protocol (`v: 1`) | Lets a future build refuse an old peer cleanly | Unversioned messages |

## 6. Verification

Results for this build, measured in the build environment:

- **Type check:** `tsc --noEmit` with `strict`, `noUnusedLocals` and `noUnusedParameters`. Passes.
- **Unit tests:** `npm test` runs 105 tests in 7 suites. All pass.
- **Native build:** `assembleRelease` succeeds. The APK contains four ABIs (arm64-v8a, armeabi-v7a, x86, x86_64), which is why it is about 108 MB. It is signed with the debug keystore. On a Windows machine whose user profile path contains a space, the NDK must be reached through a space-free path (see the README troubleshooting table).
- **APK check:** `aapt2 dump badging` confirms the package `com.localp2p.videocall`, minSdk 24, targetSdk 36, the expected permissions, and the camera and microphone foreground service type.
- **Emulator smoke test** (one Android emulator, no second phone):
  - Host mode starts, registers the NSD service and listens on a port.
  - A scripted client over `adb forward` passed six checks: hello, then welcome; ping, then pong; a second client receives `busy`; a malformed line is dropped and the connection stays up; bye.
  - The app joined a scripted host by address, received welcome, then the host's bye. The joining screen showed "Call ended" with a Done button. Its camera was released about two seconds after the bye, and the status-bar camera indicator cleared.
  - On the host screen, after the other side hangs up, the screen shows "Call ended" instead of returning to "Waiting for a caller".
  - No crash or unhandled JavaScript error appeared in the app's logs.
- **Not verified in this build environment:**
  - a call between two physical phones, and NSD discovery between real devices;
  - live audio and video between two devices. The scripted host never sends an SDP offer, so the WebRTC media path was not exercised;
  - the screen recording requested by the brief. It must be made on two phones using the APK.
