package expo.modules.p2pnative

import expo.modules.kotlin.exception.CodedException

class P2PException(code: String, message: String, cause: Throwable? = null) :
  CodedException(code, message, cause)

object P2PErrorCodes {
  const val NSD_REGISTER = "ERR_P2P_NSD_REGISTER"
  const val NSD_DISCOVERY = "ERR_P2P_NSD_DISCOVERY"
  const val SERVER_START = "ERR_P2P_SERVER_START"
  const val CONNECT_REFUSED = "ERR_P2P_CONNECT_REFUSED"
  const val CONNECT_TIMEOUT = "ERR_P2P_CONNECT_TIMEOUT"
  const val CONNECT_FAILED = "ERR_P2P_CONNECT_FAILED"
  const val NO_CONTEXT = "ERR_P2P_NO_CONTEXT"
  const val NOT_CONNECTED = "ERR_P2P_NOT_CONNECTED"
  const val SERVICE_START = "ERR_P2P_SERVICE_START"
  const val AUDIO = "ERR_P2P_AUDIO"
}
