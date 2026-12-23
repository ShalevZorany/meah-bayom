import SwiftUI

struct StatsView: View {
    @EnvironmentObject private var app: AppState
    @State private var stats: UserStats?
    @State private var subTab = 0
    @State private var isLoading = false

    var body: some View {
        ScrollView {
            VStack(spacing: 12) {
                HStack {
                    Text(app.t("סטטיסטיקה והישגים", "Stats & Achievements"))
                        .font(.system(size: 21, weight: .black, design: .rounded))
                        .foregroundStyle(AppPalette.inkPrimary)
                    Spacer()
                }

                if app.user == nil {
                    VStack(spacing: 12) {
                        Text(app.t("התחבר או צור פרופיל כדי לשמור התקדמות, לעקוב אחר רצף ימים ולהופיע בטבלת המובילים.", "Sign in or create a profile to save progress, track your day streak and appear on the leaderboard."))
                            .foregroundStyle(AppPalette.inkSecondary)
                            .multilineTextAlignment(.center)
                        Button(app.t("כניסה או יצירת פרופיל", "Sign in or create profile")) { app.showAuthSheet = true }
                            .buttonStyle(TactileButtonStyle())
                    }
                    .padding(20)
                    .frame(maxWidth: .infinity)
                    .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(AppPalette.surface).overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).stroke(AppPalette.borderSoft, lineWidth: 1.5)))
                } else if isLoading && stats == nil {
                    ProgressView(app.t("טוען נתונים...", "Loading data..."))
                        .padding(32)
                } else if let s = stats {
                    // Unified 3x2 KPI card
                    VStack(spacing: 0) {
                        HStack(spacing: 0) {
                            kpiCell("\(s.bestDailyScore)", app.t("שיא יומי", "Daily Best"))
                            Divider().frame(height: 36)
                            kpiCell("\(s.overallAccuracy)%", app.t("דיוק כללי", "Accuracy"))
                            Divider().frame(height: 36)
                            kpiCell("\(s.bestAnswerStreak)", app.t("רצף שיא", "Best Streak"))
                        }
                        Divider().padding(.horizontal, 10)
                        HStack(spacing: 0) {
                            kpiCell("\(s.totalDaysPlayed)", app.t("ימי משחק", "Days Played"))
                            Divider().frame(height: 36)
                            kpiCell("\(s.averageDailyScore)", app.t("ממוצע יומי", "Daily Avg"))
                            Divider().frame(height: 36)
                            kpiCell("\(s.longestDayStreak)", app.t("שיא ימים", "Best Days"))
                        }
                    }
                    .padding(.vertical, 4)
                    .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(AppPalette.surface).overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).stroke(AppPalette.borderSoft, lineWidth: 1.5)))

                    Picker(app.t("תצוגה", "View"), selection: $subTab) {
                        Text(app.t("הישגים (\(s.achievements.filter(\.unlocked).count)/\(s.achievements.count))", "Badges (\(s.achievements.filter(\.unlocked).count)/\(s.achievements.count))")).tag(0)
                        Text(app.t("קטגוריות", "Categories")).tag(1)
                        Text(app.t("ימים קודמים", "History")).tag(2)
                    }
                    .pickerStyle(.segmented)

                    if subTab == 0 {
                        let items = s.achievements
                        let hasOdd = items.count % 2 == 1
                        let pairItems = hasOdd ? Array(items.dropLast()) : items
                        LazyVGrid(columns: [GridItem(.flexible(), spacing: 8), GridItem(.flexible(), spacing: 8)], spacing: 8) {
                            ForEach(pairItems) { a in
                                achievementCard(a)
                            }
                        }
                        if hasOdd, let last = items.last {
                            achievementCard(last)
                        }
                    } else if subTab == 1 {
                        VStack(spacing: 11) {
                            ForEach(s.categoryStats) { cs in
                                let barColor: Color = cs.answered == 0 ? AppPalette.subtle : cs.accuracy >= 70 ? AppPalette.correct : cs.accuracy >= 40 ? AppPalette.accentPrimary : AppPalette.accentWarm
                                VStack(spacing: 5) {
                                    HStack {
                                        Text(app.isEn ? (CategoryInfo.all[cs.categoryId]?.nameEn ?? cs.nameHe) : cs.nameHe)
                                            .font(.system(size: 14, weight: .bold))
                                        Spacer()
                                        Text(cs.answered > 0 ? "\(cs.accuracy)% (\(cs.correct)/\(cs.answered))" : app.t("טרם שוחק", "Not played"))
                                            .font(.system(size: 12, weight: .semibold))
                                            .monospacedDigit()
                                            .foregroundStyle(cs.answered > 0 ? AppPalette.inkPrimary : AppPalette.inkSecondary)
                                    }
                                    GeometryReader { geo in
                                        ZStack(alignment: .leading) {
                                            Capsule().fill(AppPalette.subtle)
                                            Capsule()
                                                .fill(barColor)
                                                .frame(width: geo.size.width * CGFloat(cs.accuracy) / 100.0)
                                        }
                                    }
                                    .frame(height: 7)
                                }
                            }
                        }
                        .padding(14)
                        .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(AppPalette.surface).overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).stroke(AppPalette.borderSoft, lineWidth: 1.5)))
                    } else {
                        if s.recentDays.isEmpty {
                            Text(app.t("עדיין אין היסטוריית ימים קודמים.", "No past days recorded yet."))
                                .font(.system(size: 14))
                                .foregroundStyle(AppPalette.inkSecondary)
                                .padding(24)
                                .frame(maxWidth: .infinity)
                                .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(AppPalette.surface).overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).stroke(AppPalette.borderSoft, lineWidth: 1.5)))
                        } else {
                            VStack(spacing: 7) {
                                ForEach(s.recentDays) { d in
                                    HStack {
                                        Text(formatIsraelShortDate(d.gameDate))
                                            .font(.system(size: 14, weight: .bold))
                                            .monospacedDigit()
                                            .environment(\.layoutDirection, .leftToRight)
                                        Spacer()
                                        Text("\(d.correctCount)/\(d.answeredCount) " + app.t("נכונות", "correct"))
                                            .font(.system(size: 12, weight: .semibold))
                                            .foregroundStyle(AppPalette.inkSecondary)
                                            .monospacedDigit()
                                        Spacer()
                                        Text("\(d.score)")
                                            .font(.system(size: 17, weight: .heavy, design: .rounded))
                                            .monospacedDigit()
                                            .foregroundStyle(AppPalette.accentPrimary)
                                    }
                                    .padding(.horizontal, 14)
                                    .padding(.vertical, 11)
                                    .background(RoundedRectangle(cornerRadius: 14, style: .continuous).fill(AppPalette.surface).overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(AppPalette.borderSoft, lineWidth: 1.4)))
                                }
                            }
                        }
                    }
                }
            }
            .padding(.horizontal, 14)
            .padding(.top, 8)
            .padding(.bottom, 18)
        }
        .task(id: app.user?.id) {
            guard app.user != nil else { return }
            isLoading = true
            stats = try? await APIClient.shared.getMyStats()
            isLoading = false
        }
    }

    private func achievementCard(_ a: AchievementItem) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            HStack(spacing: 4) {
                Text(app.isEn ? (StatsView.achievementsEn[a.id]?.0 ?? a.title) : a.title)
                    .font(.system(size: 13, weight: .heavy, design: .rounded))
                    .foregroundStyle(AppPalette.inkPrimary)
                Spacer(minLength: 2)
                Text(a.unlocked ? app.t("הושג", "Done") : (a.progressText ?? ""))
                    .font(.system(size: 10, weight: .heavy))
                    .monospacedDigit()
                    .foregroundStyle(a.unlocked ? AppPalette.correct : AppPalette.inkSecondary)
                    .padding(.horizontal, 6)
                    .padding(.vertical, 2)
                    .background(Capsule().fill(a.unlocked ? AppPalette.correctSoft : AppPalette.subtle))
            }
            Text(app.isEn ? (StatsView.achievementsEn[a.id]?.1 ?? a.description) : a.description)
                .font(.system(size: 11))
                .foregroundStyle(AppPalette.inkSecondary)
        }
        .padding(11)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .fill(a.unlocked ? AppPalette.accentWarmSoft : AppPalette.surface)
                .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(a.unlocked ? AppPalette.accentWarm : AppPalette.borderSoft, lineWidth: 1.5))
        )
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

    private func kpiCell(_ val: String, _ label: String) -> some View {
        VStack(spacing: 2) {
            Text(val)
                .font(.system(size: 20, weight: .heavy, design: .rounded))
                .monospacedDigit()
                .foregroundStyle(AppPalette.inkPrimary)
            Text(label)
                .font(.system(size: 11, weight: .semibold))
                .foregroundStyle(AppPalette.inkSecondary)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 9)
    }
}
