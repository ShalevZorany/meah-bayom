import Foundation
import UserNotifications

enum NotificationManager {
    private static let idPrefix = "meah_bayom_daily_reminder_"
    private static let legacyID = "meah_bayom_daily_reminder"
    private static let enabledKey = "mb_reminder_enabled"
    private static let hourKey = "mb_reminder_hour"

    static var isSavedEnabled: Bool {
        UserDefaults.standard.bool(forKey: enabledKey)
    }

    static var savedHour: Int {
        let h = UserDefaults.standard.integer(forKey: hourKey)
        return (0...23).contains(h) && UserDefaults.standard.object(forKey: hourKey) != nil ? h : 12
    }

    static func scheduleDailyReminder(hour: Int = 12, minute: Int = 0, playedToday: Bool = false) async -> Bool {
        let center = UNUserNotificationCenter.current()
        let granted = (try? await center.requestAuthorization(options: [.alert, .sound, .badge])) ?? false
        guard granted else { return false }

        UserDefaults.standard.set(true, forKey: enabledKey)
        UserDefaults.standard.set(hour, forKey: hourKey)
        await syncReminders(playedToday: playedToday)
        await MainActor.run {
            FirebaseService.shared.logEvent("reminder_enabled", parameters: ["mode": "daily", "hour": hour])
        }
        return true
    }

    /// Schedules non-repeating notifications for the next 7 days in Israel time,
    /// skipping today whenever the player has already answered at least one question.
    static func syncReminders(playedToday: Bool) async {
        let center = UNUserNotificationCenter.current()
        let idsToClear = [legacyID] + (0..<8).map { idPrefix + String($0) }
        center.removePendingNotificationRequests(withIdentifiers: idsToClear)
        guard isSavedEnabled else { return }

        let settings = await center.notificationSettings()
        guard settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional else {
            return
        }

        let tz = TimeZone(identifier: "Asia/Jerusalem") ?? .current
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = tz
        let now = Date()
        let hour = savedHour
        let isEn = UserDefaults.standard.string(forKey: "mb_lang") == "en"

        for offset in (playedToday ? 1 : 0)...7 {
            guard let day = cal.date(byAdding: .day, value: offset, to: now),
                  let fireDate = cal.date(bySettingHour: hour, minute: 0, second: 0, of: day),
                  fireDate > now else { continue }
            let comps = cal.dateComponents([.year, .month, .day, .hour, .minute], from: fireDate)
            let content = UNMutableNotificationContent()
            content.title = isEn ? "100 a Day - today's game is ready" : "מאה ביום - המשחק של היום מחכה לך"
            content.body = isEn
                ? "20 questions, up to 100 points, 2 50:50 hints. Keep your streak going!"
                : "20 שאלות, עד 100 נקודות, 2 רמזי 50:50. אפשר לשמור על הרצף."
            content.sound = .default
            let trigger = UNCalendarNotificationTrigger(dateMatching: comps, repeats: false)
            let req = UNNotificationRequest(identifier: idPrefix + String(offset), content: content, trigger: trigger)
            try? await center.add(req)
        }
    }

    static func cancelDailyReminder() {
        UserDefaults.standard.set(false, forKey: enabledKey)
        let center = UNUserNotificationCenter.current()
        let idsToClear = [legacyID] + (0..<8).map { idPrefix + String($0) }
        center.removePendingNotificationRequests(withIdentifiers: idsToClear)
        Task { @MainActor in
            FirebaseService.shared.logEvent("reminder_disabled", parameters: ["mode": "daily"])
        }
    }

    static func isReminderEnabled() async -> Bool {
        if isSavedEnabled { return true }
        let pending = await UNUserNotificationCenter.current().pendingNotificationRequests()
        return pending.contains { $0.identifier == legacyID || $0.identifier.hasPrefix(idPrefix) }
    }
}
