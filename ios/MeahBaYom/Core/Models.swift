import Foundation

enum GameRules {
    static let dailyQuestionCount = 100
    static let questionsPerRound = 10
    static let maxScore = dailyQuestionCount * 10
}

struct UserProfile: Codable, Equatable {
    let id: String
    var nickname: String
    var avatarId: String
    let createdAt: String
    var hasGoogle: Bool?
    var measurementExcluded: Bool?
    var authProvider: String?
}

struct ClientQuestion: Codable, Identifiable, Equatable {
    let version: String?
    let order: Int
    let round: Int
    let id: String
    let categoryId: String
    let difficulty: String
    let prompt: String
    let options: [String]
    let visualType: String?
    let visualPayload: String?
    let promptEn: String?
    let optionsEn: [String]?

    var answered: Bool
    var selectedIndex: Int?
    var isCorrect: Bool?
    var timedOut: Bool?
    var correctIndex: Int?
    var explanation: String?
    var sourceName: String?
    var sourceUrl: URL?
    var explanationEn: String?
    var sourceNameEn: String?

    func displayPrompt(_ en: Bool) -> String {
        en ? (promptEn ?? prompt) : prompt
    }
    func displayOptions(_ en: Bool) -> [String] {
        if en, let o = optionsEn, o.count == 4, o.allSatisfy({ !$0.isEmpty }) { return o }
        return options
    }
    func displayExplanation(_ en: Bool) -> String? {
        en ? (explanationEn ?? explanation) : explanation
    }
    func displaySource(_ en: Bool) -> String? {
        en ? (sourceNameEn ?? sourceName) : sourceName
    }
}

struct DailyProgress: Codable, Equatable {
    let gameDate: String
    let hebrewDate: String
    let englishDate: String?
    var answeredCount: Int
    var correctCount: Int
    var score: Int
    var currentStreak: Int
    var bestStreak: Int
    var dayStreak: Int
    var completedAt: String?
    var msUntilMidnight: Int
}

struct TodayGameResponse: Codable {
    let playerId: String?
    let progress: DailyProgress
    let questions: [ClientQuestion]
}

struct MeResponse: Codable {
    let user: UserProfile?
}

struct RegisterResponse: Codable {
    let sessionToken: String?
    let user: UserProfile
    let recoveryCode: String
}

struct AuthSessionResponse: Codable {
    let sessionToken: String?
    let user: UserProfile
    let isNewUser: Bool?
}

struct LinkResponse: Codable {
    let ok: Bool
    let user: UserProfile
}

struct RotateRecoveryResponse: Codable {
    let recoveryCode: String
}

struct SubmitAnswerResponse: Codable {
    let alreadyAnswered: Bool
    let questionOrder: Int
    let selectedIndex: Int?
    let isCorrect: Bool
    let timedOut: Bool?
    let correctIndex: Int
    let explanation: String
    let sourceName: String
    let sourceUrl: URL?
    let explanationEn: String?
    let sourceNameEn: String?
    let pointsEarned: Int
    let progress: ProgressPatch

    struct ProgressPatch: Codable {
        let dayStreak: Int?
        let answeredCount: Int
        let correctCount: Int
        let score: Int
        let currentStreak: Int
        let bestStreak: Int
        let completedAt: String?
    }
}

struct LeaderboardEntry: Codable, Identifiable {
    let rank: Int
    let userId: String
    let nickname: String
    let avatarId: String
    let score: Int
    let correctCount: Int
    let answeredCount: Int
    let bestStreak: Int
    let isCurrentUser: Bool

    var id: String { userId }
}

struct LeaderboardResponse: Codable {
    let period: String
    let gameDate: String
    let entries: [LeaderboardEntry]
}

struct AchievementItem: Codable, Identifiable {
    let id: String
    let title: String
    let description: String
    let unlocked: Bool
    let progressText: String?
}

struct CategoryStatItem: Codable, Identifiable {
    let categoryId: String
    let nameHe: String
    let nameEn: String?
    let answered: Int
    let correct: Int
    let accuracy: Int

