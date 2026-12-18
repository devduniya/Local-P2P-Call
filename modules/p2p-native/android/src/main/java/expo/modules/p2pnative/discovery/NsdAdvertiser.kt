package expo.modules.p2pnative.discovery

import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import expo.modules.p2pnative.P2PErrorCodes
import expo.modules.p2pnative.P2PException
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit

class NsdAdvertiser(
  private val nsd: NsdManager,
  private val multicast: MulticastLockHolder,
) {
  private var registration: NsdManager.RegistrationListener? = null
  private var holdingLock = false

  @Synchronized
  fun register(displayName: String, port: Int, hostId: String) {
    unregister()

    if (!holdingLock) {
      multicast.acquire()
      holdingLock = true
    }

    val info = NsdServiceInfo().apply {
      serviceName = displayName.take(MAX_NAME_LENGTH).ifBlank { "P2P Host" }
      serviceType = SERVICE_TYPE
      setPort(port)
      setAttribute("v", PROTOCOL_VERSION)
      setAttribute("id", hostId)
      setAttribute("name", displayName.take(MAX_NAME_LENGTH))
    }

    val outcome = CompletableFuture<Unit>()
    val listener = object : NsdManager.RegistrationListener {
      override fun onServiceRegistered(serviceInfo: NsdServiceInfo) {
        outcome.complete(Unit)
      }

      override fun onRegistrationFailed(serviceInfo: NsdServiceInfo, errorCode: Int) {
        outcome.completeExceptionally(
          P2PException(P2PErrorCodes.NSD_REGISTER, "Service registration failed (code $errorCode)"),
        )
      }

      override fun onServiceUnregistered(serviceInfo: NsdServiceInfo) = Unit

      override fun onUnregistrationFailed(serviceInfo: NsdServiceInfo, errorCode: Int) = Unit
    }
    registration = listener

    try {
      nsd.registerService(info, NsdManager.PROTOCOL_DNS_SD, listener)
      outcome.get(REGISTER_TIMEOUT_SECONDS, TimeUnit.SECONDS)
    } catch (error: P2PException) {
      unregister()
      throw error
    } catch (error: Exception) {
      unregister()
      throw P2PException(P2PErrorCodes.NSD_REGISTER, "Service registration timed out", error)
    }
  }

  @Synchronized
  fun unregister() {
    val listener = registration
    registration = null
    if (listener != null) {
      try {
        nsd.unregisterService(listener)
      } catch (_: IllegalArgumentException) {
      }
    }
    if (holdingLock) {
      multicast.release()
      holdingLock = false
    }
  }

  companion object {
    const val SERVICE_TYPE = "_p2pcall._tcp"
    const val PROTOCOL_VERSION = "1"
    private const val MAX_NAME_LENGTH = 40
    private const val REGISTER_TIMEOUT_SECONDS = 5L
  }
}
