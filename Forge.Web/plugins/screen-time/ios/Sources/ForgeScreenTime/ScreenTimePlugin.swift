import Capacitor
import DeviceActivity
import FamilyControls
import SwiftUI

/// Time Out's blocking, with Apple's Screen Time (see src/screenTime.ts). requestAccess asks for Screen Time access for
/// this iPhone's own user; chooseApps shows Apple's app picker for a plan; sync blocks or unblocks every plan and
/// forgets the ones gone from Forge. The chosen apps are tokens only Screen Time can read: they never reach the web app.
/// Needs iOS 16 (Family Controls for your own phone, not a child's); before that every call rejects.
@objc(ScreenTimePlugin)
public class ScreenTimePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ScreenTimePlugin"
    public let jsName = "ScreenTime"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "requestAccess", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "chooseApps", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "sync", returnType: CAPPluginReturnPromise),
    ]

    private let needsIOS16 = "Blocking apps needs iOS 16 or later."

    /// Shows Apple's Screen Time permission sheet the first time; after that resolves at once, or rejects if it was turned
    /// down.
    @objc func requestAccess(_ call: CAPPluginCall) {
        guard #available(iOS 16.0, *) else { return call.reject(needsIOS16) }
        Task {
            do {
                try await AuthorizationCenter.shared.requestAuthorization(for: .individual)
                call.resolve()
            } catch {
                call.reject("Forge needs Screen Time access to block apps.", nil, error)
            }
        }
    }

    /// Shows Apple's picker with the plan's apps so far, and blocks the new choice at once if the plan is locked.
    /// Resolves { count } of apps, categories, and websites chosen, or {} on Cancel.
    @objc func chooseApps(_ call: CAPPluginCall) {
        guard #available(iOS 16.0, *) else { return call.reject(needsIOS16) }
        guard let id = call.getString("id") else { return call.reject("No plan to choose apps for.") }
        let plans = TimeOutPlans()
        DispatchQueue.main.async {
            weak var host: UIViewController?
            let picker = AppPicker(selection: plans.selection(id) ?? FamilyActivitySelection()) { chosen in
                host?.dismiss(animated: true)
                guard let chosen else { return call.resolve() }
                // Past 50 of either, Screen Time blocks none of them, without an error.
                guard chosen.applicationTokens.count <= 50, chosen.webDomainTokens.count <= 50 else {
                    return call.reject("Screen Time can block up to 50 apps and 50 websites in a plan. Choose fewer, or whole categories.")
                }
                plans.save(chosen, for: id)
                // The daily limit counts the chosen apps, so the next sync starts watching again with the new ones.
                var plan = plans.plan(id)
                plan.appsChanged = true
                plans.save(plan, for: id)
                plans.applyShield(id)
                call.resolve(["count": selectionCount(chosen)])
            }
            let controller = UIHostingController(rootView: picker)
            controller.isModalInPresentation = true // only Cancel or Done close it, so the call always answers
            host = controller
            self.bridge?.viewController?.present(controller, animated: true)
        }
    }

    /// Every plan, from Forge: { plans: [{ id, locked, hasGoals, freeDays, dailyLimitMinutes }] }. `locked`: today's
    /// goals aren't all met; `freeDays`: the coming days that need nothing done. Blocks or unblocks each plan's apps, has DeviceActivity watch each plan that needs it (goals lock again at
    /// midnight; a limit counts the day's use), and unblocks and forgets plans no longer in Forge. Resolves { counts }:
    /// each plan's apps, categories, and websites chosen on this iPhone (0 after restoring a backup on another one).
    @objc func sync(_ call: CAPPluginCall) {
        guard #available(iOS 16.0, *) else { return call.reject(needsIOS16) }
        let entries = call.getArray("plans", JSObject.self) ?? []
        let ids = entries.compactMap { $0["id"] as? String }
        let plans = TimeOutPlans()
        let center = DeviceActivityCenter()
        var counts = JSObject()
        for gone in plans.ids where !ids.contains(gone) {
            center.stopMonitoring([DeviceActivityName(rawValue: gone)])
            plans.remove(gone)
        }
        for entry in entries {
            guard let id = entry["id"] as? String else { continue }
            var plan = plans.plan(id)
            plan.hasGoals = entry["hasGoals"] as? Bool ?? false
            plan.goalsMetAt = (entry["locked"] as? Bool ?? false) ? nil : Date()
            plan.freeDays = entry["freeDays"] as? [String]
            let limit = entry["dailyLimitMinutes"] as? Int ?? 0
            let watching: Int? = (plan.hasGoals || limit > 0) ? limit : nil
            // A different limit starts the day over, like changing one in Screen Time; choosing apps again doesn't.
            if limit != (plan.monitoredLimit ?? 0) { plan.limitReachedAt = nil }
            // Also when the iPhone stopped watching by itself (access turned off and on again, say).
            let stopped = watching != nil && !center.activities.contains(DeviceActivityName(rawValue: id))
            if watching != plan.monitoredLimit || plan.appsChanged || stopped {
                do {
                    try watch(id, limit: watching, selection: plans.selection(id), center: center)
                    plan.monitoredLimit = watching
                    plan.appsChanged = false
                } catch {
                    // Not allowed yet (no Screen Time access): the next sync tries again.
                }
            }
            plans.save(plan, for: id)
            plans.applyShield(id)
            counts[id] = plans.selection(id).map(selectionCount) ?? 0
        }
        call.resolve(["counts": counts])
    }

    /// Has DeviceActivity call TimeOutMonitor at the start of every day, and when the chosen apps have been used for
    /// `limit` minutes that day (0: no limit). nil stops watching.
    @available(iOS 16.0, *)
    private func watch(_ id: String, limit: Int?, selection: FamilyActivitySelection?, center: DeviceActivityCenter) throws {
        let name = DeviceActivityName(rawValue: id)
        center.stopMonitoring([name])
        guard let limit else { return }
        let everyDay = DeviceActivitySchedule(intervalStart: DateComponents(hour: 0, minute: 0), intervalEnd: DateComponents(hour: 23, minute: 59, second: 59), repeats: true)
        var events: [DeviceActivityEvent.Name: DeviceActivityEvent] = [:]
        if limit > 0, let selection {
            let (apps, categories, sites) = (selection.applicationTokens, selection.categoryTokens, selection.webDomainTokens)
            let threshold = DateComponents(hour: limit / 60, minute: limit % 60)
            // From iOS 17.4 the count can include today's use before watching started (after a limit change mid-day).
            let limitEvent = DeviceActivityEvent.Name(rawValue: "limit")
            if #available(iOS 17.4, *) {
                events[limitEvent] = DeviceActivityEvent(applications: apps, categories: categories, webDomains: sites, threshold: threshold, includesPastActivity: true)
            } else {
                events[limitEvent] = DeviceActivityEvent(applications: apps, categories: categories, webDomains: sites, threshold: threshold)
            }
        }
        try center.startMonitoring(name, during: everyDay, events: events)
    }
}

/// Apps, categories, and websites chosen.
@available(iOS 16.0, *)
private func selectionCount(_ selection: FamilyActivitySelection) -> Int {
    selection.applicationTokens.count + selection.categoryTokens.count + selection.webDomainTokens.count
}

/// Apple's app picker in a sheet with Cancel and Done. `done` gets the choice, or nil for Cancel.
@available(iOS 16.0, *)
private struct AppPicker: View {
    @State var selection: FamilyActivitySelection
    let done: (FamilyActivitySelection?) -> Void

    var body: some View {
        NavigationStack {
            FamilyActivityPicker(selection: $selection)
                .navigationTitle("Choose Apps")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("Cancel") { done(nil) } }
                    ToolbarItem(placement: .confirmationAction) { Button("Done") { done(selection) } }
                }
        }
    }
}
