# Architecture

*Written for: engineers who will read or change the code.*

The app follows Clean Architecture with a simple MVVM layer on top. Its call logic lives in one place, a plain TypeScript state machine. React and the native module only adapt to it.

## Layers and the dependency rule

Dependencies point inward only: `presentation → domain ← data`. The domain has no React, React Native or native imports, so its tests run in plain Node.

```mermaid
flowchart TB
    subgraph Presentation["presentation/ (MVVM views and ViewModels)"]
        Screens["screens/ and components/<br/>(View: renders state, forwards actions)"]
        VMs["viewmodels/<br/>(ViewModel: observable state, calls use cases)"]
        Mappers["mappers/<br/>(pure: domain → view state)"]
    end

    subgraph Domain["domain/ (no platform imports)"]
        UseCases["usecases/<br/>(one intent each)"]
        Coordinator["services/CallCoordinator<br/>(call state machine, timers, reconnect policy)"]
        Ports["repositories/<br/>(ports: interfaces)"]
        Entities["entities/<br/>(CallSession, SignalMessage, HostService …)"]
    end

    subgraph Data["data/ (adapters)"]
        Adapters["discovery, signaling, webrtc, device<br/>(implement the ports)"]
        Native["native/nativeBridge.ts<br/>(the only file that imports the Kotlin module)"]
        Codec["signaling/SignalCodec.ts<br/>(validates every inbound line)"]
    end

    subgraph Kotlin["modules/p2p-native (Kotlin)"]
        Kt["NSD · TCP server/client · heartbeat<br/>network monitor · audio route · foreground service"]
    end

    DI["di/container.ts<br/>(composition root)"]

    Screens --> VMs
    VMs --> UseCases
    VMs --> Mappers
    Mappers --> Entities
    UseCases --> Coordinator
    Coordinator --> Ports
    Coordinator --> Entities
    Adapters -. implement .-> Ports
    Adapters --> Codec
    Adapters --> Native
    Native --> Kt
    DI -. wires .-> Adapters
    DI -. wires .-> UseCases
    DI -. creates .-> VMs
```

## Folder map

```
app/                       expo-router routes. Thin: each file gets a ViewModel from the container and renders a screen
src/
  core/                    shared primitives: AppError, Result, Logger, Scheduler (clock), config constants, backoff
  domain/
    entities/              CallSession, SignalMessage, HostService, PermissionStatus
    repositories/          ports (interfaces) the domain needs from the outside world
    services/              CallCoordinator (state machine), derivePhase (pure phase rules)
    usecases/              one class per user intent (StartHosting, JoinHost, ToggleMic …)
    validation/            parseSignalingEndpoint (IP and port checks for manual join)
    testing/fakes.ts       in-memory ports and a fake clock, used by the tests
  data/
    native/                nativeBridge.ts: the single import of the Kotlin module, plus native-error mapping
    signaling/             SignalCodec (wire format) and the host and client signaling adapters
    discovery/             NSD adapter
    webrtc/                react-native-webrtc adapter
    device/                permissions, network, foreground service, audio route, keep-awake
  presentation/
    viewmodels/            ViewModel base + Home, Host, Client, Call ViewModels + DeviceProfile
    mappers/               describeCall (snapshot → view state), describeError (error code → sentence)
    screens/               Home, Host, Client, Call screens (views)
    components/            shared UI: Button, StatusPill, Banner, Card, Field, Screen
    theme/                 colours, spacing, type scale
  di/container.ts          builds every adapter and use case, and hands out ViewModel factories
modules/p2p-native/        local Expo module (Kotlin). Autolinked. See docs/SIGNALING.md for its contract
docs/                      this file, SIGNALING.md, DESIGN_NOTES.md
```

## MVVM mapping

| MVVM role | In this codebase | Responsibility |
| --- | --- | --- |
| **View** | `presentation/screens/*`, `presentation/components/*` | Render the state a ViewModel exposes. Forward taps and navigation. Hold only transient UI state (text input contents). |
| **ViewModel** | `presentation/viewmodels/*` | Hold observable state (`ViewModel<S>` base). Call use cases. Own the lifecycle: `activate` subscribes, `deactivate` unsubscribes. |
| **Model** | `domain/*` | Entities, use cases, the `CallCoordinator` state machine, and the ports. Owns all call rules. |

The View reads state through `useViewModel` (a thin wrapper over `useSyncExternalStore`). ViewModels are created once per screen by `useScreenViewModel`. Each one is activated on mount and deactivated on unmount. Both operations are idempotent, because React StrictMode can run them twice.

Screens decide navigation from the call phase only. For example, the host screen moves to the call screen when the phase becomes `negotiating`. Nothing else in the UI reads the phase.

## Following one user action: "Join a host"

```mermaid
sequenceDiagram
    actor U as User
    participant S as ClientScreen (View)
    participant VM as ClientViewModel
    participant UC as JoinHostUseCase
    participant P as RequestCallPermissionsUseCase
    participant CC as CallCoordinator
    participant SA as NativeClientSignalingRepository
    participant N as Kotlin p2p-native

    U->>S: Taps a host
    S->>VM: join(host)
    VM->>UC: execute(host, name)
    UC->>P: execute()
    P-->>UC: camera and mic granted
    UC->>CC: joinHost(address, port, name)
    CC->>CC: Checks network, starts call service, activates audio
    CC->>SA: connect(target, listener)
    SA->>N: connectToHost(address, port, 8 s)
    N-->>SA: socketId
    CC->>SA: send(hello)
    CC-->>VM: snapshot, phase = joining (subscription)
    VM-->>S: state (useSyncExternalStore re-renders)
    Note over CC,S: Host replies welcome, phase becomes negotiating
    CC-->>VM: snapshot, phase = negotiating
    S->>S: phase is negotiating, so router.replace('/call')
```

## Key decisions

- **The coordinator is the only owner of call state.** Use cases are thin, so a rule like "a second device gets busy" is written once and tested with fakes.
- **Serialized inputs.** Public commands run one at a time through a command queue. Signaling events run one at a time through an inbox. Racing socket events cannot corrupt the state.
- **Ports return `Result`, not exceptions.** Failures are data the domain can branch on. Adapters convert native and WebRTC exceptions at the boundary.
- **Time is injected.** The coordinator reads time and schedules timers through a `Scheduler`. Tests use a fake clock, so reconnect budgets and grace windows are tested without real waits.
- **One Kotlin module, one JS surface.** Only `nativeBridge.ts` imports the module. Changing the native API touches one file plus its adapters.

## Testing

| Layer | How it is tested | Where |
| --- | --- | --- |
| Domain state machine | Jest with fake ports and a fake clock. Covers host and client paths, busy, resume, grace expiry, ICE restart, dispose | `src/domain/services/CallCoordinator.test.ts` |
| Phase rules | Table-driven | `derivePhase.test.ts` |
| Wire format | Round-trip and malformed-input cases | `src/data/signaling/SignalCodec.test.ts` |
| Presentation mapping | Snapshot → view state, error → sentence | `src/presentation/mappers/*.test.ts` |
| Input validation and utilities | Unit | `parseSignalingEndpoint.test.ts`, `backoff.test.ts` |
| Kotlin module | Compiled by Gradle. Verified on an emulator with a scripted client (see DESIGN_NOTES.md) | `modules/p2p-native/android` |
| End-to-end call | Manual, two phones on the same Wi-Fi | README checklist |
