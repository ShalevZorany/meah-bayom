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
                            bullet(app.t("בכל יום בחצות לפי שעון ישראל נפתח סט חדש של 100 שאלות טריוויה בעברית, זהה לכל השחקנים.", "Every day at midnight Israel time a new set of 100 trivia questions opens, identical for all players. You can play in Hebrew or English."))
                            bullet(app.t("10 סבבים של 10 שאלות: אפשר להשלים את כל הסבבים ברצף או לעצור ולחזור בהמשך היום מאותה נקודה.", "10 rounds of 10 questions: finish them all in one go, or pause and come back later today from the same spot."))
                            bullet(app.t("דקה אחת לכל שאלה: לכל שאלה מוקצבת דקה אחת (60 שניות) לבחירת תשובה. אם הזמן נגמר לפני הבחירה, השאלה ננעלת (0 נקודות) ומוצגים התשובה הנכונה, ההסבר והמקור העובדתי.", "1 minute per question: each question has 60 seconds. If time runs out before you choose, the question locks (0 points) and the correct answer, explanation and source are shown."))
                            bullet(app.t("ניקוד ורצפים: כל תשובה נכונה מזכה ב-10 נקודות, עד ניקוד יומי מרבי של 1,000 נקודות.", "Scoring & streaks: each correct answer is worth 10 points, up to a daily maximum of 1,000."))
                        } else if tab == .rules {
                            Text(app.t("חל איסור מוחלט על שימוש בבוטים, סקריפטים, אוטומציות או כל כלי אוטומטי אחר לצורך מענה לשאלות, צבירת ניקוד או השפעה על טבלת המובילים.", "Using bots, scripts, automation or any other automated tool to answer questions, earn points or affect the leaderboard is strictly prohibited."))
                                .font(.system(size: 14, weight: .bold))
                                .foregroundStyle(AppPalette.wrong)
                                .padding(12)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .background(RoundedRectangle(cornerRadius: 12).fill(AppPalette.wrongSoft))

                            bullet(app.t("משחק הוגן: כל השאלות נבדקות ומחושבות בצד השרת בלבד.", "Fair play: all answers are checked and scored on the server only."))
                            bullet(app.t("זמן ונעילת תשובה: לכל שאלה יש דקה אחת (60 שניות) למענה. לאחר בחירה או בסיום הזמן השאלה ננעלת.", "Time & answer lock: each question has 60 seconds. After you choose, or when time ends, the question locks."))
                            bullet(app.t("כינוי מכבד: הנהלת המשחק רשאית להסיר מטבלת המובילים או למחוק פרופילים שמפרים את חוקי המשחק ההוגן.", "Respectful nickname: the game team may remove players from the leaderboard or delete profiles that violate fair-play rules."))
                        } else {
                            bullet(app.t("איזה מידע נשמר: כינוי השחקן, דמות הפרופיל, תשובות המשחק, ניקוד וסטטיסטיקות בלבד. אין חובה למסור מייל או מספר טלפון.", "Data stored: nickname, avatar, game answers, scores and statistics only. No email or phone number is required."))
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
