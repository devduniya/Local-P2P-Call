package expo.modules.p2pnative.signaling

import expo.modules.p2pnative.P2PErrorCodes
import expo.modules.p2pnative.P2PException
import java.io.IOException
import java.net.ConnectException
import java.net.InetSocketAddress
import java.net.Socket
import java.net.SocketTimeoutException
import java.util.concurrent.atomic.AtomicInteger

class SignalingClient(
  private val listener: Listener,
) {
  interface Listener {
    fun onLine(socketId: Int, line: String)
    fun onClosed(socketId: Int, reason: String)
  }

  private val nextId = AtomicInteger(1)

  @Volatile
  private var current: LineChannel? = null

  @Volatile
  private var currentId: Int = 0

  @Synchronized
  fun connect(address: String, port: Int, timeoutMillis: Int): Int {
    current?.close("replaced")
    current = null

    val socket = Socket()
    try {
      socket.connect(InetSocketAddress(address, port), timeoutMillis)
    } catch (error: ConnectException) {
      closeQuietly(socket)
      throw P2PException(P2PErrorCodes.CONNECT_REFUSED, "Connection refused by $address:$port", error)
    } catch (error: SocketTimeoutException) {
      closeQuietly(socket)
      throw P2PException(P2PErrorCodes.CONNECT_TIMEOUT, "Timed out connecting to $address:$port", error)
    } catch (error: IOException) {
      closeQuietly(socket)
      throw P2PException(P2PErrorCodes.CONNECT_FAILED, error.message ?: "Could not connect", error)
    }

    val id = nextId.getAndIncrement()
    val channel = try {
      LineChannel(
        socket = socket,
        listener = object : LineChannel.Listener {
          override fun onLine(line: String) = listener.onLine(id, line)

          override fun onClosed(reason: String) {
            if (currentId == id) {
              current = null
              listener.onClosed(id, reason)
            }
          }
        },
      )
    } catch (error: IOException) {
      closeQuietly(socket)
      throw P2PException(P2PErrorCodes.CONNECT_FAILED, "Connection opened but could not be used", error)
    }
    currentId = id
    current = channel
    channel.start()
    return id
  }

  @Synchronized
  fun closeCurrent() {
    val channel = current ?: return
    current = null
    channel.close("client-closed")
  }

  fun send(socketId: Int, line: String): Boolean {
    val channel = current ?: return false
    if (currentId != socketId) {
      return false
    }
    return channel.send(line)
  }

  @Synchronized
  fun disconnect(socketId: Int) {
    val channel = current ?: return
    if (currentId != socketId) {
      return
    }
    current = null
    channel.close("client-closed")
  }

  private fun closeQuietly(socket: Socket) {
    try {
      socket.close()
    } catch (_: IOException) {
    }
  }
}
