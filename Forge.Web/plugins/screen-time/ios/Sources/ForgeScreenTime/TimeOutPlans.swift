import FamilyControls
import Foundation
import ManagedSettings

/// What the iPhone keeps about each Time Out plan, in the App Group both the app (ScreenTimePlugin) and the
/// TimeOutMonitor extension can read: the extension runs on its own, at midnight and when a daily limit is used up, with
/// Forge closed. This one file is compiled into both (the extension's target lists it by path), so they can't disagree.
/// Each plan blocks through its own named ManagedSettingsStore, so one plan unlocking never unblocks another's apps.
@available(iOS 16.0, *)
struct TimeOutPlans {
    /// Also in App.entitlements and TimeOutMonitor.entitlements.
    static let appGroup = "group.com.longledev.forge"

    struct Plan: Codable {
        var hasGoals = false
        var goalsMetAt: Date? // when today's goals were met; on an earlier day, they're not met yet
        var freeDays: [String]? // coming days (YYYY-MM-DD) that need nothing done, like rest days: not blocked at midnight
        var limitReachedAt: Date? // when the daily limit was used up; on an earlier day, it hasn't been yet
        var monitoredLimit: Int? // minutes (0 = none) DeviceActivity is watching with; nil = not watching
        var appsChanged = false // chosen again since DeviceActivity started watching: the limit must watch the new ones
    }

    private let defaults = UserDefaults(suiteName: TimeOutPlans.appGroup) ?? .standard
    private let idsKey = "timeout.plans"
    private func planKey(_ id: String) -> String { "timeout.plan.\(id)" }
    private func selectionKey(_ id: String) -> String { "timeout.apps.\(id)" }

    /// Every plan the iPhone knows about, so one deleted in Forge can be cleared here.
    var ids: [String] { defaults.stringArray(forKey: idsKey) ?? [] }

    func plan(_ id: String) -> Plan {
        defaults.data(forKey: planKey(id)).flatMap { try? JSONDecoder().decode(Plan.self, from: $0) } ?? Plan()
    }

    func save(_ plan: Plan, for id: String) {
        defaults.set(try? JSONEncoder().encode(plan), forKey: planKey(id))
        if !ids.contains(id) { defaults.set(ids + [id], forKey: idsKey) }
    }

    /// The apps, categories, and websites chosen in Apple's picker: tokens only Screen Time can read.
    func selection(_ id: String) -> FamilyActivitySelection? {
        defaults.data(forKey: selectionKey(id)).flatMap { try? JSONDecoder().decode(FamilyActivitySelection.self, from: $0) }
    }

    func save(_ selection: FamilyActivitySelection, for id: String) {
        defaults.set(try? JSONEncoder().encode(selection), forKey: selectionKey(id))
        if !ids.contains(id) { defaults.set(ids + [id], forKey: idsKey) }
    }

    /// Unblocks a plan's apps and forgets it.
    func remove(_ id: String) {
        store(id).clearAllSettings()
        defaults.removeObject(forKey: planKey(id))
        defaults.removeObject(forKey: selectionKey(id))
        defaults.set(ids.filter { $0 != id }, forKey: idsKey)
    }

    /// Blocks the plan's apps while today's goals aren't met, or once today's limit is used up; otherwise unblocks
    /// them. Worked out from the day each happened, so applying it again at midnight (TimeOutMonitor) starts both over.
    func applyShield(_ id: String) {
        let plan = self.plan(id)
        let calendar = Calendar.current
        let goalsMet = plan.goalsMetAt.map(calendar.isDateInToday) ?? false
        let limitReached = plan.limitReachedAt.map(calendar.isDateInToday) ?? false
        let freeDay = plan.freeDays?.contains(today) ?? false
        let store = self.store(id)
        guard (plan.hasGoals && !goalsMet && !freeDay) || limitReached, let selection = self.selection(id) else {
            store.clearAllSettings()
            return
        }
        store.shield.applications = selection.applicationTokens.isEmpty ? nil : selection.applicationTokens
        store.shield.applicationCategories = selection.categoryTokens.isEmpty ? nil : .specific(selection.categoryTokens)
        store.shield.webDomains = selection.webDomainTokens.isEmpty ? nil : selection.webDomainTokens
        store.shield.webDomainCategories = selection.categoryTokens.isEmpty ? nil : .specific(selection.categoryTokens)
    }

    /// Today as Forge writes it (localDate in src/dates.ts), whichever calendar the iPhone uses.
    private var today: String {
        let day = Calendar(identifier: .gregorian).dateComponents([.year, .month, .day], from: Date())
        return String(format: "%04d-%02d-%02d", day.year ?? 0, day.month ?? 0, day.day ?? 0)
    }

    private func store(_ id: String) -> ManagedSettingsStore {
        ManagedSettingsStore(named: ManagedSettingsStore.Name(rawValue: id))
    }
}
