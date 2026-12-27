import Combine
import SwiftUI

struct HomeView: View {
    @EnvironmentObject private var app: AppState

    private var totalQuestions: Int {
        max(app.questions.count, GameRules.dailyQuestionCount)
    }

    var body: some View {
        VStack(spacing: 10) {
            if let progress = app.progress {
                GeometryReader { viewport in
                ScrollView {
                    VStack(spacing: 10) {
                        heroCard(progress)
                        Spacer(minLength: 0)
                        LiveView()
                        Spacer(minLength: 0)
                        week(progress)
                        Spacer(minLength: 0)
                        disclosure.padding(.vertical, 5)
                    }
                    .padding(.bottom, 10)
                    .frame(minHeight: viewport.size.height)
                }
                }
                .scrollBounceBehavior(.basedOnSize)
                .disabled(app.isLoading)
            } else if app.isLoading {
                Spacer()
                ProgressView(app.t("טוען את 20 השאלות של היום...", "Loading today's 20 questions..."))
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

    private func week(_ progress: DailyProgress) -> some View {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = TimeZone(identifier: "Asia/Jerusalem")
        formatter.dateFormat = "yyyy-MM-dd"
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = formatter.timeZone
        let date = formatter.date(from: progress.gameDate) ?? Date()
        let today = calendar.component(.weekday, from: date) - 1
        let labels = app.isEn ? ["Su","Mo","Tu","We","Th","Fr","Sa"] : ["א","ב","ג","ד","ה","ו","ש"]
        return VStack(spacing: 10) {
            Text(app.t("השבוע שלך", "Your week")).font(.headline)
            HStack(spacing: 2) {
                ForEach(0..<7, id: \.self) { i in
                    let key = formatter.string(from: calendar.date(byAdding: .day, value: i - today, to: date) ?? date)
                    let played = (progress.playedDates ?? []).contains(key) || (i == today && progress.answeredCount > 0)
                    Text(labels[i]).font(.subheadline.bold())
                        .frame(width: 30, height: 30)
                        .foregroundStyle(played ? Color.white : Color.primary)
                        .background(played ? Color(red: 0.02, green: 0.43, blue: 0.36) : AppPalette.subtle, in: Circle())
                        .overlay(Circle().stroke(AppPalette.accentPrimary, lineWidth: i == today ? 2 : 0).padding(-3))
                        .frame(maxWidth: .infinity)
                        .accessibilityLabel(key + (played ? app.t(", שוחק", ", played") : ""))
                }
            }
            Text(app.t("משחק חדש נפתח בחצות שעון ישראל", "New game at midnight in Israel")).font(.subheadline)
        }
        .padding(14)
        .background(AppPalette.subtle, in: RoundedRectangle(cornerRadius: 18))
    }

    private var disclosure: some View {
        Text(app.t(
                "השאלות נכתבו בעזרת בינה מלאכותית ועשויות לכלול טעויות.",
                "The questions were written with the help of AI and may contain errors."
            ))
            .font(.subheadline)
            .foregroundStyle(.primary)
            .multilineTextAlignment(.center)
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityIdentifier("question-ai-disclosure")
    }

    private func heroCard(_ progress: DailyProgress) -> some View {
        let pct = min(1.0, Double(progress.answeredCount) / Double(totalQuestions))
        let resumeOrder = app.questions.first(where: { !$0.answered })?.order ?? 1
        let isFinished = progress.answeredCount >= totalQuestions

        return VStack(spacing: 10) {
            Text(app.t("המשחק היומי", "Daily game")).font(.headline)
            Text(app.t("20 שאלות, עד 100 נקודות, 4 רמזים", "20 questions, up to 100 points, 4 hints")).font(.subheadline)
            Text(
                isFinished
                    ? app.t("סיימת היום · \(progress.score)/100 נקודות · רצף \(progress.dayStreak) ימים", "Finished today · \(progress.score)/100 pts · Streak \(progress.dayStreak)")
                    : progress.answeredCount > 0
                        ? app.t("באמצע משחק · \(progress.answeredCount)/\(totalQuestions)", "In progress · \(progress.answeredCount)/\(totalQuestions)")
                        : app.t("עוד לא שיחקת היום", "You have not played today yet")
            )
            .font(.system(size: 13, weight: .bold))
            .foregroundStyle(AppPalette.accentPrimary)
            if progress.dayStreak == 0 && (progress.longestDayStreak ?? 0) > 0 {
                Text(app.t("הזדמנות מעולה להתחיל רצף חדש היום.", "Great moment to start a new streak today."))
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(AppPalette.accentWarm)
            }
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

            if progress.answeredCount > 0 {
                GeometryReader { geo in
                    ZStack(alignment: .leading) {
                        Capsule().fill(AppPalette.subtle)
                        Capsule()
                            .fill(isFinished ? AppPalette.correct : AppPalette.accentPrimary)
                            .frame(width: geo.size.width * pct)
                    }
                }
                .frame(height: 8)
            }

            Button {
                Haptics.medium()
                app.startPlay()
            } label: {
                Label(
                    app.user == nil
                        ? app.t("התחל את 20 השאלות של היום", "Start Today's 20 Questions")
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

            if isFinished {
                HStack(spacing: 8) {
                    MistakeReviewButton(questions: app.questions).environmentObject(app)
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
