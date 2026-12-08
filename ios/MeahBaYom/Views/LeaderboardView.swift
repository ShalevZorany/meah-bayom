import SwiftUI

struct LeaderboardView: View {
    @EnvironmentObject private var app: AppState
    @State private var period: String = "daily"
    @State private var entries: [LeaderboardEntry] = []
    @State private var gameDate: String = ""
    @State private var isLoading = true

    var body: some View {
        VStack(spacing: 10) {
            HStack {
                Text(app.t("טבלת המובילים", "Leaderboard"))
                    .font(.system(size: 21, weight: .black, design: .rounded))
                    .foregroundStyle(AppPalette.inkPrimary)
                Spacer()
                if !gameDate.isEmpty {
                    Text(formatIsraelShortDate(gameDate))
                        .font(.system(size: 13, weight: .bold))
                        .monospacedDigit()
                        .foregroundStyle(AppPalette.inkSecondary)
                        .environment(\.layoutDirection, .leftToRight)
                }
            }

            Picker(app.t("תקופה", "Period"), selection: $period) {
                Text(app.t("יומית", "Daily")).tag("daily")
                Text(app.t("שבועית", "Weekly")).tag("weekly")
                Text(app.t("חודשית", "Monthly")).tag("monthly")
            }
            .pickerStyle(.segmented)

            if isLoading {
                Spacer()
                ProgressView(app.t("טוען דירוגים...", "Loading rankings..."))
                Spacer()
            } else if entries.isEmpty {
                Spacer()
                Text(app.t("עדיין אין תוצאות לתקופה זו. התחל לשחק ותפוס את המקום הראשון!", "No scores yet for this period. Start playing and claim #1!"))
                    .foregroundStyle(AppPalette.inkSecondary)
                    .multilineTextAlignment(.center)
                    .padding()
                Spacer()
            } else {
                ScrollView {
                    LazyVStack(spacing: 8) {
                        ForEach(entries) { entry in
                            HStack(spacing: 10) {
                                Text("\(entry.rank)")
                                    .font(.system(size: 14, weight: .heavy, design: .rounded))
                                    .monospacedDigit()
                                    .frame(width: 30, height: 30)
                                    .background(RoundedRectangle(cornerRadius: 8).fill(rankColor(entry.rank)))
                                    .foregroundStyle(entry.rank <= 3 ? Color(hexString: "#1F2A3A") : AppPalette.inkPrimary)

                                AvatarBadgeView(avatarId: entry.avatarId, size: 34)

                                VStack(alignment: .leading, spacing: 2) {
                                    Text(entry.isCurrentUser ? "\(entry.nickname) \(app.t("(אתה)", "(You)"))" : entry.nickname)
                                        .font(.system(size: 15, weight: .bold))
                                        .foregroundStyle(AppPalette.inkPrimary)
                                    Text(app.t("\(entry.correctCount)/\(entry.answeredCount) נכונות | רצף שיא \(entry.bestStreak)", "\(entry.correctCount)/\(entry.answeredCount) correct | Best streak \(entry.bestStreak)"))
                                        .font(.system(size: 12, weight: .medium))
                                        .monospacedDigit()
                                        .foregroundStyle(AppPalette.inkSecondary)
                                }

                                Spacer()

                                Text("\(entry.score)")
                                    .font(.system(size: 18, weight: .heavy, design: .rounded))
                                    .monospacedDigit()
                                    .foregroundStyle(AppPalette.accentPrimary)
                            }
                            .padding(.horizontal, 12)
                            .padding(.vertical, 9)
                            .background(
                                RoundedRectangle(cornerRadius: 14, style: .continuous)
                                    .fill(entry.isCurrentUser ? AppPalette.accentPrimarySoft : AppPalette.surface)
                                    .overlay(
                                        RoundedRectangle(cornerRadius: 14, style: .continuous)
                                            .stroke(entry.isCurrentUser ? AppPalette.accentPrimary : AppPalette.borderSoft, lineWidth: 1.5)
                                    )
                            )
                        }
                    }
                }
            }
        }
        .padding(.horizontal, 14)
        .padding(.top, 8)
        .task(id: period) {
            await load()
        }
    }

    private func load() async {
        isLoading = true
        if let res = try? await APIClient.shared.getLeaderboard(period: period) {
            entries = res.entries
            gameDate = res.gameDate
        }
        isLoading = false
    }

    private func rankColor(_ rank: Int) -> Color {
        switch rank {
        case 1: return Color(hexString: "#F4C44E")
        case 2: return Color(hexString: "#D3DBE5")
        case 3: return Color(hexString: "#DF9E6C")
        default: return AppPalette.subtle
        }
    }
}
