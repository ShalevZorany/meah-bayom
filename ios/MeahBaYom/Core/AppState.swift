import SwiftUI

enum MainTab: Int {
    case home = 0
    case leaderboard = 1
    case stats = 2
    case profile = 3
}

@MainActor
final class AppState: ObservableObject {
    @Published var user: UserProfile? {
        didSet {
            FirebaseService.shared.identify(user)
            if oldValue?.id != user?.id {
                loadGeneration += 1
                isLoading = false
                clearBoard()
            }
        }
    }
    @Published private(set) var midnight: Date?
    private var loadGeneration = 0
    private var pendingRound: Int?

    private func clearBoard() {
        progress = nil
        midnight = nil
        questions = []
        activePlayOrder = nil
    }

    @Published var progress: DailyProgress?
    @Published var questions: [ClientQuestion] = []
    @Published var isLoading = true
    @Published var errorMessage: String?

    @Published var selectedTab: MainTab = .home
    @Published var activePlayOrder: Int? = nil {
        didSet { if oldValue != nil && activePlayOrder == nil { FirebaseService.shared.play(nil) } }
    }
    @Published var showAuthSheet = false
    @Published var showShareSheet = false
    @Published var pendingChallenge = false
    @Published var infoSheetTab: InfoTab? = nil

    @AppStorage("mb_color_scheme") var themePreference: String = "system"
    // Default is ALWAYS Hebrew, independent of device language.
    @AppStorage("mb_lang") var lang: String = "he"

    var isEn: Bool { lang == "en" }
    var layoutDirection: LayoutDirection { isEn ? .leftToRight : .rightToLeft }

    /// Inline bilingual string: Hebrew is the default.
    func t(_ he: String, _ en: String) -> String { isEn ? en : he }

    func setLanguage(_ code: String) {
        guard code == "he" || code == "en", code != lang else { return }
        Haptics.light()
        lang = code
        objectWillChange.send()
        FirebaseService.shared.logEvent("language_changed", parameters: ["language": code])
    }

    func toggleLanguage() { setLanguage(isEn ? "he" : "en") }

    var preferredColorScheme: ColorScheme? {
        switch themePreference {
        case "light": return .light
        case "dark": return .dark
        default: return nil
        }
    }

    func toggleTheme() {
        Haptics.light()
        if themePreference == "dark" {
            themePreference = "light"
        } else {
            themePreference = "dark"
        }
    }

    func loadAll() async {
        loadGeneration += 1
        let generation = loadGeneration
        isLoading = true
        errorMessage = nil
        if let midnight, midnight <= Date() { clearBoard() }
        do {
            async let meTask = APIClient.shared.getMe()
            async let gameTask = APIClient.shared.getTodayGame()
            let (meRes, gameRes) = try await (meTask, gameTask)
            guard generation == loadGeneration else { return }
            let board = gameRes.questions
            let p = gameRes.progress
            guard gameRes.playerId == nil || gameRes.playerId == meRes.user?.id,
                  board.count == GameRules.dailyQuestionCount,
                  Set(board.map(\.id)).count == board.count,
                  board.enumerated().allSatisfy({ i, q in
                      q.order == i + 1 && q.round == i / GameRules.questionsPerRound + 1 &&
                      q.options.count == 4 && !q.prompt.isEmpty && !q.options.contains(where: \.isEmpty)
                  }),
                  board.filter(\.answered).count == p.answeredCount,
                  board.filter({ $0.isCorrect == true }).count == p.correctCount,
                  p.score == board.reduce(0, { $0 + ($1.isCorrect == true ? ($1.hint == nil ? 5 : 3) : 0) }), (1...90_000_000).contains(p.msUntilMidnight)
            else { throw URLError(.cannotParseResponse) }
            if p.gameDate != progress?.gameDate { activePlayOrder = nil }
            let hydrated: (progress: DailyProgress, questions: [ClientQuestion])
            if meRes.user == nil {
                let savedGuest = GuestDailyStore.load(gameDate: p.gameDate)
                hydrated = GuestDailyStore.merge(playerId: nil, progress: p, questions: board, state: savedGuest)
            } else {
                hydrated = (p, board)
            }
            user = meRes.user
            midnight = Date().addingTimeInterval(Double(hydrated.progress.msUntilMidnight) / 1000)
            progress = hydrated.progress
            questions = hydrated.questions
            Task { await NotificationManager.syncReminders(playedToday: hydrated.progress.answeredCount > 0) }
        } catch {
            guard generation == loadGeneration else { return }
            errorMessage = t("לא הצלחנו לטעון את שאלות היום. בדקו את החיבור ונסו שוב.",
                             "Could not load today's questions. Check your connection and retry.")
        }
        isLoading = false
    }

