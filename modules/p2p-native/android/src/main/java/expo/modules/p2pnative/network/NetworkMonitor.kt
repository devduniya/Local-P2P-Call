package expo.modules.p2pnative.network

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import java.net.Inet4Address
import java.net.NetworkInterface

class NetworkMonitor(
  context: Context,
  private val onChange: (online: Boolean, ipv4: String?) -> Unit,
) {
  data class Snapshot(val online: Boolean, val ipv4: String?)

  private val connectivity = context.getSystemService(ConnectivityManager::class.java)
  private var callback: ConnectivityManager.NetworkCallback? = null

  fun start() {
    if (callback != null) {
      return
    }
    val listener = object : ConnectivityManager.NetworkCallback() {
      override fun onAvailable(network: Network) = publish()

      override fun onLost(network: Network) = publish()

      override fun onCapabilitiesChanged(network: Network, capabilities: NetworkCapabilities) = publish()

      override fun onLinkPropertiesChanged(
        network: Network,
        linkProperties: android.net.LinkProperties,
      ) = publish()
    }
    callback = listener
    connectivity.registerNetworkCallback(NetworkRequest.Builder().build(), listener)
  }

  fun stop() {
    val listener = callback ?: return
    callback = null
    try {
      connectivity.unregisterNetworkCallback(listener)
    } catch (_: IllegalArgumentException) {
    }
  }

  fun snapshot(): Snapshot = currentSnapshot(connectivity)

  private fun publish() {
    val snapshot = snapshot()
    onChange(snapshot.online, snapshot.ipv4)
  }

  companion object {
    fun currentSnapshot(connectivity: ConnectivityManager): Snapshot {
      val network = connectivity.activeNetwork
      val capabilities = network?.let { connectivity.getNetworkCapabilities(it) }
      val onLan = capabilities != null &&
        (capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ||
          capabilities.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET))
      val ipv4 = localIpv4()
      return Snapshot(online = onLan && ipv4 != null, ipv4 = ipv4)
    }

    fun localIpv4(): String? {
      val candidates = mutableListOf<String>()
      val interfaces = try {
        NetworkInterface.getNetworkInterfaces()?.toList() ?: emptyList()
      } catch (_: Exception) {
        emptyList()
      }
      for (networkInterface in interfaces) {
        if (!networkInterface.isUp || networkInterface.isLoopback) {
          continue
        }
        for (address in networkInterface.inetAddresses.toList()) {
          if (address is Inet4Address && !address.isLoopbackAddress && !address.isLinkLocalAddress) {
            candidates += address.hostAddress ?: continue
          }
        }
      }
      return candidates.firstOrNull { isPrivate(it) } ?: candidates.firstOrNull()
    }

    private fun isPrivate(address: String): Boolean {
      val parts = address.split('.').mapNotNull { it.toIntOrNull() }
      if (parts.size != 4) {
        return false
      }
      return parts[0] == 10 ||
        (parts[0] == 172 && parts[1] in 16..31) ||
        (parts[0] == 192 && parts[1] == 168)
    }
  }
}
