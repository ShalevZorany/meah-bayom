import SwiftUI

enum MainTab: Int {
    case home = 0
    case leaderboard = 1
    case stats = 2
    case profile = 3
}

@MainActor
final class AppState: ObservableObject {
    @Published var user: UserProfile?
    @Published var progress: DailyProgress?
    @Published var questions: [ClientQuestion] = []
    @Published var isLoading = true
    @Published var errorMessage: String?

    @Published var selectedTab: MainTab = .home
    @Published var activePlayOrder: Int? = nil
    @Published var showAuthSheet = false
    @Published var showShareSheet = false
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
        isLoading = true
        errorMessage = nil
        do {
            async let meTask = APIClient.shared.getMe()
            async let gameTask = APIClient.shared.getTodayGame()
            let (meRes, gameRes) = try await (meTask, gameTask)
            self.user = meRes.user
            self.progress = gameRes.progress
            self.questions = gameRes.questions
        } catch {
            self.errorMessage = error.localizedDescription
        }
        isLoading = false
    }

    func startPlay(atOrder order: Int? = nil) {
        guard user != nil else {
            showAuthSheet = true
            return
        }
        let target = order ?? (questions.first(where: { !$0.answered })?.order ?? 1)
        activePlayOrder = target
        FirebaseService.shared.logEvent("game_start", parameters: ["start_order": target])
    }

    func startRound(_ round: Int) {
        guard user != nil else {
            showAuthSheet = true
            return
        }
        let start = (round - 1) * 10 + 1
        let end = round * 10
        let firstUnanswered = questions.first { $0.order >= start && $0.order <= end && !$0.answered }?.order
        startPlay(atOrder: firstUnanswered ?? start)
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
            questions[idx].explanationEn = res.explanationEn
            questions[idx].sourceNameEn = res.sourceNameEn
        }
        if var p = progress {
            p.answeredCount = res.progress.answeredCount
            p.correctCount = res.progress.correctCount
            p.score = res.progress.score
            p.currentStreak = res.progress.currentStreak
            p.bestStreak = res.progress.bestStreak
            p.completedAt = res.progress.completedAt
            progress = p
        }
    }
}
