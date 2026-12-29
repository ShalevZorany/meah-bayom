import XCTest
@testable import MeahBaYom

final class MeahBaYomTests: XCTestCase {
    private var defaults: UserDefaults!
    private var suiteName: String!

    override func setUp() {
        super.setUp()
        suiteName = "il.meahbayom.tests.\(UUID().uuidString)"
        defaults = UserDefaults(suiteName: suiteName)!
    }

    override func tearDown() {
        defaults.removePersistentDomain(forName: suiteName)
        defaults = nil
        suiteName = nil
        super.tearDown()
    }

    private func makeBoard(gameDate: String = "2026-12-29") -> (progress: DailyProgress, questions: [ClientQuestion]) {
        let questions = (1...GameRules.dailyQuestionCount).map { order in
            ClientQuestion(
                version: "v_\(order)",
                order: order,
                round: 1,
                id: "q_\(order)",
                categoryId: "general",
                difficulty: "easy",
                prompt: "שאלה \(order)",
                options: ["א", "ב", "ג", "ד"],
                visualType: nil,
                visualPayload: nil,
                promptEn: "Question \(order)",
                optionsEn: ["Option A", "Option B", "Option C", "Option D"],
                hint: nil,
                answered: false,
                selectedIndex: nil,
                isCorrect: nil,
                timedOut: nil,
                correctIndex: nil,
                explanation: nil,
                sourceName: nil,
                sourceUrl: nil,
                explanationEn: nil,
                sourceNameEn: nil
            )
        }
        let progress = DailyProgress(
            gameDate: gameDate,
            hebrewDate: "כ״ט בדצמבר",
            englishDate: "Dec 29, 2026",
            answeredCount: 0,
            correctCount: 0,
            score: 0,
            currentStreak: 0,
            bestStreak: 0,
            playedDates: nil,
            dayStreak: 0,
            longestDayStreak: 0,
            completedAt: nil,
            msUntilMidnight: 3_600_000
        )
        return (progress, questions)
    }

    func testGuestProgressPersistsAcrossReloadAndRecomputesScore() {
        let day = "2026-12-29"
        // Q1 answered correctly with 50:50 -> 3 points
        GuestDailyStore.saveHint(gameDate: day, order: 1, questionId: "q_1", visible: [2, 0], defaults: defaults)
        GuestDailyStore.saveAnswer(
            gameDate: day,
            order: 1,
            answer: GuestAnswerRecord(
                questionId: "q_1",
                version: "v_1",
                selectedIndex: 2,
                timedOut: false,
                isCorrect: true,
                correctIndex: 2,
                explanation: "הסבר 1",
                sourceName: "מקור 1",
                explanationEn: "Explanation 1",
                sourceNameEn: "Source 1",
                hint: "half"
            ),
            defaults: defaults
        )
        // Q2 answered correctly without hint -> 5 points
        GuestDailyStore.saveAnswer(
            gameDate: day,
            order: 2,
            answer: GuestAnswerRecord(
                questionId: "q_2",
                version: "v_2",
                selectedIndex: 1,
                timedOut: false,
                isCorrect: true,
                correctIndex: 1,
                explanation: "הסבר 2",
                sourceName: "מקור 2",
                explanationEn: "Explanation 2",
                sourceNameEn: "Source 2",
                hint: nil
            ),
            defaults: defaults
        )

        // Simulate app relaunch / background return fetching a blank server board
        let fresh = makeBoard(gameDate: day)
        let saved = GuestDailyStore.load(gameDate: day, defaults: defaults)
        let merged = GuestDailyStore.merge(
            playerId: nil,
            progress: fresh.progress,
            questions: fresh.questions,
            state: saved
        )

        XCTAssertEqual(merged.progress.answeredCount, 2)
        XCTAssertEqual(merged.progress.correctCount, 2)
        XCTAssertEqual(merged.progress.score, 8) // 3 + 5
        XCTAssertEqual(merged.progress.currentStreak, 2)
        XCTAssertEqual(merged.progress.bestStreak, 2)
        XCTAssertEqual(DailyPlay.start(merged.questions)?.order, 3)
        XCTAssertEqual(merged.questions[0].hint, "half")
        XCTAssertTrue(merged.questions[0].answered)
        XCTAssertTrue(merged.questions[1].answered)
        XCTAssertFalse(merged.questions[2].answered)
    }

