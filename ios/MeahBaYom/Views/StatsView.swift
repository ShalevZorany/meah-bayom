import SwiftUI

struct StatsView: View {
    @EnvironmentObject private var app: AppState
    @State private var stats: UserStats?
    @State private var subTab = 0
    @State private var isLoading = false

    var body: some View {
        VStack(spacing: 10) {
            if app.user == nil {
                Spacer()
                VStack(spacing: 12) {
                    Text(app.t("סטטיסטיקות והישגים", "Stats & Achievements"))
                        .font(.system(size: 20, weight: .black, design: .rounded))
                    Text(app.t("התחבר או צור פרופיל כדי לשמור התקדמות, לעקוב אחר רצף ימים ולהופיע בטבלת המובילים.", "Sign in or create a profile to save progress, track your day streak and appear on the leaderboard."))
                        .foregroundStyle(AppPalette.inkSecondary)
                        .multilineTextAlignment(.center)
                    Button(app.t("כניסה או יצירת פרופיל", "Sign in or create profile")) { app.showAuthSheet = true }
                        .buttonStyle(TactileButtonStyle())
                }
                .padding()
                Spacer()
            } else if isLoading && stats == nil {
                Spacer()
                ProgressView(app.t("טוען נתונים...", "Loading data..."))
                Spacer()
            } else if let s = stats {
                HStack(spacing: 8) {
                    kpi("\(s.bestDailyScore)", app.t("שיא יומי", "Daily Best"))
                    kpi("\(s.overallAccuracy)%", app.t("דיוק כללי", "Accuracy"))
                    kpi("\(s.bestAnswerStreak)", app.t("רצף שיא", "Best Streak"))
                }
                HStack(spacing: 8) {
                    kpi("\(s.totalDaysPlayed)", app.t("ימי משחק", "Days Played"))
                    kpi("\(s.averageDailyScore)", app.t("ממוצע יומי", "Daily Avg"))
                    kpi("\(s.longestDayStreak)", app.t("שיא ימים", "Best Day Streak"))
                }

                Picker(app.t("תצוגה", "View"), selection: $subTab) {
                    Text(app.t("הישגים", "Achievements")).tag(0)
                    Text(app.t("קטגוריות", "Categories")).tag(1)
                    Text(app.t("ימים קודמים", "Past Days")).tag(2)
                }
                .pickerStyle(.segmented)

                if subTab == 0 {
                    ScrollView {
                        LazyVGrid(columns: [GridItem(.flexible(), spacing: 8), GridItem(.flexible(), spacing: 8)], spacing: 8) {
                            ForEach(s.achievements) { a in
                                VStack(alignment: .leading, spacing: 4) {
                                    HStack {
                                        Text(app.isEn ? (StatsView.achievementsEn[a.id]?.0 ?? a.title) : a.title)
                                            .font(.system(size: 13, weight: .heavy, design: .rounded))
                                        Spacer()
                                        Text(a.unlocked ? app.t("הושג", "Done") : (a.progressText ?? ""))
                                            .font(.system(size: 11, weight: .bold))
                                            .monospacedDigit()
                                    }
                                    Text(app.isEn ? (StatsView.achievementsEn[a.id]?.1 ?? a.description) : a.description)
                                        .font(.system(size: 11))
                                        .foregroundStyle(AppPalette.inkSecondary)
                                }
                                .padding(10)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .background(
                                    RoundedRectangle(cornerRadius: 12)
                                        .fill(a.unlocked ? AppPalette.accentWarmSoft : AppPalette.surface)
                                        .overlay(RoundedRectangle(cornerRadius: 12).stroke(a.unlocked ? AppPalette.accentWarm : AppPalette.borderSoft, lineWidth: 1.5))
                                )
                                .opacity(a.unlocked ? 1 : 0.75)
                            }
                        }
                    }
                } else if subTab == 1 {
                    ScrollView {
                        VStack(spacing: 8) {
                            ForEach(s.categoryStats) { cs in
                                VStack(spacing: 4) {
                                    HStack {
                                        Text(app.isEn ? (CategoryInfo.all[cs.categoryId]?.nameEn ?? cs.nameHe) : cs.nameHe).font(.system(size: 13, weight: .bold))
                                        Spacer()
                                        Text(cs.answered > 0 ? "\(cs.accuracy)% (\(cs.correct)/\(cs.answered))" : app.t("טרם שוחק", "Not played"))
                                            .font(.system(size: 12, weight: .semibold))
                                            .monospacedDigit()
                                            .foregroundStyle(AppPalette.inkSecondary)
                                    }
                                    GeometryReader { geo in
                                        ZStack(alignment: .leading) {
                                            Capsule().fill(AppPalette.subtle)
                                            Capsule()
                                                .fill(AppPalette.accentPrimary)
                                                .frame(width: geo.size.width * CGFloat(cs.accuracy) / 100.0)
                                        }
                                    }
                                    .frame(height: 6)
                                }
                            }
                        }
                        .padding(12)
                        .background(RoundedRectangle(cornerRadius: 14).fill(AppPalette.surface).overlay(RoundedRectangle(cornerRadius: 14).stroke(AppPalette.borderSoft, lineWidth: 1.2)))
                    }
                } else {
                    ScrollView {
                        VStack(spacing: 8) {
                            ForEach(s.recentDays) { d in
                                HStack {
                                    Text(formatIsraelShortDate(d.gameDate))
                                        .font(.system(size: 14, weight: .bold))
                                        .monospacedDigit()
                                        .environment(\.layoutDirection, .leftToRight)
                                    Spacer()
                                    Text(app.t("\(d.score) נק׳ (\(d.correctCount)/\(d.answeredCount))", "\(d.score) pts (\(d.correctCount)/\(d.answeredCount))"))
                                        .font(.system(size: 14, weight: .semibold))
                                        .monospacedDigit()
                                }
                                .padding(.vertical, 6)
                                Divider()
                            }
                        }
                        .padding(12)
                        .background(RoundedRectangle(cornerRadius: 14).fill(AppPalette.surface).overlay(RoundedRectangle(cornerRadius: 14).stroke(AppPalette.borderSoft, lineWidth: 1.2)))
                    }
                }
            }
        }
        .padding(.horizontal, 14)
        .padding(.top, 8)
        .task(id: app.user?.id) {
            guard app.user != nil else { return }
            isLoading = true
            stats = try? await APIClient.shared.getMyStats()
            isLoading = false
        }
    }

    static let achievementsEn: [String: (String, String)] = [
        "first_round": ("First Round", "Complete your first 10 questions"),
        "full_century": ("Full Century", "Complete all 100 questions of a single day"),
        "streak_10": ("10 in a Row", "Answer 10 questions right in a row"),
        "streak_25": ("Unstoppable", "Answer 25 questions right in a row"),
        "score_750": ("Trivia Ace", "Reach 750+ points in a single day"),
        "days_7": ("Week of Trivia", "Play 7 days in a row"),
        "perfect_1000": ("Perfect 1,000", "Answer all 100 questions right in one day"),
    ]

    private func kpi(_ val: String, _ label: String) -> some View {
        VStack(spacing: 2) {
            Text(val).font(.system(size: 19, weight: .heavy, design: .rounded)).monospacedDigit()
            Text(label).font(.system(size: 11, weight: .semibold)).foregroundStyle(AppPalette.inkSecondary)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 7)
        .background(RoundedRectangle(cornerRadius: 12).fill(AppPalette.subtle).overlay(RoundedRectangle(cornerRadius: 12).stroke(AppPalette.borderSoft, lineWidth: 1.2)))
    }
}
