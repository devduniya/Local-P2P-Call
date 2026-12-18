package expo.modules.p2pnative.audio

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build

class AudioRouteController(context: Context) {
  private val audio = context.getSystemService(AudioManager::class.java)
  private var focusRequest: AudioFocusRequest? = null

  fun activate() {
    if (focusRequest == null) {
      val attributes = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
        .build()
      val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
        .setAudioAttributes(attributes)
        .setAcceptsDelayedFocusGain(false)
        .setOnAudioFocusChangeListener { }
        .build()
      audio.requestAudioFocus(request)
      focusRequest = request
    }
    audio.mode = AudioManager.MODE_IN_COMMUNICATION
  }

  fun setSpeakerphone(enabled: Boolean) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      if (enabled) {
        audio.availableCommunicationDevices
          .firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER }
          ?.let { audio.setCommunicationDevice(it) }
      } else {
        audio.clearCommunicationDevice()
      }
    } else {
      @Suppress("DEPRECATION")
      audio.isSpeakerphoneOn = enabled
    }
  }

  fun deactivate() {
    setSpeakerphone(false)
    focusRequest?.let { audio.abandonAudioFocusRequest(it) }
    focusRequest = null
    audio.mode = AudioManager.MODE_NORMAL
  }
}