    var id: String { categoryId }
}

struct RecentDayItem: Codable, Identifiable {
    let gameDate: String
    let score: Int
    let correctCount: Int
    let answeredCount: Int

    var id: String { gameDate }
}

struct UserStats: Codable {
    let totalDaysPlayed: Int
    let totalAnswered: Int
    let totalCorrect: Int
    let overallAccuracy: Int
    let bestDailyScore: Int
    let averageDailyScore: Int
    let bestAnswerStreak: Int
    let currentDayStreak: Int
    let longestDayStreak: Int
    let perfectDays: Int
    let categoryStats: [CategoryStatItem]
    let recentDays: [RecentDayItem]
    let achievements: [AchievementItem]
}

struct CategoryInfo {
    let id: String
    let nameHe: String
    var nameEn: String = ""
    let hex: String
    let sfSymbol: String

    func name(_ en: Bool) -> String { en && !nameEn.isEmpty ? nameEn : nameHe }

    static let all: [String: CategoryInfo] = [
        "general": CategoryInfo(id: "general", nameHe: "ידע כללי", nameEn: "General Knowledge", hex: "#0E6BA8", sfSymbol: "safari"),
        "health": CategoryInfo(id: "health", nameHe: "בריאות ורפואה", nameEn: "Health & Medicine", hex: "#B83358", sfSymbol: "heart.text.square"),
        "science": CategoryInfo(id: "science", nameHe: "מדע וחלל", nameEn: "Science & Space", hex: "#1D7A6E", sfSymbol: "atom"),
        "geography": CategoryInfo(id: "geography", nameHe: "גאוגרפיה", nameEn: "Geography", hex: "#2A7F62", sfSymbol: "globe.europe.africa"),
        "tech": CategoryInfo(id: "tech", nameHe: "טכנולוגיה ומחשבים", nameEn: "Tech & Computing", hex: "#2C5282", sfSymbol: "cpu"),
        "cinema": CategoryInfo(id: "cinema", nameHe: "קולנוע וטלוויזיה", nameEn: "Film & TV", hex: "#B84A39", sfSymbol: "film"),
        "music": CategoryInfo(id: "music", nameHe: "מוזיקה", nameEn: "Music", hex: "#8E4A87", sfSymbol: "music.note"),
        "sports": CategoryInfo(id: "sports", nameHe: "ספורט", nameEn: "Sports", hex: "#C46D1B", sfSymbol: "trophy"),
        "nature": CategoryInfo(id: "nature", nameHe: "בעלי חיים וטבע", nameEn: "Animals & Nature", hex: "#4F772D", sfSymbol: "leaf"),
        "food": CategoryInfo(id: "food", nameHe: "אוכל ומטבחים", nameEn: "Food & Cuisine", hex: "#B55D28", sfSymbol: "fork.knife"),
        "hebrew": CategoryInfo(id: "hebrew", nameHe: "עברית ושפה", nameEn: "Hebrew & Language", hex: "#5B5F97", sfSymbol: "book"),
        "israel_culture": CategoryInfo(id: "israel_culture", nameHe: "תרבות ובידור ישראלי", nameEn: "Israeli Culture", hex: "#0B7285", sfSymbol: "star"),
        "history": CategoryInfo(id: "history", nameHe: "היסטוריה", nameEn: "History", hex: "#7F5539", sfSymbol: "scroll"),
        "politics": CategoryInfo(id: "politics", nameHe: "פוליטיקה", nameEn: "Politics", hex: "#4A5568", sfSymbol: "building.columns"),
    ]

    static func difficultyLabel(_ diff: String, en: Bool) -> String {
        if en {
            switch diff {
            case "easy": return "Easy"
            case "hard": return "Hard"
            default: return "Medium"
            }
        }
        return difficultyHebrew(diff)
    }

    static func difficultyHebrew(_ diff: String) -> String {
        switch diff {
        case "easy": return "קל"
        case "hard": return "קשה"
        default: return "בינוני"
        }
    }
}

