package org.getsession.bootclock

import android.os.SystemClock
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class BootClockModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("BootClock")

    // Milliseconds since boot, deep sleep included, which `System.nanoTime` leaves out. Setting
    // the device's clock does not move it.
    Function("elapsedMs") { SystemClock.elapsedRealtime().toDouble() }
  }
}
