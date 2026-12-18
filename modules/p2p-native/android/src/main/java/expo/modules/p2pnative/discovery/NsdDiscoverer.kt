package expo.modules.p2pnative.discovery

import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Handler
import android.os.Looper
import expo.modules.p2pnative.P2PErrorCodes
import expo.modules.p2pnative.P2PException
import java.net.InetAddress
import java.util.ArrayDeque
import java.util.concurrent.ConcurrentHashMap

class NsdDiscoverer(
  private val nsd: NsdManager,
  private val multicast: MulticastLockHolder,
  private val onFound: (HostRecord) -> Unit,
  private val onLost: (hostId: String) -> Unit,
  private val onError: (message: String) -> Unit,
) {
  data class HostRecord(val hostId: String, val name: String, val address: String, val port: Int)

  private val mainHandler = Handler(Looper.getMainLooper())
  private val pending = ArrayDeque<NsdServiceInfo>()
  private val hostIdByService = ConcurrentHashMap<String, String>()
  private var listener: NsdManager.DiscoveryListener? = null
  private var resolving = false

  @Volatile
  private var active = false

  @Synchronized
  fun start() {
    if (listener != null) {
      return
    }
    multicast.acquire()
    active = true

    val discovery = object : NsdManager.DiscoveryListener {
      override fun onDiscoveryStarted(serviceType: String) = Unit

      override fun onDiscoveryStopped(serviceType: String) = Unit

      override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) {
        failStart("Discovery could not start (code $errorCode)")
      }

      override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) = Unit

      override fun onServiceFound(serviceInfo: NsdServiceInfo) {
        enqueueResolve(serviceInfo)
      }

      override fun onServiceLost(serviceInfo: NsdServiceInfo) {
        val hostId = hostIdByService.remove(serviceInfo.serviceName) ?: return
        if (active) {
          onLost(hostId)
        }
      }
    }
    listener = discovery

    try {
      nsd.discoverServices(NsdAdvertiser.SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, discovery)
    } catch (error: Exception) {
      failStart(error.message ?: "Discovery could not start")
      throw P2PException(P2PErrorCodes.NSD_DISCOVERY, "Discovery could not start", error)
    }
  }

  @Synchronized
  fun stop() {
    val discovery = listener ?: return
    listener = null
    active = false
    pending.clear()
    hostIdByService.clear()
    try {
      nsd.stopServiceDiscovery(discovery)
    } catch (_: IllegalArgumentException) {
    }
    multicast.release()
  }

  private fun failStart(message: String) {
    synchronized(this) {
      listener = null
      active = false
      multicast.release()
    }
    onError(message)
  }

  @Synchronized
  private fun enqueueResolve(serviceInfo: NsdServiceInfo) {
    if (!active) {
      return
    }
    pending.addLast(serviceInfo)
    resolveNextLocked()
  }

  @Synchronized
  private fun resolveNextLocked() {
    if (resolving) {
      return
    }
    val next = pending.pollFirst() ?: return
    resolving = true

    @Suppress("DEPRECATION")
    nsd.resolveService(
      next,
      object : NsdManager.ResolveListener {
        override fun onResolveFailed(serviceInfo: NsdServiceInfo, errorCode: Int) {
          finishResolve { }
          if (errorCode == NsdManager.FAILURE_ALREADY_ACTIVE) {
            mainHandler.postDelayed({ enqueueResolve(serviceInfo) }, RETRY_DELAY_MS)
          }
        }

        override fun onServiceResolved(serviceInfo: NsdServiceInfo) {
          finishResolve { handleResolved(serviceInfo) }
        }
      },
    )
  }

  private fun finishResolve(afterwards: () -> Unit) {
    synchronized(this) {
      resolving = false
      afterwards()
      resolveNextLocked()
    }
  }

  private fun handleResolved(serviceInfo: NsdServiceInfo) {
    if (!active) {
      return
    }
    val address: InetAddress = serviceInfo.host ?: return
    val ipv4 = address.hostAddress ?: return
    if (ipv4.contains(':')) {
      return
    }
    val attributes = serviceInfo.attributes
    val hostId = attributes["id"]?.let { String(it, Charsets.UTF_8) } ?: return
    val name = attributes["name"]?.let { String(it, Charsets.UTF_8) } ?: serviceInfo.serviceName

    hostIdByService[serviceInfo.serviceName] = hostId
    onFound(HostRecord(hostId = hostId, name = name, address = ipv4, port = serviceInfo.port))
  }

  companion object {
    private const val RETRY_DELAY_MS = 250L
  }
}
