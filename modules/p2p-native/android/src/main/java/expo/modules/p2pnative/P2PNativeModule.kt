package expo.modules.p2pnative

import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.nsd.NsdManager
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.p2pnative.audio.AudioRouteController
import expo.modules.p2pnative.discovery.MulticastLockHolder
import expo.modules.p2pnative.discovery.NsdAdvertiser
import expo.modules.p2pnative.discovery.NsdDiscoverer
import expo.modules.p2pnative.network.NetworkMonitor
import expo.modules.p2pnative.service.CallForegroundService
import expo.modules.p2pnative.signaling.SignalingClient
import expo.modules.p2pnative.signaling.SignalingServer

class P2PNativeModule : Module() {
  private var advertiser: NsdAdvertiser? = null
  private var discoverer: NsdDiscoverer? = null
  private var server: SignalingServer? = null
  private var client: SignalingClient? = null
  private var networkMonitor: NetworkMonitor? = null
  private var audioController: AudioRouteController? = null
  private var multicastLock: MulticastLockHolder? = null
  private var nsdManager: NsdManager? = null

  private val context: Context
    get() = appContext.reactContext
      ?: throw P2PException(P2PErrorCodes.NO_CONTEXT, "The app is not ready yet. Try again in a moment.")

  private fun nsd(): NsdManager =
    nsdManager ?: (context.getSystemService(Context.NSD_SERVICE) as NsdManager).also { nsdManager = it }

  private fun multicast(): MulticastLockHolder =
    multicastLock ?: MulticastLockHolder(context).also { multicastLock = it }

  private fun audio(): AudioRouteController =
    audioController ?: AudioRouteController(context).also { audioController = it }

  private fun emit(name: String, body: Map<String, Any?>) {
    sendEvent(name, body)
  }

  private val serverListener = object : SignalingServer.Listener {
    override fun onPeerConnected(peerId: String, remoteAddress: String) =
      emit("onServerPeerConnected", mapOf("peerId" to peerId, "remoteAddress" to remoteAddress))

    override fun onPeerMessage(peerId: String, line: String) =
      emit("onServerPeerMessage", mapOf("peerId" to peerId, "line" to line))

    override fun onPeerDisconnected(peerId: String, reason: String) =
      emit("onServerPeerDisconnected", mapOf("peerId" to peerId, "reason" to reason))

    override fun onServerError(message: String) =
      emit("onServerError", mapOf("message" to message))
  }

  private val clientListener = object : SignalingClient.Listener {
    override fun onLine(socketId: Int, line: String) =
      emit("onClientMessage", mapOf("socketId" to socketId, "line" to line))

    override fun onClosed(socketId: Int, reason: String) =
      emit("onClientClosed", mapOf("socketId" to socketId, "reason" to reason))
  }

  override fun definition() = ModuleDefinition {
    Name("P2PNative")

    Events(
      "onHostFound",
      "onHostLost",
      "onDiscoveryError",
      "onServerPeerConnected",
      "onServerPeerMessage",
      "onServerPeerDisconnected",
      "onServerError",
      "onClientMessage",
      "onClientClosed",
      "onNetworkChanged",
    )

    OnDestroy {
      teardown()
    }

    AsyncFunction("startAdvertising") { serviceName: String, port: Int, hostId: String ->
      val target = advertiser ?: NsdAdvertiser(nsd(), multicast()).also { advertiser = it }
      target.register(serviceName, port, hostId)
      Unit
    }

    AsyncFunction("stopAdvertising") {
      advertiser?.unregister()
      Unit
    }

    AsyncFunction("startDiscovery") {
      val target = discoverer ?: NsdDiscoverer(
        nsd = nsd(),
        multicast = multicast(),
        onFound = { record ->
          emit(
            "onHostFound",
            mapOf(
              "hostId" to record.hostId,
              "name" to record.name,
              "address" to record.address,
              "port" to record.port,
            ),
          )
        },
        onLost = { hostId -> emit("onHostLost", mapOf("hostId" to hostId)) },
        onError = { message -> emit("onDiscoveryError", mapOf("message" to message)) },
      ).also { discoverer = it }
      target.start()
      Unit
    }

    AsyncFunction("stopDiscovery") {
      discoverer?.stop()
      Unit
    }

    AsyncFunction("startServer") { maxPeers: Int ->
      server?.stop()
      val created = SignalingServer(maxPeers, serverListener)
      server = created
      created.start()
    }

    AsyncFunction("sendToPeer") { peerId: String, line: String ->
      val sent = server?.send(peerId, line) ?: false
      if (!sent) {
        throw P2PException(P2PErrorCodes.NOT_CONNECTED, "Peer $peerId is not connected")
      }
      Unit
    }

    AsyncFunction("disconnectPeer") { peerId: String ->
      server?.disconnect(peerId)
      Unit
    }

    AsyncFunction("stopServer") {
      server?.stop()
      server = null
      Unit
    }

    AsyncFunction("connectToHost") { address: String, port: Int, timeoutMs: Int ->
      val target = client ?: SignalingClient(clientListener).also { client = it }
      target.connect(address, port, timeoutMs)
    }

    AsyncFunction("sendToHost") { socketId: Int, line: String ->
      val sent = client?.send(socketId, line) ?: false
      if (!sent) {
        throw P2PException(P2PErrorCodes.NOT_CONNECTED, "Not connected to a host")
      }
      Unit
    }

    AsyncFunction("disconnectHost") { socketId: Int ->
      client?.disconnect(socketId)
      Unit
    }

    AsyncFunction("getNetworkState") {
      val connectivity = context.getSystemService(ConnectivityManager::class.java)
      val snapshot = NetworkMonitor.currentSnapshot(connectivity)
      mapOf("online" to snapshot.online, "ipv4" to snapshot.ipv4)
    }

    AsyncFunction("startNetworkMonitor") {
      if (networkMonitor == null) {
        networkMonitor = NetworkMonitor(context) { online, ipv4 ->
          emit("onNetworkChanged", mapOf("online" to online, "ipv4" to ipv4))
        }.also { it.start() }
      }
      Unit
    }

    AsyncFunction("stopNetworkMonitor") {
      networkMonitor?.stop()
      networkMonitor = null
      Unit
    }

    AsyncFunction("startCallService") {
      val intent = Intent(context, CallForegroundService::class.java)
      try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          context.startForegroundService(intent)
        } else {
          context.startService(intent)
        }
      } catch (error: Exception) {
        throw P2PException(P2PErrorCodes.SERVICE_START, "The call service could not start", error)
      }
      Unit
    }

    AsyncFunction("stopCallService") {
      context.stopService(Intent(context, CallForegroundService::class.java))
      Unit
    }

    AsyncFunction("activateAudio") {
      audio().activate()
      Unit
    }

    AsyncFunction("setSpeakerphone") { enabled: Boolean ->
      audio().setSpeakerphone(enabled)
      Unit
    }

    AsyncFunction("deactivateAudio") {
      audio().deactivate()
      Unit
    }
  }

  private fun teardown() {
    advertiser?.unregister()
    advertiser = null
    discoverer?.stop()
    discoverer = null
    server?.stop()
    server = null
    client?.closeCurrent()
    networkMonitor?.stop()
    networkMonitor = null
    audioController?.deactivate()
  }
}
