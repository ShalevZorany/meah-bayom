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
                        heroCard(progress, size: min(210, max(132, viewport.size.height * 0.29)))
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
        return VStack(spacing: 8) {
            Text(app.t("השבוע שלך", "Your week"))
                .font(.footnote.weight(.bold))
                .foregroundStyle(AppPalette.inkSecondary)
            HStack(spacing: 4) {
                ForEach(0..<7, id: \.self) { i in
                    let key = formatter.string(from: calendar.date(byAdding: .day, value: i - today, to: date) ?? date)
                    let played = (progress.playedDates ?? []).contains(key) || (i == today && progress.answeredCount > 0)
                    Text(labels[i]).font(.footnote.bold())
                        .frame(width: 28, height: 28)
                        .foregroundStyle(played ? Color.white : AppPalette.inkPrimary)
                        .background(played ? AppPalette.correct : AppPalette.subtle, in: Circle())
                        .overlay(Circle().stroke(AppPalette.accentPrimary, lineWidth: i == today ? 2 : 0).padding(-2))
                        .frame(maxWidth: .infinity)
                        .accessibilityLabel(key + (played ? app.t(", שוחק", ", played") : ""))
                }
            }
            .frame(maxWidth: 340)
        }
        .padding(.horizontal, 12)
    }

    private var disclosure: some View {
        Text(app.t(
                "השאלות נכתבו בעזרת בינה מלאכותית ועשויות לכלול טעויות.",
                "The questions were written with the help of AI and may contain errors."
            ))
            .font(.caption)
            .foregroundStyle(AppPalette.inkSecondary)
            .multilineTextAlignment(.center)
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityIdentifier("question-ai-disclosure")
    }

    private func heroCard(_ progress: DailyProgress, size: CGFloat) -> some View {
        let started = progress.answeredCount > 0
        let finished = progress.answeredCount >= totalQuestions
        let next = app.questions.first(where: { !$0.answered })?.order ?? 1
        let usedHints = app.questions.filter { $0.hint != nil }.count
        let rank = DailyRank.forScore(progress.score, usedHints: usedHints, en: app.isEn)
        let title = finished ? rank.title :
            started ? app.t("ממשיכים מאיפה שעצרת", "Ready to continue?") :
            app.t("כמה תוציאו היום?", "How high can you score?")
        return VStack(spacing: 8) {
            HStack(spacing: 8) {
                Text(app.isEn ? (progress.englishDate ?? progress.hebrewDate) : progress.hebrewDate)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(AppPalette.inkSecondary)
                if progress.dayStreak > 0 {
                    Text(app.isEn ? "Streak \(progress.dayStreak)d" : (progress.dayStreak == 1 ? "רצף: יום 1" : "רצף \(progress.dayStreak) ימים"))
                        .font(.caption.weight(.heavy))
                        .foregroundStyle(AppPalette.accentWarm)
                        .padding(.horizontal, 9)
                        .padding(.vertical, 3)
                        .background(Capsule().fill(AppPalette.accentWarmSoft))
                }
            }
            DailyDial(questions: app.questions, total: totalQuestions, started: started, score: progress.score, isEn: app.isEn)
                .frame(width: size, height: size)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(started ? app.t("\(progress.score) נקודות מתוך 100", "\(progress.score) out of 100") : app.t("היעד הוא 100 נקודות", "Goal: 100 points"))
            Text(title).font(.title2.bold()).multilineTextAlignment(.center)
            Group {
                if finished {
                    Text(app.t("ענית נכון על \(progress.correctCount) מתוך \(totalQuestions) שאלות", "\(progress.correctCount) of \(totalQuestions) correct"))
                } else if started {
                    Text(app.t("שאלות שנענו \(progress.answeredCount)/\(totalQuestions)", "Questions answered \(progress.answeredCount)/\(totalQuestions)"))
                } else {
                    Text(app.t("20 שאלות · 2 רמזי 50:50", "20 questions · 2 × 50:50 hints"))
                }
            }.font(.subheadline.weight(.medium)).foregroundStyle(AppPalette.inkSecondary)
            if finished {
                LazyVGrid(columns: Array(repeating: GridItem(.fixed(18), spacing: 4), count: 5), spacing: 4) {
                    ForEach(0..<min(totalQuestions, app.questions.count), id: \.self) { i in
                        let q = app.questions[i]
                        RoundedRectangle(cornerRadius: 4, style: .continuous)
                            .fill(q.isCorrect == true ? (q.hint != nil ? AppPalette.accentWarm : AppPalette.correct) : AppPalette.wrong)
                            .frame(width: 18, height: 18)
                    }
                }
                .environment(\.layoutDirection, .leftToRight)
                .padding(.vertical, 2)
                .accessibilityHidden(true)
            }
            Button {
                Haptics.medium()
                if finished { app.showShareSheet = true } else { app.startPlay() }
            } label: {
                Label(finished ? app.t("שתף תוצאה", "Share result") :
                        started ? app.t("המשך משאלה \(next)", "Continue question \(next)") : app.t("מתחילים", "Let’s play"),
                      systemImage: finished ? "square.and.arrow.up" : "play.fill")
                    .font(.title3.bold()).foregroundStyle(.white)
                    .frame(maxWidth: 300, minHeight: 54)
                    .background(AppPalette.accentPrimary, in: Capsule())
            }.buttonStyle(.plain).padding(.top, 4)
            if finished {
                Button(app.t("סקירת כל התשובות", "Review all answers")) { app.startPlay() }
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(AppPalette.inkSecondary)
            }
            if started {
                MistakeReviewButton(questions: app.questions).environmentObject(app)
            }
            HStack {
                Text(app.t("משחק חדש בעוד", "Next game in"))
                DailyCountdown()
            }
            .font(.footnote).foregroundStyle(AppPalette.inkSecondary)
            .frame(height: finished ? nil : 0).opacity(finished ? 1 : 0).accessibilityHidden(!finished)
        }.frame(maxWidth: .infinity)
    }
}

private struct DailyDial: View {
    let questions: [ClientQuestion]
    let total: Int
    let started: Bool
    let score: Int
    let isEn: Bool

    private func color(_ i: Int) -> Color {
        if !started {
            let blend = (1 + sin(Double(i) * 2 * .pi / Double(total))) / 2
            return Color(red: (14 + 45 * blend) / 255, green: (107 + 57 * blend) / 255, blue: (168 + 48 * blend) / 255)
        }
        guard questions.indices.contains(i), questions[i].answered else { return AppPalette.borderSoft }
        guard questions[i].isCorrect == true else { return AppPalette.wrong }
        return questions[i].hint == nil ? AppPalette.correct : AppPalette.accentWarm
    }

    var body: some View {
        GeometryReader { geo in
            let size = geo.size.width
            ZStack {
                ForEach(0..<total, id: \.self) { i in
                    Capsule().fill(color(i))
                        .frame(width: size * 0.064, height: size * 0.15)
                        .offset(y: -size * 0.415)
                        .rotationEffect(.degrees(Double(i) * 360 / Double(total)))
                }
                VStack(spacing: 2) {
                    Text(started ? String(score) : "100")
                        .font(.system(size: size * 0.34, weight: .black, design: .rounded))
                        .tracking(-size * 0.015)
                    Text(started ? (isEn ? "out of 100" : "מתוך 100") : (isEn ? "daily goal" : "יעד יומי"))
                        .font(.system(size: max(11, size * 0.072), weight: .bold))
                        .foregroundStyle(AppPalette.inkSecondary)
                }
            }.frame(width: size, height: size)
        }.environment(\.layoutDirection, .leftToRight)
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
