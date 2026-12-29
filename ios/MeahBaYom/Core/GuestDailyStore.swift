import Foundation

struct GuestHintRecord: Codable, Equatable {
    let questionId: String
    let hint: String
    let visible: [Int]
}

struct GuestAnswerRecord: Codable, Equatable {
    let questionId: String
    let version: String?
    let selectedIndex: Int?
    let timedOut: Bool
    let isCorrect: Bool
    let correctIndex: Int
    let explanation: String
    let sourceName: String
    let explanationEn: String?
    let sourceNameEn: String?
    let hint: String?
}

struct GuestDailyState: Codable, Equatable {
    let gameDate: String
    var hints: [Int: GuestHintRecord] = [:]
    var answers: [Int: GuestAnswerRecord] = [:]
    var completedAt: String? = nil
}

enum GuestDailyStore {
    private static let keyPrefix = "mb_guest_daily:"

    private static func storageKey(for gameDate: String) -> String {
        "\(keyPrefix)\(gameDate)"
    }

    private static func isOptionIndex(_ value: Int) -> Bool {
        (0...3).contains(value)
    }

    private static func validVisible(_ visible: [Int]) -> [Int]? {
        guard visible.count == 2,
              isOptionIndex(visible[0]),
              isOptionIndex(visible[1]),
              visible[0] != visible[1] else { return nil }
        return visible.sorted()
    }

    private static func pruneStale(keeping activeGameDate: String?, defaults: UserDefaults) {
        let keepKey = activeGameDate.map(storageKey(for:))
        for key in defaults.dictionaryRepresentation().keys where key.hasPrefix(keyPrefix) {
            if key != keepKey {
                defaults.removeObject(forKey: key)
            }
        }
    }

    static func load(gameDate: String, defaults: UserDefaults = .standard) -> GuestDailyState {
        pruneStale(keeping: gameDate, defaults: defaults)
        guard let data = defaults.data(forKey: storageKey(for: gameDate)),
              let decoded = try? JSONDecoder().decode(GuestDailyState.self, from: data),
              decoded.gameDate == gameDate else {
            return GuestDailyState(gameDate: gameDate)
        }

        var cleanHints: [Int: GuestHintRecord] = [:]
        for order in decoded.hints.keys.sorted() where cleanHints.count < GameRules.hints {
            guard let rec = decoded.hints[order],
                  rec.hint == "half",
                  let vis = validVisible(rec.visible) else { continue }
            cleanHints[order] = GuestHintRecord(questionId: rec.questionId, hint: "half", visible: vis)
        }

        var cleanAnswers: [Int: GuestAnswerRecord] = [:]
        for (order, rec) in decoded.answers {
            guard isOptionIndex(rec.correctIndex) else { continue }
            if rec.timedOut {
                cleanAnswers[order] = GuestAnswerRecord(
                    questionId: rec.questionId,
                    version: rec.version,
                    selectedIndex: nil,
                    timedOut: true,
                    isCorrect: false,
                    correctIndex: rec.correctIndex,
                    explanation: rec.explanation,
                    sourceName: rec.sourceName,
                    explanationEn: rec.explanationEn,
                    sourceNameEn: rec.sourceNameEn,
                    hint: rec.hint == "half" ? "half" : nil
                )
            } else if let selected = rec.selectedIndex, isOptionIndex(selected) {
                cleanAnswers[order] = GuestAnswerRecord(
                    questionId: rec.questionId,
                    version: rec.version,
                    selectedIndex: selected,
                    timedOut: false,
                    isCorrect: selected == rec.correctIndex,
                    correctIndex: rec.correctIndex,
                    explanation: rec.explanation,
                    sourceName: rec.sourceName,
                    explanationEn: rec.explanationEn,
                    sourceNameEn: rec.sourceNameEn,
                    hint: rec.hint == "half" ? "half" : nil
                )
            }
        }

        return GuestDailyState(
            gameDate: gameDate,
            hints: cleanHints,
            answers: cleanAnswers,
            completedAt: decoded.completedAt
        )
    }

    private static func persist(_ state: GuestDailyState, defaults: UserDefaults) {
        if let data = try? JSONEncoder().encode(state) {
            defaults.set(data, forKey: storageKey(for: state.gameDate))
        }
    }

    @discardableResult
    static func saveHint(
        gameDate: String,
        order: Int,
        questionId: String,
        visible: [Int],
        defaults: UserDefaults = .standard
    ) -> GuestDailyState {
        var state = load(gameDate: gameDate, defaults: defaults)
        guard let cleanVisible = validVisible(visible) else { return state }
        if state.hints[order] == nil && state.hints.count >= GameRules.hints {
            return state
        }
        state.hints[order] = GuestHintRecord(questionId: questionId, hint: "half", visible: cleanVisible)
        persist(state, defaults: defaults)
        return state
    }

