package expo.modules.p2pnative.discovery

import android.content.Context
import android.net.wifi.WifiManager

class MulticastLockHolder(context: Context) {
  private val lock: WifiManager.MulticastLock? =
    (context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager)
      ?.createMulticastLock("p2pcall-mdns")
      ?.apply { setReferenceCounted(false) }

  private var users = 0

  @Synchronized
  fun acquire() {
    users += 1
    if (users == 1) {
      lock?.acquire()
    }
  }

  @Synchronized
  fun release() {
    if (users == 0) {
      return
    }
    users -= 1
    if (users == 0 && lock?.isHeld == true) {
      lock.release()
    }
  }
}
