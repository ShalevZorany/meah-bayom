import SwiftUI

enum InfoTab: Int, Identifiable {
    case how = 0
    case rules = 1
    case privacy = 2
    var id: Int { rawValue }
}

struct InfoSheet: View {
    @EnvironmentObject private var app: AppState
    @Environment(\.dismiss) private var dismiss
    @State var tab: InfoTab

    var body: some View {
        NavigationStack {
            VStack(spacing: 12) {
                Picker(app.t("נושא", "Topic"), selection: $tab) {
                    Text(app.t("איך לשחק", "How to play")).tag(InfoTab.how)
                    Text(app.t("חוקי המשחק", "Rules")).tag(InfoTab.rules)
                    Text(app.t("פרטיות", "Privacy")).tag(InfoTab.privacy)
                }
                .pickerStyle(.segmented)

                ScrollView {
                    VStack(alignment: .leading, spacing: 12) {
                        if tab == .how {

                            bullet(app.t("בכל חצות לפי שעון ישראל מתחלפות 20 השאלות, והן זהות לכל השחקנים. לכל שאלה 4 אפשרויות ו-30 שניות למענה.", "Everyone gets the same 20 questions at midnight Israel time. Choose from 4 options in 30 seconds."))
                            bullet(app.t("תשובה נכונה מזכה ב-5 נקודות, עד 100 ביום. טעות או סיום הזמן שווים 0 נקודות.", "Earn 5 points per correct answer, up to 100. A miss or timeout earns 0."))
                            bullet(app.t("לרשותך 4 רמזים ביום, אחד לכל היותר בשאלה. רמז 50:50 מסיר שתי תשובות שגויות. זמן נוסף מוסיף 30 שניות לשאלה.", "Use up to 4 hints per day and one per question. 50:50 removes two wrong choices. Extra time adds 30 seconds."))
                            bullet(app.t("אי אפשר לבטל רמז. תשובה נכונה עם רמז שווה 3 נקודות במקום 5.", "Hints are final. A correct answer with a hint earns 3 points instead of 5."))
                            bullet(app.t("ההתקדמות נשמרת אחרי כל תשובה. השעון ממשיך גם ביציאה. כדי לשמור על רצף הימים יש לענות לפחות על שאלה אחת בכל יום.", "Progress is saved after each answer. The timer keeps running when you leave. Answer at least once each day to keep your streak."))
                            bullet(app.t("רצף ותזכורת יומית: מענה על שאלה אחת ביום בונה רצף נוכחי ושיא אישי. אם פספסת יום אפשר להתחיל רצף חדש בלי עונש. התזכורת היא בחירה בלבד, נשלחת פעם אחת ביום לכל היותר רק אם עדיין לא שיחקת, וניתנת לכיבוי בכל רגע.", "Streaks & reminders: playing once a day builds your current and best streak. Reminders are strictly opt-in, sent at most once daily only if you have not played yet, and can be turned off anytime."))
                            bullet(app.t("שיתוף ואתגור חברים: ניתן לשתף ישירות ל-WhatsApp, Telegram, X או Facebook, להעתיק את נוסח התוצאה, ליצור תמונת סטורי לאינסטגרם, או לאתגר חבר לדו-קרב בחדר פרטי. חברים שמגיעים מקישור שיתוף יכולים לשחק מיד בלי הרשמה.", "Share & challenge: share directly to WhatsApp, Telegram, X, Facebook, copy the result, create an Instagram Story image, or challenge a friend to a private duel. Friends opening a shared link can play immediately without signing up."))
                        } else if tab == .rules {
                            Text(app.t("חל איסור מוחלט על שימוש בבוטים, סקריפטים, אוטומציות או כל כלי אוטומטי אחר לצורך מענה לשאלות, צבירת ניקוד או השפעה על טבלת המובילים.", "Using bots, scripts, automation or any other automated tool to answer questions, earn points or affect the leaderboard is strictly prohibited."))
                                .font(.system(size: 14, weight: .bold))
                                .foregroundStyle(AppPalette.wrong)
                                .padding(12)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .background(RoundedRectangle(cornerRadius: 12).fill(AppPalette.wrongSoft))

                            bullet(app.t("משחק הוגן: כל השאלות נבדקות ומחושבות בצד השרת בלבד.", "Fair play: all answers are checked and scored on the server only."))
                            bullet(app.t("כינוי מכבד: הנהלת המשחק רשאית להסיר מטבלת המובילים או למחוק פרופילים שמפרים את חוקי המשחק ההוגן.", "Respectful nickname: the game team may remove players from the leaderboard or delete profiles that violate fair-play rules."))
                        } else {
                            bullet(app.t("איזה מידע נשמר: כינוי השחקן, דמות הפרופיל, תשובות המשחק, ניקוד, סטטיסטיקות, זמני משחק, רמזים ודיווחים שתבחרו לשלוח כולל תוכן ההערה. אין חובה למסור מייל או מספר טלפון.", "Data stored: nickname, avatar, game answers, scores, statistics, timing, hints and any reports and comments you submit. No email or phone number is required."))
                            bullet(app.t("התחברות עם אפל או גוגל: משמשת לשמירת הגישה לפרופיל בלבד דרך Firebase. כתובת המייל אינה נחשפת בטבלת המובילים.", "Sign in with Apple or Google is used only to keep access to your profile, via Firebase. Your email is never shown on the leaderboard."))
                            bullet(app.t("מדידת שימוש: האפליקציה משתמשת ב-Google Analytics for Firebase לצורך מדידת נתוני שימוש כלליים ושיפור המשחק, ללא פרסומות וללא מכירת מידע.", "Usage measurement: the app uses Google Analytics for Firebase for general usage metrics and improving the game, with no ads and no sale of data."))
                            bullet(app.t("מחיקת נתונים: ניתן למחוק את הפרופיל ואת כל הנתונים לצמיתות בכל עת מתוך מסך הפרופיל.", "Data deletion: you can permanently delete your profile and all data at any time from the Profile screen."))
                        }
                    }
                    .padding(.vertical, 4)
                }

                Button(app.t("הבנתי, חזרה למשחק", "Got it, back to the game")) { dismiss() }
                    .buttonStyle(TactileButtonStyle())
            }
            .padding(16)
            .background(AppPalette.canvas)
            .navigationTitle(app.t("מאה ביום - מידע וחוקים", "100 a Day - Info & Rules"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(app.t("סגירה", "Close")) { dismiss() }
                }
            }
        }
        .environment(\.layoutDirection, app.layoutDirection)
    }

    private func bullet(_ text: String) -> some View {
        HStack(alignment: .top, spacing: 8) {
            Circle().fill(AppPalette.accentPrimary).frame(width: 6, height: 6).padding(.top, 7)
            Text(text).font(.system(size: 14)).foregroundStyle(AppPalette.inkPrimary)
        }
    }
}
