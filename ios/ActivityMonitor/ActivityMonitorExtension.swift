import DeviceActivity
import ManagedSettings

/// Wakes when an unlock window ends and covers the app again.
class ActivityMonitorExtension: DeviceActivityMonitor {
    override func intervalDidEnd(for activity: DeviceActivityName) {
        super.intervalDidEnd(for: activity)
        Gate.applyShields(grace: 30)
        DeviceActivityCenter().stopMonitoring([activity])
    }
}
