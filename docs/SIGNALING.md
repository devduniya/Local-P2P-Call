# Signaling flow

*Written for: engineers reviewing how the two phones find each other, connect, and recover.*

Two phones set up a WebRTC call over a small signaling protocol of their own. Everything runs on the local network. There is no server.

- **Discovery** uses Android NSD (mDNS), service type `_p2pcall._tcp`. The host advertises its name, the TCP port it listens on, and a stable host id in the TXT record.
- **Signaling** is newline-delimited JSON over a plain TCP socket. The Host listens on an ephemeral port. The Client connects to it.
- **Media** is WebRTC: DTLS-SRTP encrypted audio and video, carried peer to peer. Only the SDP offer/answer and ICE candidates travel over signaling.

Every signaling line carries a protocol version: `{"v":1,"type":"…", …}`. The current version is 1.

## 1. Discovery

```mermaid
sequenceDiagram
    participant H as Host phone
    participant NSD as Android NSD (mDNS)
    participant C as Client phone

    H->>H: Bind TCP server on an ephemeral port
    H->>NSD: Register _p2pcall._tcp (name, port, TXT: v, id, name)
    C->>NSD: Start discovery for _p2pcall._tcp
    NSD-->>C: Service found
    C->>NSD: Resolve (IPv4 address and port)
    NSD-->>C: Host address and port
    Note over C: Listed by hostId. A host that re-registers replaces its entry.
    Note over C,H: Fallback: the Client types the address and port shown on the Host screen.
```

Discovery is a convenience. The manual address path skips it entirely, which is the fallback on Wi-Fi networks that block multicast.

## 2. Handshake and media setup

```mermaid
sequenceDiagram
    participant C as Client
    participant H as Host

    C->>H: TCP connect (8 s timeout)
    C->>H: hello {deviceName, sessionId, resume:false}

    alt Host already in a call with another device
        H-->>C: busy
        H--xC: close socket
    else Host is free
        H-->>C: welcome {hostName, sessionId}
        H->>H: Create RTCPeerConnection, add local tracks
        H->>C: offer {sdp, iceRestart:false}
        C->>C: Set remote offer, create answer
        C->>H: answer {sdp}
        par Trickle ICE, both directions
            H->>C: candidate {candidate, sdpMid, sdpMLineIndex}
        and
            C->>H: candidate {candidate, sdpMid, sdpMLineIndex}
        end
        Note over H,C: Peer connection reaches "connected"
        H->>C: media-state {micOn, cameraOn}
        C->>H: media-state {micOn, cameraOn}
    end
```

Rules that matter for correctness:

- **The Host always creates the offer.** The Client always answers. This removes offer glare.
- **Candidates are queued until the remote description is set.** A candidate that arrives early is never dropped.
- **A second device gets `busy`** and is disconnected. The Host stays free for the first device.
- **The Host binds a socket to a call only at `hello`.** A socket that says nothing gets an 8 s hello timeout.

## 3. Hang-up

```mermaid
sequenceDiagram
    participant A as Device that hangs up
    participant B as Other device

    A->>B: bye {reason:"hangup"}
    A->>A: Close peer connection, stop tracks, close socket
    B->>B: Close peer connection, show "The call ended"
    Note over A,B: A Host stays on the hosting screen and keeps advertising.
```

`bye` reasons are `hangup`, `host-stopped`, `session-expired`, `timeout` and `error`. Only `hangup` and `host-stopped` count as graceful ends. The others show a failure message.

## 4. Reconnection after a network drop

```mermaid
sequenceDiagram
    participant C as Client
    participant H as Host

    Note over C,H: Call is connected. Wi-Fi drops and the socket goes silent.
    Note over C,H: Heartbeat (ping every 3 s, 10 s timeout) detects the loss in Kotlin.
    Note over H: Holds the call open for a 20 s grace window.
    Note over C: Phase = reconnecting. Retries with backoff 1 s, 2 s, 4 s, 8 s, within a 30 s budget.

    loop Until resumed or budget spent
        C->>H: TCP connect
        C->>H: hello {sessionId: same, resume:true}
    end

    H-->>C: welcome {sessionId: same}
    Note over H: Matching sessionId takes over the call. The stale socket is closed.
    H->>C: offer {iceRestart:true}
    C->>H: answer {sdp}
    Note over H,C: Media reconnects. Phase = connected.
```