struct AvatarChoice: Identifiable {
    let id: String
    let label: String
    let symbol: String
    let bgHex: String

    private static let enLabels = ["owl":"Wise Owl","fox":"Desert Fox","turtle":"Sea Turtle","cat":"Street Cat","hoopoe":"Hoopoe","flamingo":"Flamingo","hedgehog":"Hedgehog","dolphin":"Dolphin"]
    func name(_ en: Bool) -> String { en ? (Self.enLabels[id] ?? label) : label }

    static let all: [AvatarChoice] = [
        AvatarChoice(id: "owl", label: "ינשוף חכם", symbol: "bird.fill", bgHex: "#E3EEF7"),
        AvatarChoice(id: "fox", label: "שועל מדבר", symbol: "pawprint.fill", bgHex: "#FCEAD9"),
        AvatarChoice(id: "turtle", label: "צב ים", symbol: "tortoise.fill", bgHex: "#E1F3EB"),
        AvatarChoice(id: "cat", label: "חתול רחוב", symbol: "cat.fill", bgHex: "#EFEAF8"),
        AvatarChoice(id: "hoopoe", label: "דוכיפת", symbol: "crown.fill", bgHex: "#FBF0D9"),
        AvatarChoice(id: "flamingo", label: "פלמינגו", symbol: "sparkles", bgHex: "#FCE5EB"),
        AvatarChoice(id: "hedgehog", label: "קיפוד", symbol: "leaf.fill", bgHex: "#EFEBE2"),
        AvatarChoice(id: "dolphin", label: "דולפין", symbol: "fish.fill", bgHex: "#DFF1F7"),
    ]
}

enum SocialNetwork: String, CaseIterable, Identifiable {
    case whatsapp, telegram, x, instagram, facebook, threads
    var id: String { rawValue }

    var label: String {
        switch self {
        case .whatsapp: return "וואטסאפ"
        case .telegram: return "טלגרם"
        case .x: return "X / טוויטר"
        case .instagram: return "אינסטגרם"
        case .facebook: return "פייסבוק"
        case .threads: return "ת׳רדס"
        }
    }

    func buildCopyEn(progress: DailyProgress, questions: [ClientQuestion]) -> String {
        let appUrl = "https://meah-bayom.connection-lab-il.workers.dev"
        let name = "100 a Day"
        let displayDate = formatIsraelShortDate(progress.gameDate)
        let accuracy = progress.answeredCount > 0 ? Int(round(Double(progress.correctCount) / Double(progress.answeredCount) * 100.0)) : 0
        var bars: [String] = []
        for r in 1...10 {
            let qs = questions.filter { $0.round == r }
            let ans = qs.filter { $0.answered }.count
            guard ans > 0 else { continue }
            let cor = qs.filter { $0.answered && ($0.isCorrect ?? false) }.count
            let filled = Int(round(Double(cor) / 10.0 * 5.0))
            bars.append("Round \(r): " + String(repeating: "■", count: filled) + String(repeating: "□", count: max(0, 5 - filled)) + " (\(cor)/\(ans))")
        }
        let roundBars = bars.joined(separator: "\n")
        switch self {
        case .whatsapp:
            return ["*\(name)* - \(displayDate)", "I scored *\(progress.score) / 1,000 pts* (\(progress.correctCount)/\(progress.answeredCount) correct, best streak \(progress.bestStreak)).", roundBars.isEmpty ? nil : "\n\(roundBars)", "\nThink you can beat my score today?\n\(appUrl)"].compactMap { $0 }.joined(separator: "\n")
        case .telegram:
            return ["\(name) | Today's Results (\(displayDate))", "Score: \(progress.score) / 1,000 (\(accuracy)% accuracy)", "Answered: \(progress.answeredCount)/100 | Best streak: \(progress.bestStreak)", roundBars.isEmpty ? nil : "\nRound breakdown:\n\(roundBars)", "\nPlay today's game: \(appUrl)"].compactMap { $0 }.joined(separator: "\n")
        case .x:
            return "Finished today's \(name) trivia challenge: \(progress.score)/1,000 pts (\(progress.correctCount)/\(progress.answeredCount) correct, best streak \(progress.bestStreak)).\nCan you top that? \(appUrl)\n#100aDay #DailyTrivia"
        case .instagram:
            return "My score today on \(name): \(progress.score) / 1,000!\n\(progress.correctCount) correct out of \(progress.answeredCount) with a best streak of \(progress.bestStreak).\n100 fresh trivia questions every midnight - try to beat my score:\n\(appUrl)\n#100aDay #DailyTrivia"
        case .facebook:
            return "Played \(name) today and scored \(progress.score) out of 1,000 pts (\(accuracy)% accuracy, best streak \(progress.bestStreak)).\n\n100 fresh daily trivia questions every midnight across 10 quick rounds.\n\nGive it a try and share your score:\n\(appUrl)"
        case .threads:
            return "Daily trivia on \(name): \(progress.score)/1,000 pts (\(progress.correctCount)/\(progress.answeredCount) correct, best streak \(progress.bestStreak)).\nAnyone beating this score today?\n\(appUrl)"
        }
    }

