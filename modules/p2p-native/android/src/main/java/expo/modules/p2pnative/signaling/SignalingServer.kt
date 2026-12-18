package expo.modules.p2pnative.signaling

import expo.modules.p2pnative.P2PErrorCodes
import expo.modules.p2pnative.P2PException
import java.io.IOException
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

class SignalingServer(
  private val maxPeers: Int,
  private val listener: Listener,
) {
  interface Listener {
    fun onPeerConnected(peerId: String, remoteAddress: String)
    fun onPeerMessage(peerId: String, line: String)
    fun onPeerDisconnected(peerId: String, reason: String)
    fun onServerError(message: String)
  }

  private val peers = ConcurrentHashMap<String, LineChannel>()
  private val running = AtomicBoolean(false)
  private var serverSocket: ServerSocket? = null
  private val acceptor = Executors.newSingleThreadExecutor { runnable ->
    Thread(runnable, "p2p-accept").apply { isDaemon = true }
  }

  @Synchronized
  fun start(): Int {
    if (running.get()) {
      return serverSocket?.localPort ?: throw P2PException(P2PErrorCodes.SERVER_START, "Server already running")
    }
    val socket = try {
      ServerSocket().apply {
        reuseAddress = true
        bind(InetSocketAddress(InetAddress.getByName("0.0.0.0"), 0), BACKLOG)
      }
    } catch (error: IOException) {
      throw P2PException(P2PErrorCodes.SERVER_START, "Could not open the signaling port", error)
    }
    serverSocket = socket
    running.set(true)
    acceptor.execute { acceptLoop(socket) }
    return socket.localPort
  }

  fun send(peerId: String, line: String): Boolean {
    val channel = peers[peerId] ?: return false
    return channel.send(line)
  }

  fun disconnect(peerId: String) {
    peers[peerId]?.close("closed-by-host")
  }

  @Synchronized
  fun stop() {
    if (!running.compareAndSet(true, false)) {
      return
    }
    try {
      serverSocket?.close()
    } catch (_: IOException) {
    }
    serverSocket = null
    peers.values.forEach { it.close("server-stopped") }
    peers.clear()
    acceptor.shutdownNow()
  }

  private fun acceptLoop(socket: ServerSocket) {
    while (running.get()) {
      val client: Socket = try {
        socket.accept()
      } catch (error: IOException) {
        if (running.get()) {
          listener.onServerError(error.message ?: "Accept failed")
        }
        return
      }

      if (peers.size >= maxPeers) {
        closeQuietly(client)
        continue
      }

      val peerId = UUID.randomUUID().toString()
      val remote = (client.remoteSocketAddress as? InetSocketAddress)?.address?.hostAddress ?: "unknown"
      val channel = try {
        LineChannel(
          socket = client,
          listener = object : LineChannel.Listener {
            override fun onLine(line: String) = listener.onPeerMessage(peerId, line)

            override fun onClosed(reason: String) {
              if (peers.remove(peerId) != null) {
                listener.onPeerDisconnected(peerId, reason)
              }
            }
          },
        )
      } catch (error: IOException) {
        closeQuietly(client)
        continue
      }

      peers[peerId] = channel
      listener.onPeerConnected(peerId, remote)
      channel.start()
    }
  }

  private fun closeQuietly(socket: Socket) {
    try {
      socket.close()
    } catch (_: IOException) {
    }
  }

  companion object {
    private const val BACKLOG = 8
  }
}