    func resumeAfterAuth() {
        defer { pendingRound = nil }
        guard user != nil, progress != nil, let pendingRound else { return }
        startPlay(round: pendingRound == 0 ? nil : pendingRound)
    }

    func startPlay(round: Int? = nil) {
        guard !isLoading, progress != nil else { return }
        guard let target = DailyPlay.start(questions, round: round) else { return }
        activePlayOrder = target.order
        FirebaseService.shared.play("daily")
    }

    func recordGuestHint(order: Int, visible: [Int]) {
        guard user == nil, let date = progress?.gameDate,
              let idx = questions.firstIndex(where: { $0.order == order }) else { return }
        let q = questions[idx]
        GuestDailyStore.saveHint(gameDate: date, order: order, questionId: q.id, visible: visible)
        questions[idx].hint = "half"
    }

    func recordGuestAnswer(order: Int, res: GuestCheckResponse) {
        guard user == nil, let date = progress?.gameDate,
              let idx = questions.firstIndex(where: { $0.order == order }) else { return }
        let q = questions[idx]
        let effectiveHint = res.hint ?? q.hint
        questions[idx].answered = true
        questions[idx].hint = effectiveHint
        questions[idx].selectedIndex = res.selectedIndex
        questions[idx].isCorrect = res.isCorrect
        questions[idx].timedOut = res.timedOut
        questions[idx].correctIndex = res.correctIndex
        questions[idx].explanation = res.explanation
        questions[idx].sourceName = res.sourceName
        questions[idx].explanationEn = res.explanationEn
        questions[idx].sourceNameEn = res.sourceNameEn

        GuestDailyStore.saveAnswer(
            gameDate: date,
            order: order,
            answer: GuestAnswerRecord(
                questionId: q.id,
                version: q.version,
                selectedIndex: res.timedOut == true ? nil : res.selectedIndex,
                timedOut: res.timedOut == true,
                isCorrect: res.isCorrect,
                correctIndex: res.correctIndex,
                explanation: res.explanation,
                sourceName: res.sourceName,
                explanationEn: res.explanationEn,
                sourceNameEn: res.sourceNameEn,
                hint: effectiveHint
            ),
            totalQuestions: questions.count
        )

        if var p = progress {
            p.answeredCount = questions.filter(\.answered).count
            p.correctCount = questions.filter { $0.answered && $0.isCorrect == true }.count
            if res.isCorrect { p.currentStreak += 1 } else { p.currentStreak = 0 }
            p.bestStreak = max(p.bestStreak, p.currentStreak)
            p.score = questions.reduce(0) { $0 + ($1.isCorrect == true ? ($1.hint == "half" ? 3 : 5) : 0) }
            if p.answeredCount >= questions.count && p.completedAt == nil {
                p.completedAt = ISO8601DateFormatter().string(from: Date())
            }
            progress = p
            Task { await NotificationManager.syncReminders(playedToday: true) }
        }
    }

    func pendingGuestClaimPayload() -> (gameDate: String, answers: [[String: Any]])? {
        guard user == nil, let date = progress?.gameDate else { return nil }
        let answered = questions.filter(\.answered)
        guard !answered.isEmpty else { return nil }
        let payload: [[String: Any]] = answered.map { q in
            var item: [String: Any] = [
                "questionOrder": q.order,
                "questionId": q.id,
                "timedOut": q.timedOut == true,
            ]
            if let sel = q.selectedIndex { item["selectedIndex"] = sel }
            if let hint = q.hint { item["hint"] = hint }
            return item
        }
        return (date, payload)
    }

    func applyAnswerResult(_ res: SubmitAnswerResponse) {
        if let idx = questions.firstIndex(where: { $0.order == res.questionOrder }) {
            questions[idx].answered = true
            questions[idx].selectedIndex = res.selectedIndex
            questions[idx].isCorrect = res.isCorrect
            questions[idx].timedOut = res.timedOut
            questions[idx].correctIndex = res.correctIndex
            questions[idx].explanation = res.explanation
            questions[idx].sourceName = res.sourceName
            questions[idx].sourceUrl = res.sourceUrl
            questions[idx].explanationEn = res.explanationEn
            questions[idx].sourceNameEn = res.sourceNameEn
        }
        if var p = progress {
            p.dayStreak = res.progress.dayStreak ?? p.dayStreak
            p.longestDayStreak = res.progress.longestDayStreak ?? p.longestDayStreak
            p.answeredCount = res.progress.answeredCount
            p.correctCount = res.progress.correctCount
            p.score = res.progress.score
            p.currentStreak = res.progress.currentStreak
            p.bestStreak = res.progress.bestStreak
            p.completedAt = res.progress.completedAt
            progress = p
            Task { await NotificationManager.syncReminders(playedToday: true) }
        }
    }
}