If the Client does not come back inside the Host's 20 s grace window, the Host ends the session with `timeout` and returns to hosting. If the Client's budget runs out first, the Client ends the call with a connection-lost error. A `hello` with `resume:true` whose `sessionId` does not match the live session is refused with `session-expired`.

Separately, the media layer has its own recovery:

| Condition | Action |
| --- | --- |
| ICE `disconnected` | Wait 5 s (often transient), then restart ICE |
| ICE `failed` | Restart ICE immediately |
| More than 3 ICE restarts in one episode | End the call as connection-lost |
| Negotiation not connected within 20 s | End the call as a timeout |

## 5. Call phases

The domain derives the phase from session facts (`src/domain/services/derivePhase.ts`). The UI never decides a phase itself.

```mermaid
stateDiagram-v2
    [*] --> idle
    idle --> hosting : start hosting
    idle --> joining : join a host
    hosting --> negotiating : peer sends hello, welcome sent
    joining --> negotiating : welcome received
    negotiating --> connected : media connected
    connected --> reconnecting : signaling or ICE lost
    negotiating --> reconnecting : signaling lost
    reconnecting --> connected : media recovered
    negotiating --> ended : hang up or bye
    connected --> ended : hang up or bye
    negotiating --> failed : timeout or error
    reconnecting --> failed : budget or ICE restarts exhausted
    ended --> hosting : acknowledged (host)
    ended --> idle : acknowledged (client)
    failed --> hosting : acknowledged (host)
    failed --> idle : acknowledged (client)
```

## 6. Message reference

| Type | Direction | Fields | Purpose |
| --- | --- | --- | --- |
| `hello` | Client → Host | `deviceName`, `sessionId`, `resume` | Opens a call, or resumes one after a drop |
| `welcome` | Host → Client | `hostName`, `sessionId` | Accepts the call |
| `busy` | Host → Client | none | Host is already in a call with another device |
| `offer` | Host → Client | `sdp`, `iceRestart` | WebRTC offer. Also used for ICE restart |
| `answer` | Client → Host | `sdp` | WebRTC answer |
| `candidate` | Both | `candidate`, `sdpMid`, `sdpMLineIndex` | Trickle ICE candidate |
| `media-state` | Both | `micOn`, `cameraOn` | Lets the other side show mute and camera-off state |
| `bye` | Both | `reason` | Ends the call. `reason` is one of `hangup`, `host-stopped`, `session-expired`, `timeout`, `error` |

Two frames never reach JavaScript:

- `ping` and `pong` (`{"v":1,"type":"ping"}`). The Kotlin `LineChannel` sends them every 3 s and treats a peer silent for 10 s as gone.

Validation happens in `src/data/signaling/SignalCodec.ts`. A line larger than 256 KB, a wrong version, an unknown type or a field of the wrong type is dropped and logged. It never reaches the domain.

## 7. Timing constants

| Constant | Value | Where |
| --- | --- | --- |
| Connect timeout | 8 s | `CALL_TIMING.connectTimeoutMs` |
| Hello/handshake timeout | 8 s | `CALL_TIMING.handshakeTimeoutMs` |
| Negotiation timeout | 20 s | `CALL_TIMING.negotiationTimeoutMs` |
| Host grace window | 20 s | `CALL_TIMING.resumeGraceMs` |
| Client reconnect backoff | 1 s, doubling, capped at 8 s | `CALL_TIMING.reconnect*` |
| Client reconnect budget | 30 s | `CALL_TIMING.reconnectBudgetMs` |
| ICE disconnect grace | 5 s | `CALL_TIMING.iceDisconnectGraceMs` |
| Max ICE restarts per episode | 3 | `CALL_TIMING.maxIceRestarts` |
| Heartbeat | ping every 3 s, 10 s timeout | `LineChannel.kt` |
| Max line size | 256 KB | `MAX_MESSAGE_BYTES` and `LineChannel.kt` |
