import DeviceActivity
import Foundation

/// Runs on its own, with Forge closed, for each plan the app has DeviceActivity watch (ScreenTimePlugin.watch); each
/// activity is named for its plan. TimeOutPlans.swift (plugins/screen-time) is compiled in too.
class TimeOutMonitor: DeviceActivityMonitor {
    private let plans = TimeOutPlans()

    /// A new day: the goals start over, so a goal plan's apps are blocked again until Forge sees them met.
    override func intervalDidStart(for activity: DeviceActivityName) {
        super.intervalDidStart(for: activity)
        plans.applyShield(activity.rawValue)
    }

    /// The daily limit is used up: blocked until midnight.
    override func eventDidReachThreshold(_ event: DeviceActivityEvent.Name, activity: DeviceActivityName) {
        super.eventDidReachThreshold(event, activity: activity)
        let id = activity.rawValue
        var plan = plans.plan(id)
        plan.limitReachedAt = Date()
        plans.save(plan, for: id)
        plans.applyShield(id)
    }
}