    @discardableResult
    static func saveAnswer(
        gameDate: String,
        order: Int,
        answer: GuestAnswerRecord,
        totalQuestions: Int = GameRules.dailyQuestionCount,
        defaults: UserDefaults = .standard
    ) -> GuestDailyState {
        var state = load(gameDate: gameDate, defaults: defaults)
        let existingHint = state.hints[order]?.questionId == answer.questionId ? state.hints[order]?.hint : nil
        let effectiveHint = (answer.hint == "half" || existingHint == "half") ? "half" : nil
        state.answers[order] = GuestAnswerRecord(
            questionId: answer.questionId,
            version: answer.version,
            selectedIndex: answer.timedOut ? nil : answer.selectedIndex,
            timedOut: answer.timedOut,
            isCorrect: !answer.timedOut && answer.selectedIndex == answer.correctIndex,
            correctIndex: answer.correctIndex,
            explanation: answer.explanation,
            sourceName: answer.sourceName,
            explanationEn: answer.explanationEn,
            sourceNameEn: answer.sourceNameEn,
            hint: effectiveHint
        )
        if state.answers.count >= totalQuestions && state.completedAt == nil {
            state.completedAt = ISO8601DateFormatter().string(from: Date())
        }
        persist(state, defaults: defaults)
        return state
    }

    static func clear(gameDate: String? = nil, defaults: UserDefaults = .standard) {
        if let gameDate {
            defaults.removeObject(forKey: storageKey(for: gameDate))
        }
        pruneStale(keeping: nil, defaults: defaults)
    }

    static func countHints(questions: [ClientQuestion], state: GuestDailyState) -> Int {
        var orders = Set<Int>()
        for q in questions {
            if q.hint == "half" { orders.insert(q.order) }
            if let h = state.hints[q.order], h.questionId == q.id, h.hint == "half" {
                orders.insert(q.order)
            }
            if let a = state.answers[q.order], a.questionId == q.id, a.hint == "half" {
                orders.insert(q.order)
            }
        }
        return min(GameRules.hints, orders.count)
    }

    static func merge(
        playerId: String?,
        progress: DailyProgress,
        questions: [ClientQuestion],
        state: GuestDailyState
    ) -> (progress: DailyProgress, questions: [ClientQuestion]) {
        guard playerId == nil, state.gameDate == progress.gameDate else {
            return (progress, questions)
        }

        var hintsAccepted = 0
        var answeredCount = 0
        var correctCount = 0
        var score = 0
        var currentStreak = 0
        var bestStreak = 0

        let mergedQuestions: [ClientQuestion] = questions.map { q in
            var copy = q
            let savedHint = state.hints[q.order]
            let savedAns = state.answers[q.order]

            let hintMatches =
                (savedHint?.questionId == q.id && savedHint?.hint == "half") ||
                (savedAns?.questionId == q.id && savedAns?.hint == "half")

            if copy.hint == nil, hintMatches, hintsAccepted < GameRules.hints {
                copy.hint = "half"
                hintsAccepted += 1
            } else if copy.hint == "half" {
                hintsAccepted += 1
            }

            let versionOk = q.version == nil || savedAns?.version == nil || q.version == savedAns?.version
            if !copy.answered, let ans = savedAns, ans.questionId == q.id, versionOk {
                let isCorrect = !ans.timedOut && ans.selectedIndex == ans.correctIndex
                copy.answered = true
                copy.selectedIndex = ans.timedOut ? nil : ans.selectedIndex
                copy.timedOut = ans.timedOut
                copy.isCorrect = isCorrect
                copy.correctIndex = ans.correctIndex
                copy.explanation = ans.explanation
                copy.sourceName = ans.sourceName
                copy.explanationEn = ans.explanationEn
                copy.sourceNameEn = ans.sourceNameEn
            }

            if copy.answered {
                answeredCount += 1
                if copy.isCorrect == true {
                    correctCount += 1
                    currentStreak += 1
                    bestStreak = max(bestStreak, currentStreak)
                    score += (copy.hint == "half") ? 3 : 5
                } else {
                    currentStreak = 0
                }
            }
            return copy
        }

        guard answeredCount > 0 || hintsAccepted > 0 else {
            return (progress, questions)
        }

        var nextProgress = progress
        nextProgress.answeredCount = answeredCount
        nextProgress.correctCount = correctCount
        nextProgress.score = score
        nextProgress.currentStreak = currentStreak
        nextProgress.bestStreak = bestStreak
        nextProgress.completedAt = answeredCount >= mergedQuestions.count
            ? (state.completedAt ?? progress.completedAt ?? ISO8601DateFormatter().string(from: Date()))
            : nil

        return (nextProgress, mergedQuestions)
    }
}
