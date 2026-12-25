import Combine
import SwiftUI

struct HomeView: View {
    @EnvironmentObject private var app: AppState

    private var totalQuestions: Int {
        max(app.questions.count, 100)
    }

    var body: some View {
        VStack(spacing: 10) {
            if let progress = app.progress {
                ScrollView {
                    VStack(spacing: 10) {
                        LiveView()
                        heroCard(progress)
                        roundsHeader.padding(.top, 4)
                        roundsGrid
                        disclosure.padding(.vertical, 5)
                    }
                    .padding(.bottom, 10)
                }
                .scrollBounceBehavior(.basedOnSize)
                .disabled(app.isLoading)
            } else if app.isLoading {
                Spacer()
                ProgressView(app.t("טוען את 100 השאלות של היום...", "Loading today's 100 questions..."))
                    .foregroundStyle(AppPalette.inkSecondary)
                Spacer()
            } else if let err = app.errorMessage {
                Spacer()
                VStack(spacing: 12) {
                    Text(err)
                        .foregroundStyle(AppPalette.wrong)
                        .multilineTextAlignment(.center)
                    Button(app.t("נסה שוב", "Try again")) {
                        Task { await app.loadAll() }
                    }
                    .buttonStyle(TactileButtonStyle())
                }
                .padding()
                Spacer()
            }
        }
        .padding(.horizontal, 14)
        .padding(.top, 8)
        .padding(.bottom, 6)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(AppPalette.canvas.ignoresSafeArea())
    }

    private var disclosure: some View {
        Text(app.t(
                "השאלות נכתבו בעזרת בינה מלאכותית ועשויות לכלול טעויות.",
                "The questions were written with the help of AI and may contain errors."
            ))
            .font(.footnote)
            .foregroundStyle(AppPalette.inkSecondary)
            .multilineTextAlignment(.center)
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityIdentifier("question-ai-disclosure")
    }

    private func heroCard(_ progress: DailyProgress) -> some View {
        let pct = min(1.0, Double(progress.answeredCount) / Double(totalQuestions))
        let resumeOrder = app.questions.first(where: { !$0.answered })?.order ?? 1
        let isFinished = progress.answeredCount >= totalQuestions

        return VStack(spacing: 10) {
            HStack {
                Text(app.isEn ? (progress.englishDate ?? progress.hebrewDate) : progress.hebrewDate)
                    .font(.system(size: 13, weight: .bold))
                    .foregroundStyle(AppPalette.inkSecondary)
                Spacer()
                HStack(spacing: 4) {
                    Text(app.t("חדש בעוד", "Next in"))
                    DailyCountdown()
                }
                .font(.system(size: 12, weight: .bold))
                .foregroundStyle(AppPalette.accentPrimary)
                .padding(.horizontal, 9)
                .padding(.vertical, 4)
                .background(Capsule().fill(AppPalette.accentPrimarySoft))
            }

            HStack(spacing: 0) {
                metricBox(value: "\(progress.answeredCount)/\(totalQuestions)", label: app.t("שאלות היום", "Questions"))
                Divider().frame(height: 30)
                metricBox(value: "\(progress.score)", label: app.t("ניקוד יומי", "Daily Score"))
                Divider().frame(height: 30)
                metricBox(value: "\(progress.dayStreak)", label: app.t("רצף ימים", "Day Streak"))
            }
            .background(AppPalette.subtle, in: RoundedRectangle(cornerRadius: 12))

            GeometryReader { geo in
                ZStack(alignment: .leading) {
                    Capsule().fill(AppPalette.subtle)
                    Capsule()
                        .fill(isFinished ? AppPalette.correct : AppPalette.accentPrimary)
                        .frame(width: geo.size.width * pct)
                }
            }
            .frame(height: 8)

            Button {
                Haptics.medium()
                app.startPlay()
            } label: {
                Label(
                    app.user == nil
                        ? app.t("התחל את 100 השאלות של היום", "Start Today's 100 Questions")
                        : isFinished
                            ? app.t("צפה בשאלות היום ובהסברים", "Review today's answers")
                            : progress.answeredCount > 0
                                ? app.t("המשך משאלה \(resumeOrder)", "Continue from Question \(resumeOrder)")
                                : app.t("התחל את משחק היום", "Start Today's Game"),
                    systemImage: "play.fill"
                )
            }
            .buttonStyle(
                TactileButtonStyle(
                    fill: isFinished ? AppPalette.accentWarm : AppPalette.accentPrimary,
                    lip: isFinished ? AppPalette.accentWarm.opacity(0.75) : AppPalette.accentPrimaryDark,
                    textColor: AppPalette.canvas
                )
            )

            if progress.answeredCount > 0 {
                HStack(spacing: 8) {
                    MistakeReviewButton(questions: app.questions)
                    Button {
                        Haptics.light()
                        app.showShareSheet = true
                    } label: {
                        Label(app.t("שיתוף", "Share"), systemImage: "square.and.arrow.up")
                            .font(.system(size: 14, weight: .bold, design: .rounded))
                            .lineLimit(1).minimumScaleFactor(0.76)
                    }
                    .buttonStyle(
                        TactileButtonStyle(
                            fill: AppPalette.surface,
                            lip: AppPalette.lipSoft,
                            textColor: AppPalette.inkPrimary,
                            border: AppPalette.borderSoft
                        )
                    )
                    .frame(maxWidth: app.questions.contains(where: { $0.answered && !($0.isCorrect ?? true) }) ? 118 : .infinity)
                }
            }
        }
        .padding(13)
        .background(
            RoundedRectangle(cornerRadius: 20, style: .continuous)
                .fill(AppPalette.surface)
                .overlay(
                    RoundedRectangle(cornerRadius: 20, style: .continuous)
                        .stroke(AppPalette.borderSoft, lineWidth: 1.2)
                )
        )
    }