    func buildCopy(progress: DailyProgress, questions: [ClientQuestion], en: Bool = false) -> String {
        if en { return buildCopyEn(progress: progress, questions: questions) }
        let appUrl = "https://meah-bayom.connection-lab-il.workers.dev"
        let displayDate = formatIsraelShortDate(progress.gameDate)
        let accuracy = progress.answeredCount > 0 ? Int(round(Double(progress.correctCount) / Double(progress.answeredCount) * 100.0)) : 0

        var bars: [String] = []
        for r in 1...10 {
            let qs = questions.filter { $0.round == r }
            let ans = qs.filter { $0.answered }.count
            guard ans > 0 else { continue }
            let cor = qs.filter { $0.answered && ($0.isCorrect ?? false) }.count
            let filled = Int(round(Double(cor) / 10.0 * 5.0))
            let bar = String(repeating: "■", count: filled) + String(repeating: "□", count: max(0, 5 - filled))
            bars.append("סבב \(r): \(bar) (\(cor)/\(ans))")
        }
        let roundBars = bars.joined(separator: "\n")

        switch self {
        case .whatsapp:
            return [
                "*מאה ביום* - \(displayDate)",
                "הגעתי ל-*\(progress.score) נקודות* מתוך 1,000 (\(progress.correctCount)/\(progress.answeredCount) נכונות, רצף שיא \(progress.bestStreak)).",
                roundBars.isEmpty ? nil : "\n\(roundBars)",
                "\nנראה אם תעקפו אותי היום:\n\(appUrl)"
            ].compactMap { $0 }.joined(separator: "\n")
        case .telegram:
            return [
                "מאה ביום | תוצאות היום (\(displayDate))",
                "ניקוד: \(progress.score) / 1,000 (\(accuracy)% דיוק)",
                "שאלות שנענו: \(progress.answeredCount)/100 | רצף שיא: \(progress.bestStreak)",
                roundBars.isEmpty ? nil : "\nפירוט סבבים:\n\(roundBars)",
                "\nלמשחק היומי: \(appUrl)"
            ].compactMap { $0 }.joined(separator: "\n")
        case .x:
            return "סיימתי את משחק היום ב-מאה ביום: \(progress.score) מתוך 1,000 נקודות (\(progress.correctCount)/\(progress.answeredCount) נכונות, רצף שיא \(progress.bestStreak)).\nחושבים שתוציאו יותר? \(appUrl)\n#מאה_ביום #טריוויה"
        case .instagram:
            return "הציון שלי היום ב-מאה ביום: \(progress.score) מתוך 1,000!\n\(progress.correctCount) תשובות נכונות מתוך \(progress.answeredCount) ורצף שיא של \(progress.bestStreak).\n100 שאלות טריוויה חדשות בכל חצות - תנסו לעקוף אותי:\n\(appUrl)\n#מאהביום #טריוויהיומית"
        case .facebook:
            return "שיחקתי היום ב-מאה ביום והגעתי ל-\(progress.score) נקודות מתוך 1,000 (\(accuracy)% דיוק, רצף שיא \(progress.bestStreak)).\n\nהמשחק כולל 100 שאלות טריוויה חדשות בעברית בכל יום בחצות, בחלוקה ל-10 סבבים קצרים.\n\nמוזמנים לנסות ולשתף בתגובות כמה הוצאתם:\n\(appUrl)"
        case .threads:
            return "משחק הטריוויה היומי ב-מאה ביום: \(progress.score)/1,000 נקודות (\(progress.correctCount)/\(progress.answeredCount) נכונות, רצף שיא \(progress.bestStreak)).\nמישהו כאן עוקף את התוצאה הזו היום?\n\(appUrl)"
        }
    }
}

