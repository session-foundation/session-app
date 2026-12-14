import ExpoModulesCore

public class BootClockModule: Module {
  public func definition() -> ModuleDefinition {
    Name("BootClock")

    /// Milliseconds since an arbitrary point at boot. Darwin's `CLOCK_MONOTONIC` keeps counting
    /// while the device sleeps, which `CLOCK_UPTIME_RAW` and `CACurrentMediaTime` do not, and
    /// setting the device's clock does not move it.
    Function("elapsedMs") { () -> Double in
      Double(clock_gettime_nsec_np(CLOCK_MONOTONIC)) / 1_000_000
    }
  }
}
