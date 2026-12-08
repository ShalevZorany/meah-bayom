import Foundation
import UserNotifications

enum NotificationManager {
    private static let dailyReminderID = "meah_bayom_daily_reminder"

    static func scheduleDailyReminder(hour: Int = 8, minute: Int = 30) async -> Bool {
        let center = UNUserNotificationCenter.current()
        let granted = (try? await center.requestAuthorization(options: [.alert, .sound, .badge])) ?? false
        guard granted else { return false }

        center.removePendingNotificationRequests(withIdentifiers: [dailyReminderID])

        let content = UNMutableNotificationContent()
        let isEn = UserDefaults.standard.string(forKey: "mb_lang") == "en"
        content.title = isEn ? "100 a Day - a new game is waiting" : "מאה ביום - משחק חדש מחכה לך"
        content.body = isEn
            ? "100 fresh trivia questions just opened. Keep your streak alive."
            : "100 שאלות טריוויה חדשות נפתחו היום. בוא לשמור על הרצף שלך."
        content.sound = .default

        var comps = DateComponents()
        comps.timeZone = TimeZone(identifier: "Asia/Jerusalem")
        comps.hour = hour
        comps.minute = minute

        let trigger = UNCalendarNotificationTrigger(dateMatching: comps, repeats: true)
        let request = UNNotificationRequest(identifier: dailyReminderID, content: content, trigger: trigger)
        try? await center.add(request)
        return true
    }

    static func cancelDailyReminder() {
        UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [dailyReminderID])
    }

    static func isReminderEnabled() async -> Bool {
        let pending = await UNUserNotificationCenter.current().pendingNotificationRequests()
        return pending.contains { $0.identifier == dailyReminderID }
    }
}
