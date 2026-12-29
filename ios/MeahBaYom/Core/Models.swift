import Foundation

enum GameRules {
    static let dailyQuestionCount = 20
    static let questionsPerRound = dailyQuestionCount
    static let maxScore = dailyQuestionCount * 5
    static let hints = 2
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

    var hint: String?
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
    var playedDates: [String]? = nil
    var dayStreak: Int
    var longestDayStreak: Int?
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
        let longestDayStreak: Int?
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

    static let shareURL = "https://meah-bayom.connection-lab-il.workers.dev/?src=share"

    func channelURL(text: String, url: String = SocialNetwork.shareURL) -> URL? {
        let enc = CharacterSet.urlQueryAllowed.subtracting(CharacterSet(charactersIn: "&+=?#"))
        let encodedText = text.addingPercentEncoding(withAllowedCharacters: enc) ?? ""
        let encodedUrl = url.addingPercentEncoding(withAllowedCharacters: enc) ?? ""
        switch self {
        case .whatsapp:
            return URL(string: "https://wa.me/?text=\(encodedText)")
        case .telegram:
            let stripped = text.replacingOccurrences(of: url, with: "").trimmingCharacters(in: .whitespacesAndNewlines)
            let encodedStripped = stripped.addingPercentEncoding(withAllowedCharacters: enc) ?? ""
            return URL(string: "https://t.me/share/url?url=\(encodedUrl)&text=\(encodedStripped)")
        case .x:
            return URL(string: "https://twitter.com/intent/tweet?text=\(encodedText)")
        case .facebook:
            return URL(string: "https://www.facebook.com/sharer/sharer.php?u=\(encodedUrl)&quote=\(encodedText)")
        default:
            return nil
        }
    }

    func buildCopy(progress: DailyProgress, questions: [ClientQuestion], en: Bool = false) -> String {
        let symbols = questions.map { q in
            !q.answered ? "⬜" : q.isCorrect != true ? "🟥" : q.hint == nil ? "🟩" : "🟨"
        }
        let rows = stride(from: 0, to: symbols.count, by: 5).map {
            symbols[$0..<min($0 + 5, symbols.count)].joined()
        }
        let used = questions.filter { $0.hint != nil }.count
        let title = (en ? "100 a Day" : "מאה ביום") + " | " + formatIsraelShortDate(progress.gameDate)
        let score = en ? "\(progress.score)/100 pts | \(progress.correctCount)/20 correct | \(used) hints"
                       : "\(progress.score)/100 נקודות | \(progress.correctCount)/20 נכונות | \(used) רמזים"
        let cta = en ? "Who can beat me?" : "מי מנצח אותי?"
        return ([title] + rows + [score, cta, Self.shareURL]).joined(separator: "\n")
    }
}

struct PercentileResponse: Decodable {
    struct Info: Decodable {
        let beatenPercent: Int
        let totalPlayers: Int
    }
    let percentile: Info?
    let totalPlayers: Int
    let minSample: Int
}

struct GuestHintResponse: Decodable {
    let visible: [Int]
    let hintsLeft: Int?
    let applied: Bool?
}

struct GuestCheckResponse: Decodable {
    let questionOrder: Int
    let selectedIndex: Int?
    let isCorrect: Bool
    let timedOut: Bool?
    let correctIndex: Int
    let explanation: String
    let sourceName: String
    let explanationEn: String?
    let sourceNameEn: String?
    let hint: String?
    let pointsEarned: Int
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

struct TurnState: Decodable {
    let hint: String?
    let visible: [Int]?
    let remainingMs: Int
    let hintsLeft: Int
    let started: Bool
    let applied: Bool
}

struct QuestionTurn: Codable {
    static let limit: TimeInterval = 30
    static let timeout = -1
    var deadline: Date?
    var remaining = limit
    var choice: Int?

    mutating func resume(now: Date) {
        guard choice == nil else { return }
        deadline = min(deadline ?? now.addingTimeInterval(max(0, remaining)), now.addingTimeInterval(Self.limit))
    }

    func seconds(at now: Date) -> Int {
        Int(ceil(max(0, deadline?.timeIntervalSince(now) ?? remaining)))
    }

    mutating func pause(now: Date) {
        guard let deadline, choice == nil else { return }
        remaining = min(Self.limit, max(0, deadline.timeIntervalSince(now)))
        self.deadline = nil
    }

    mutating func select(_ index: Int, now: Date) {
        guard choice == nil, (Self.timeout...3).contains(index) else { return }
        choice = index
    }
}

struct DailyTurns: Codable {
    var owner: String
    var date: String
    var turns: [String: QuestionTurn] = [:]

    static func load(owner: String, date: String) -> Self {
        if let data = UserDefaults.standard.data(forKey: "dailyTurns20"),
           let saved = try? JSONDecoder().decode(Self.self, from: data),
           saved.owner == owner, saved.date == date { return saved }
        return Self(owner: owner, date: date)
    }

    mutating func store(_ turn: QuestionTurn?, key: String) {
        turns[key] = turn
        if let data = try? JSONEncoder().encode(self) {
            UserDefaults.standard.set(data, forKey: "dailyTurns20")
        }
    }
}

struct DailyRank {
    enum Tier { case perfect, gold, silver, bronze, starter }
    let title: String
    let subtitle: String
    let tier: Tier

    static func forScore(_ score: Int, usedHints: Int, en: Bool) -> DailyRank {
        if score >= 100 && usedHints == 0 {
            return DailyRank(
                title: en ? "Perfect 100" : "מאה עגול",
                subtitle: en ? "Flawless, zero hints" : "מושלם בלי אף רמז",
                tier: .perfect
            )
        }
        if score >= 90 {
            return DailyRank(
                title: en ? "Daily Champion" : "אלוף היום",
                subtitle: en ? "Near-flawless run" : "שליטה כמעט מושלמת",
                tier: .gold
            )
        }
        if score >= 75 {
            return DailyRank(
                title: en ? "Razor Sharp" : "חד כתער",
                subtitle: en ? "A score to beat" : "תוצאה שכולם ירצו לעקוף",
                tier: .gold
            )
        }
        if score >= 55 {
            return DailyRank(
                title: en ? "Solid Form" : "בכושר טוב",
                subtitle: en ? "Close to the top tier" : "עוד שתי שאלות ואתם בצמרת",
                tier: .silver
            )
        }
        if score >= 35 {
            return DailyRank(
                title: en ? "Warming Up" : "מתחמם",
                subtitle: en ? "Good sparks, room to climb" : "חלק פגעתם בול, מחר עולים שלב",
                tier: .bronze
            )
        }
        return DailyRank(
            title: en ? "Discovery Day" : "יום של גילויים",
            subtitle: en ? "Every miss is a new fact" : "כל טעות היא עובדה חדשה",
            tier: .starter
        )
    }
}

struct QuestionStage {
    enum StageID { case warmup, challenge, finale }
    let id: StageID
    let label: String

    static func forOrder(_ order: Int, en: Bool) -> QuestionStage {
        if order <= 6 {
            return QuestionStage(id: .warmup, label: en ? "Warm-up" : "חימום")
        }
        if order <= 14 {
            return QuestionStage(id: .challenge, label: en ? "Challenge" : "אתגר")
        }
        return QuestionStage(id: .finale, label: en ? "Finale" : "הכרעה")
    }
}
