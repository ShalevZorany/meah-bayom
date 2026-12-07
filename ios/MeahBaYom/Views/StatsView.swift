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
                    Text("סטטיסטיקות והישגים")
                        .font(.system(size: 20, weight: .black, design: .rounded))
                    Text("התחבר או צור פרופיל כדי לשמור התקדמות, לעקוב אחר רצף ימים ולהופיע בטבלת המובילים.")
                        .foregroundStyle(AppPalette.inkSecondary)
                        .multilineTextAlignment(.center)
                    Button("כניסה או יצירת פרופיל") { app.showAuthSheet = true }
                        .buttonStyle(TactileButtonStyle())
                }
                .padding()
                Spacer()
            } else if isLoading && stats == nil {
                Spacer()
                ProgressView("טוען נתונים...")
                Spacer()
            } else if let s = stats {
                HStack(spacing: 8) {
                    kpi("\(s.bestDailyScore)", "שיא יומי")
                    kpi("\(s.overallAccuracy)%", "דיוק כללי")
                    kpi("\(s.bestAnswerStreak)", "רצף שיא")
                }
                HStack(spacing: 8) {
                    kpi("\(s.totalDaysPlayed)", "ימי משחק")
                    kpi("\(s.averageDailyScore)", "ממוצע יומי")
                    kpi("\(s.longestDayStreak)", "שיא ימים")
                }

                Picker("תצוגה", selection: $subTab) {
                    Text("הישגים").tag(0)
                    Text("קטגוריות").tag(1)
                    Text("ימים קודמים").tag(2)
                }
                .pickerStyle(.segmented)

                if subTab == 0 {
                    ScrollView {
                        LazyVGrid(columns: [GridItem(.flexible(), spacing: 8), GridItem(.flexible(), spacing: 8)], spacing: 8) {
                            ForEach(s.achievements) { a in
                                VStack(alignment: .leading, spacing: 4) {
                                    HStack {
                                        Text(a.title)
                                            .font(.system(size: 13, weight: .heavy, design: .rounded))
                                        Spacer()
                                        Text(a.unlocked ? "הושג" : (a.progressText ?? ""))
                                            .font(.system(size: 11, weight: .bold))
                                            .monospacedDigit()
                                    }
                                    Text(a.description)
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
                                        Text(cs.nameHe).font(.system(size: 13, weight: .bold))
                                        Spacer()
                                        Text(cs.answered > 0 ? "\(cs.accuracy)% (\(cs.correct)/\(cs.answered))" : "טרם שוחק")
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
                                    Text("\(d.score) נק׳ (\(d.correctCount)/\(d.answeredCount))")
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