    private func metricBox(value: String, label: String) -> some View {
        VStack(spacing: 2) {
            Text(value)
                .font(.system(size: 20, weight: .heavy, design: .rounded))
                .monospacedDigit()
                .foregroundStyle(AppPalette.inkPrimary)
            Text(label)
                .font(.system(size: 11, weight: .semibold))
                .foregroundStyle(AppPalette.inkSecondary)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 7)
    }

    private var roundsHeader: some View {
        let completedCount = (1...10).filter { r in
            let qs = app.questions.filter { $0.round == r }
            return !qs.isEmpty && qs.allSatisfy { $0.answered }
        }.count

        return HStack {
            Text(app.t("לוח 10 הסבבים", "10 daily rounds"))
                .font(.system(size: 16, weight: .heavy, design: .rounded))
                .foregroundStyle(AppPalette.inkPrimary)
            Spacer()
            Text("\(completedCount)/10 \(app.t("הושלמו", "completed"))")
                .font(.system(size: 13, weight: .semibold))
                .monospacedDigit()
                .foregroundStyle(AppPalette.inkSecondary)
        }
    }

    private var roundsGrid: some View {
        let nextActive = app.questions.first { !$0.answered }?.round

        return LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 7), count: 5), spacing: 7) {
            ForEach(1...10, id: \.self) { roundNum in
                let qs = app.questions.filter { $0.round == roundNum }
                let answered = qs.filter { $0.answered }.count
                let correct = qs.filter { $0.answered && ($0.isCorrect ?? false) }.count
                let completed = !qs.isEmpty && answered == qs.count
                let isCurrent = roundNum == nextActive
                let isLocked = roundNum > (nextActive ?? Int.max)

                Button {
                    Haptics.light()
                    app.startPlay(round: roundNum)
                } label: {
                    VStack(spacing: 3) {
                        HStack(spacing: 4) {
                            if isLocked {
                                Image(systemName: "lock.fill")
                                    .font(.system(size: 11, weight: .semibold))
                            }
                            Text("\(roundNum)")
                                .font(.system(size: 17, weight: .heavy, design: .rounded))
                                .monospacedDigit()
                        }
                        if answered > 0 {
                            Text(app.t("\(correct * 10) נק׳", "\(correct * 10) pts"))
                                .font(.system(size: 11, weight: .bold))
                                .monospacedDigit()
                                .lineLimit(1)
                                .minimumScaleFactor(0.8)
                            HStack(spacing: 1) {
                                ForEach(0..<10, id: \.self) { i in
                                    Capsule().fill(dotColor(i < qs.count ? qs[i] : nil))
                                        .frame(height: 4)
                                }
                            }
                        }
                    }
                    .foregroundStyle(isCurrent ? AppPalette.canvas : AppPalette.inkPrimary)
                    .padding(.horizontal, 5)
                    .frame(maxWidth: .infinity, minHeight: 56)
                    .background {
                        RoundedRectangle(cornerRadius: 12, style: .continuous)
                            .fill(isCurrent ? AppPalette.accentPrimary : isLocked ? AppPalette.subtle : AppPalette.surface)
                            .overlay {
                                RoundedRectangle(cornerRadius: 12, style: .continuous)
                                    .strokeBorder(completed ? AppPalette.correct : isCurrent ? AppPalette.accentPrimary : AppPalette.borderSoft, lineWidth: 1.3)
                            }
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(app.t("סבב \(roundNum)", "Round \(roundNum)"))
                .accessibilityValue(isLocked ? app.t("נעול", "Locked") : app.t(
                    "נענו \(answered) מתוך 10 שאלות, \(correct * 10) נקודות",
                    "\(answered) of 10 answered, \(correct * 10) points"))
                .disabled(isLocked)
            }
        }
    }

    private func dotColor(_ q: ClientQuestion?) -> Color {
        guard let q, q.answered else { return AppPalette.subtle }
        return (q.isCorrect ?? false) ? AppPalette.correct : AppPalette.wrong
    }
}

private struct DailyCountdown: View {
    @EnvironmentObject private var app: AppState
    @State private var msLeft: Int = 0
    @State private var timerTick = Timer.publish(every: 1, on: .main, in: .common).autoconnect()

    private func formatCountdown(_ ms: Int) -> String {
        let totalSec = max(0, ms / 1000)
        let h = totalSec / 3600
        let m = (totalSec % 3600) / 60
        let s = totalSec % 60
        return String(format: "%02d:%02d:%02d", h, m, s)
    }

    var body: some View {
        Text(formatCountdown(msLeft))
            .monospacedDigit()
            .environment(\.layoutDirection, .leftToRight)
        .onChange(of: app.midnight, initial: true) { _, _ in updateClock() }
        .onReceive(timerTick) { _ in updateClock() }
    }

    private func updateClock() {
        guard let midnight = app.midnight else { msLeft = 0; return }
        msLeft = max(0, Int(ceil(midnight.timeIntervalSinceNow * 1000)))
        if msLeft == 0 && !app.isLoading { Task { await app.loadAll() } }
    }

}