    func testGuestHintPreservesVisibleOptionsAndEnforcesMaxTwoHints() {
        let day = "2026-12-29"
        GuestDailyStore.saveHint(gameDate: day, order: 1, questionId: "q_1", visible: [3, 1], defaults: defaults)
        GuestDailyStore.saveHint(gameDate: day, order: 2, questionId: "q_2", visible: [0, 2], defaults: defaults)
        // 3rd hint must be ignored
        GuestDailyStore.saveHint(gameDate: day, order: 3, questionId: "q_3", visible: [1, 2], defaults: defaults)

        let saved = GuestDailyStore.load(gameDate: day, defaults: defaults)
        XCTAssertEqual(saved.hints.count, 2)
        XCTAssertEqual(saved.hints[1]?.visible, [1, 3])
        XCTAssertEqual(saved.hints[2]?.visible, [0, 2])
        XCTAssertNil(saved.hints[3])

        let fresh = makeBoard(gameDate: day)
        let merged = GuestDailyStore.merge(
            playerId: nil,
            progress: fresh.progress,
            questions: fresh.questions,
            state: saved
        )
        XCTAssertEqual(merged.questions[0].hint, "half")
        XCTAssertEqual(merged.questions[1].hint, "half")
        XCTAssertNil(merged.questions[2].hint)
        XCTAssertEqual(GuestDailyStore.countHints(questions: merged.questions, state: saved), 2)

        // Even if answer is saved without repeating hint, stored hint still forces 3 points
        GuestDailyStore.saveAnswer(
            gameDate: day,
            order: 1,
            answer: GuestAnswerRecord(
                questionId: "q_1",
                version: "v_1",
                selectedIndex: 3,
                timedOut: false,
                isCorrect: true,
                correctIndex: 3,
                explanation: "הסבר",
                sourceName: "מקור",
                explanationEn: "Explanation",
                sourceNameEn: "Source",
                hint: nil
            ),
            defaults: defaults
        )
        let afterAns = GuestDailyStore.merge(
            playerId: nil,
            progress: fresh.progress,
            questions: fresh.questions,
            state: GuestDailyStore.load(gameDate: day, defaults: defaults)
        )
        XCTAssertEqual(afterAns.progress.score, 3)
        XCTAssertEqual(afterAns.questions[0].hint, "half")
    }

    func testPrunesOldGuestDatesAndNeverOverridesLoggedInPlayerBoard() {
        GuestDailyStore.saveHint(gameDate: "2026-12-28", order: 1, questionId: "q_1", visible: [0, 1], defaults: defaults)
        let todayState = GuestDailyStore.load(gameDate: "2026-12-29", defaults: defaults)
        XCTAssertTrue(todayState.hints.isEmpty)
        XCTAssertNil(defaults.data(forKey: "mb_guest_daily:2026-12-28"))

        GuestDailyStore.saveHint(gameDate: "2026-12-29", order: 1, questionId: "q_1", visible: [0, 1], defaults: defaults)
        let fresh = makeBoard(gameDate: "2026-12-29")
        let authed = GuestDailyStore.merge(
            playerId: "user_42",
            progress: fresh.progress,
            questions: fresh.questions,
            state: GuestDailyStore.load(gameDate: "2026-12-29", defaults: defaults)
        )
        XCTAssertNil(authed.questions[0].hint)
        XCTAssertEqual(authed.progress.answeredCount, 0)
    }

    func testEnglishDisplayUsesEnglishFieldsAndFallsBackSafely() {
        let board = makeBoard()
        var q = board.questions[0]
        q.explanation = "הסבר בעברית"
        q.explanationEn = "English explanation"
        q.sourceName = "מקור"
        q.sourceNameEn = "English Source"

        XCTAssertEqual(q.displayPrompt(true), "Question 1")
        XCTAssertEqual(q.displayOptions(true), ["Option A", "Option B", "Option C", "Option D"])
        XCTAssertEqual(q.displayExplanation(true), "English explanation")
        XCTAssertEqual(q.displaySource(true), "English Source")

        XCTAssertEqual(q.displayPrompt(false), "שאלה 1")
        XCTAssertEqual(q.displayOptions(false), ["א", "ב", "ג", "ד"])
    }
}
