import SwiftUI

enum InfoTab: Int, Identifiable {
    case how = 0
    case rules = 1
    case privacy = 2
    var id: Int { rawValue }
}

struct InfoSheet: View {
    @Environment(\.dismiss) private var dismiss
    @State var tab: InfoTab

    var body: some View {
        NavigationStack {
            VStack(spacing: 12) {
                Picker("נושא", selection: $tab) {
                    Text("איך לשחק").tag(InfoTab.how)
                    Text("חוקי המשחק").tag(InfoTab.rules)
                    Text("פרטיות").tag(InfoTab.privacy)
                }
                .pickerStyle(.segmented)

                ScrollView {
                    VStack(alignment: .leading, spacing: 12) {
                        if tab == .how {
                            bullet("בכל יום בחצות לפי שעון ישראל נפתח סט חדש של 100 שאלות טריוויה בעברית, זהה לכל השחקנים.")
                            bullet("10 סבבים של 10 שאלות: אפשר להשלים את כל הסבבים ברצף או לעצור ולחזור בהמשך היום מאותה נקודה.")
                            bullet("30 שניות לכל שאלה: לכל שאלה מוקצבות 30 שניות לבחירת תשובה. אם הזמן נגמר לפני הבחירה, השאלה ננעלת (0 נקודות) ומוצגים התשובה הנכונה, ההסבר והמקור העובדתי.")
                            bullet("ניקוד ורצפים: כל תשובה נכונה מזכה ב-10 נקודות, עד ניקוד יומי מרבי של 1,000 נקודות.")
                        } else if tab == .rules {
                            Text("חל איסור מוחלט על שימוש בבוטים, סקריפטים, אוטומציות או כל כלי אוטומטי אחר לצורך מענה לשאלות, צבירת ניקוד או השפעה על טבלת המובילים.")
                                .font(.system(size: 14, weight: .bold))
                                .foregroundStyle(AppPalette.wrong)
                                .padding(12)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .background(RoundedRectangle(cornerRadius: 12).fill(AppPalette.wrongSoft))

                            bullet("משחק הוגן: כל השאלות נבדקות ומחושבות בצד השרת בלבד.")
                            bullet("זמן ונעילת תשובה: לכל שאלה יש 30 שניות למענה. לאחר בחירה או בסיום הזמן השאלה ננעלת.")
                            bullet("כינוי מכבד: הנהלת המשחק רשאית להסיר מטבלת המובילים או למחוק פרופילים שמפרים את חוקי המשחק ההוגן.")
                        } else {
                            bullet("איזה מידע נשמר: כינוי השחקן, דמות הפרופיל, תשובות המשחק, ניקוד וסטטיסטיקות בלבד. אין חובה למסור מייל או מספר טלפון.")
                            bullet("התחברות עם אפל או גוגל: משמשת לשמירת הגישה לפרופיל בלבד דרך Firebase. כתובת המייל אינה נחשפת בטבלת המובילים.")
                            bullet("מדידת שימוש: האפליקציה משתמשת ב-Google Analytics for Firebase לצורך מדידת נתוני שימוש כלליים ושיפור המשחק, ללא פרסומות וללא מכירת מידע.")
                            bullet("מחיקת נתונים: ניתן למחוק את הפרופיל ואת כל הנתונים לצמיתות בכל עת מתוך מסך הפרופיל.")
                        }
                    }
                    .padding(.vertical, 4)
                }

                Button("הבנתי, חזרה למשחק") { dismiss() }
                    .buttonStyle(TactileButtonStyle())
            }
            .padding(16)
            .background(AppPalette.canvas)
            .navigationTitle("מאה ביום - מידע וחוקים")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("סגירה") { dismiss() }
                }
            }
        }
        .environment(\.layoutDirection, .rightToLeft)
    }

    private func bullet(_ text: String) -> some View {
        HStack(alignment: .top, spacing: 8) {
            Circle().fill(AppPalette.accentPrimary).frame(width: 6, height: 6).padding(.top, 7)
            Text(text).font(.system(size: 14)).foregroundStyle(AppPalette.inkPrimary)
        }
    }
}
