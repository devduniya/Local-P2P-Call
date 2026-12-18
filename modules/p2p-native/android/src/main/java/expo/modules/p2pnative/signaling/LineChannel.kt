package expo.modules.p2pnative.signaling

import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.Socket
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

class LineChannel(
  private val socket: Socket,
  private val listener: Listener,
) {
  interface Listener {
    fun onLine(line: String)
    fun onClosed(reason: String)
  }

  private val closed = AtomicBoolean(false)
  @Volatile
  private var lastInboundNanos = System.nanoTime()
  private val writer = Executors.newSingleThreadExecutor { runnable ->
    Thread(runnable, "p2p-writer").apply { isDaemon = true }
  }
  private val heartbeat: ScheduledExecutorService = Executors.newSingleThreadScheduledExecutor { runnable ->
    Thread(runnable, "p2p-heartbeat").apply { isDaemon = true }
  }
  private val output = BufferedOutputStream(socket.getOutputStream())

  fun start() {
    socket.tcpNoDelay = true
    socket.keepAlive = true
    Thread({ readLoop() }, "p2p-reader").apply { isDaemon = true }.start()
    heartbeat.scheduleAtFixedRate(
      { tick() },
      HEARTBEAT_INTERVAL_MS,
      HEARTBEAT_INTERVAL_MS,
      TimeUnit.MILLISECONDS,
    )
  }

  fun send(line: String): Boolean {
    if (closed.get()) {
      return false
    }
    writer.execute {
      try {
        output.write(line.toByteArray(Charsets.UTF_8))
        output.write(NEWLINE)
        output.flush()
      } catch (_: IOException) {
        close("write-failed")
      }
    }
    return true
  }

  val isOpen: Boolean
    get() = !closed.get()

  fun close(reason: String) {
    if (!closed.compareAndSet(false, true)) {
      return
    }
    heartbeat.shutdownNow()
    writer.execute {
      try {
        output.flush()
      } catch (_: IOException) {
      }
      try {
        socket.close()
      } catch (_: IOException) {
      }
      listener.onClosed(reason)
    }
    writer.shutdown()
  }

  private fun readLoop() {
    val input = BufferedInputStream(socket.getInputStream())
    val buffer = ByteArrayOutputStream()
    try {
      while (!closed.get()) {
        val value = input.read()
        if (value == -1) {
          close("peer-closed")
          return
        }
        if (value == NEWLINE) {
          lastInboundNanos = System.nanoTime()
          val line = buffer.toString(Charsets.UTF_8.name()).trimEnd('\r')
          buffer.reset()
          handleLine(line)
        } else {
          if (buffer.size() >= MAX_LINE_BYTES) {
            close("line-too-long")
            return
          }
          buffer.write(value)
        }
      }
    } catch (error: IOException) {
      close(error.message ?: "read-failed")
    }
  }

  private fun handleLine(line: String) {
    when (line) {
      PING_FRAME -> send(PONG_FRAME)
      PONG_FRAME -> Unit
      "" -> Unit
      else -> listener.onLine(line)
    }
  }

  private fun tick() {
    if (closed.get()) {
      return
    }
    val idleMillis = (System.nanoTime() - lastInboundNanos) / 1_000_000
    if (idleMillis > HEARTBEAT_TIMEOUT_MS) {
      close("heartbeat-timeout")
      return
    }
    send(PING_FRAME)
  }

  companion object {
    const val HEARTBEAT_INTERVAL_MS = 3_000L
    const val HEARTBEAT_TIMEOUT_MS = 10_000L
    const val MAX_LINE_BYTES = 256 * 1024
    private const val NEWLINE = '\n'.code
    private const val PING_FRAME = """{"v":1,"type":"ping"}"""
    private const val PONG_FRAME = """{"v":1,"type":"pong"}"""
  }
}