// The same navigation rules apply when a player jumps over a question or starts a later round.
enum DailyPlay {
    static func start(_ questions: [ClientQuestion], round: Int? = nil) -> ClientQuestion? {
        let firstOpen = questions.first { !$0.answered }
        if let round, round < (firstOpen?.round ?? Int.max) {
            return questions.first { $0.round == round }
        }
        return firstOpen ?? questions.first
    }

    static func next(_ questions: [ClientQuestion], after q: ClientQuestion, justAnswered: Bool) -> ClientQuestion? {
        let round = questions.filter { $0.round == q.round }
        let open = round.filter { !$0.answered }
        if !open.isEmpty { return open.first { $0.order > q.order } ?? open.first }
        return justAnswered ? nil : round.first { $0.order > q.order }
    }

    static func nextRound(_ questions: [ClientQuestion], after round: Int) -> ClientQuestion? {
        if let firstOpen = questions.first(where: { !$0.answered }) {
            return firstOpen.round == round ? nil : firstOpen
        }
        return questions.first { $0.round > round }
    }

    static func missed(_ questions: [ClientQuestion]) -> [ClientQuestion] {
        questions.filter { q in
            guard q.answered, q.isCorrect == false, let correct = q.correctIndex,
                  q.options.indices.contains(correct) else { return false }
            return q.timedOut == true || q.selectedIndex.map(q.options.indices.contains) == true
        }
    }
}

struct QuestionTurn: Codable {
    static let limit: TimeInterval = 60
    static let timeout = -1
    var deadline: Date?
    var remaining = limit
    var choice: Int?

    mutating func resume(now: Date) {
        guard choice == nil else { return }
        deadline = min(deadline ?? now.addingTimeInterval(max(0, remaining)), now.addingTimeInterval(Self.limit))
    }

    func seconds(at now: Date) -> Int {
        Int(ceil(min(Self.limit, max(0, deadline?.timeIntervalSince(now) ?? remaining))))
    }

    mutating func pause(now: Date) {
        guard let deadline, choice == nil else { return }
        remaining = min(Self.limit, max(0, deadline.timeIntervalSince(now)))
        self.deadline = nil
    }

    mutating func select(_ index: Int, now: Date) {
        guard choice == nil, (Self.timeout...3).contains(index) else { return }
        choice = seconds(at: now) == 0 ? Self.timeout : index
    }
}

struct DailyTurns: Codable {
    var owner: String
    var date: String
    var turns: [String: QuestionTurn] = [:]

    static func load(owner: String, date: String) -> Self {
        if let data = UserDefaults.standard.data(forKey: "dailyTurns"),
           let saved = try? JSONDecoder().decode(Self.self, from: data),
           saved.owner == owner, saved.date == date { return saved }
        return Self(owner: owner, date: date)
    }

    mutating func store(_ turn: QuestionTurn?, key: String) {
        turns[key] = turn
        if let data = try? JSONEncoder().encode(self) {
            UserDefaults.standard.set(data, forKey: "dailyTurns")
        }
    }
}
