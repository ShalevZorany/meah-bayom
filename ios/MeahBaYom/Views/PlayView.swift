import Combine
import SwiftUI

struct PlayView: View {
    @EnvironmentObject private var app: AppState
    @State var currentOrder: Int
    @State private var turn = QuestionTurn()
    @State private var daily = DailyTurns(owner: "", date: "")
    @State private var turnKey = ""
    @State private var justAnswered = false
    @State private var secondsLeft: Int = 30
    @State private var isSubmitting = false
    @State private var errorMsg: String?
    @State private var showingResults = false
    @State private var showReportSheet = false
    @State private var reportReason = "טעות עובדתית בתשובה" // stored value stays Hebrew for the admin queue
    @State private var reportDetails = ""
    @State private var reportSubmitting = false
    @State private var reportSent = false
    @State private var reportError = false

    private var optionLetters: [String] { app.isEn ? ["A", "B", "C", "D"] : ["א", "ב", "ג", "ד"] }
    private let countdown = Timer.publish(every: 1, on: .main, in: .common).autoconnect()

    private var question: ClientQuestion? {
        app.questions.first(where: { $0.order == currentOrder }) ?? app.questions.first
    }

    var body: some View {
        VStack(spacing: 10) {
            if showingResults {
                dailyResults
            } else if let q = question, let progress = app.progress {
                topBar(q: q, progress: progress).disabled(isSubmitting)
                progressStrip(currentOrder: q.order)

                ScrollView(showsIndicators: false) {
                    VStack(spacing: 10) {
                        questionCard(q)
                        answersList(q)

                        if !q.answered, let errorMsg {
                            Text(errorMsg)
                                .font(.footnote.weight(.semibold))
                                .foregroundStyle(AppPalette.wrong)
                                .padding(8)
                                .frame(maxWidth: .infinity)
                                .background(RoundedRectangle(cornerRadius: 10).fill(AppPalette.wrongSoft))

                            if turn.choice != nil {
                                Button(app.t("נסו לשמור שוב", "Retry saving")) { submit() }
                                    .buttonStyle(TactileButtonStyle())
                                    .disabled(isSubmitting)
                            }
                        }

                        if q.answered {
                            feedbackCard(q)
                                .transition(.opacity)
                        }
                    }
                    .padding(.bottom, 12)
                }
                .id(q.id)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)

                bottomDock(q)
            }
        }
        .padding(.horizontal, 14)
        .padding(.top, 8)
        .padding(.bottom, 12)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(AppPalette.canvas.ignoresSafeArea())
        .onChange(of: question?.id, initial: true) { _, _ in openQuestion() }
        .onDisappear { storeCurrent() }
        .onReceive(countdown) { _ in tick() }
        .sheet(isPresented: $showReportSheet) {
            reportSheet.environmentObject(app)
        }
    }

    private func topBar(q: ClientQuestion, progress: DailyProgress) -> some View {
        let stage = QuestionStage.forOrder(q.order, en: app.isEn)
        return HStack(spacing: 8) {
            Button {
                Haptics.light()
                app.activePlayOrder = nil
            } label: {
                Label(app.t("ללוח", "Board"), systemImage: app.isEn ? "chevron.backward" : "chevron.forward")
                    .font(.system(size: 14, weight: .bold))
                    .foregroundStyle(AppPalette.inkSecondary)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 6)
            }
            .buttonStyle(.plain)

            Spacer()

            HStack(spacing: 6) {
                Text(app.t("שאלה \(q.order)/\(app.questions.count)", "Q \(q.order)/\(app.questions.count)"))
                    .font(.system(size: 13, weight: .bold))
                    .monospacedDigit()
                    .foregroundStyle(AppPalette.inkSecondary)
                Text(stage.label)
                    .font(.system(size: 11, weight: .heavy))
                    .foregroundStyle(AppPalette.inkSecondary)
                    .padding(.horizontal, 7)
                    .padding(.vertical, 2)
                    .background(Capsule().fill(AppPalette.subtle))
            }

            Spacer()

            HStack(spacing: 5) {
                Text(app.t("\(progress.score) נק׳", "\(progress.score) pts"))
                    .font(.system(size: 14, weight: .heavy, design: .rounded))
                    .monospacedDigit()
                    .foregroundStyle(AppPalette.inkPrimary)
                if progress.currentStreak >= 2 {
                    Text(app.isEn ? "\(progress.currentStreak)×" : "×\(progress.currentStreak)")
                        .font(.system(size: 11, weight: .heavy))
                        .monospacedDigit()
                        .foregroundStyle(AppPalette.accentWarm)
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                        .background(Capsule().fill(AppPalette.accentWarmSoft))
                }
            }
        }
    }

    private func progressStrip(currentOrder: Int) -> some View {
        HStack(spacing: 3) {
            ForEach(app.questions) { item in
                let fill: Color = item.answered
                    ? (item.isCorrect == true ? (item.hint != nil ? AppPalette.accentWarm : AppPalette.correct) : AppPalette.wrong)
                    : (item.order == currentOrder ? AppPalette.accentPrimary : AppPalette.borderSoft)
                Capsule()
                    .fill(fill)
                    .frame(height: item.order == currentOrder && !item.answered ? 5 : 4)
            }
        }
        .environment(\.layoutDirection, .leftToRight)
        .padding(.bottom, 2)
        .accessibilityHidden(true)
    }

    @State private var state: TurnState?
    @State private var loadingTurn = false
    @State private var percentileText: String? = nil
    @State private var reminderOn = NotificationManager.isSavedEnabled
    @State private var reminderStatus: String? = nil

    private func loadTurn(_ hint: String? = nil) {
        guard let q = question, !q.answered, !loadingTurn, let date = app.progress?.gameDate else { return }
        if app.user == nil {
            let used = app.questions.filter { $0.hint != nil }.count
            if hint == nil {
                state = TurnState(hint: q.hint, visible: nil, remainingMs: Int(turn.seconds(at: Date()) * 1000), hintsLeft: max(0, GameRules.hints - used), started: false, applied: false)
                return
            }
            guard q.hint == nil, used < GameRules.hints else { return }
            loadingTurn = true
            Task { @MainActor in
                defer { loadingTurn = false }
                do {
                    if hint == "half" {
                        let res = try await APIClient.shared.guestHint(q, date: date)
                        guard question?.id == q.id else { return }
                        if let idx = app.questions.firstIndex(where: { $0.id == q.id }) { app.questions[idx].hint = "half" }
                        state = TurnState(hint: "half", visible: res.visible, remainingMs: Int(turn.seconds(at: Date()) * 1000), hintsLeft: max(0, GameRules.hints - used - 1), started: false, applied: true)
                        FirebaseService.shared.logEvent("hint_half", parameters: ["mode": "daily"])
                    } else {
                        turn.deadline = (turn.deadline ?? Date().addingTimeInterval(30)).addingTimeInterval(30)
                        secondsLeft = turn.seconds(at: Date())
                        if let idx = app.questions.firstIndex(where: { $0.id == q.id }) { app.questions[idx].hint = "time" }
                        state = TurnState(hint: "time", visible: nil, remainingMs: secondsLeft * 1000, hintsLeft: max(0, GameRules.hints - used - 1), started: false, applied: true)
                        FirebaseService.shared.logEvent("hint_time", parameters: ["mode": "daily"])
                    }
                } catch {
                    errorMsg = app.t("החיבור נקטע. נסו שוב.", "Connection lost. Try again.")
                }
            }
            return
        }
        loadingTurn = true
        Task { @MainActor in
            defer { loadingTurn = false }
            do {
                let result = try await APIClient.shared.dailyTurn(q, date: date, hint: hint)
                guard question?.id == q.id, date == app.progress?.gameDate else { return }
                state = result
                if let idx = app.questions.firstIndex(where: { $0.id == q.id }) {
                    app.questions[idx].hint = result.hint
                }
                turn.deadline = Date().addingTimeInterval(Double(result.remainingMs) / 1000)
                secondsLeft = turn.seconds(at: Date())
                errorMsg = nil
                if result.started { FirebaseService.shared.logEvent("game_start", parameters: ["mode":"daily"]) }
                if result.applied, let appliedHint = result.hint {
                    FirebaseService.shared.logEvent(appliedHint == "half" ? "hint_half" : "hint_time", parameters: ["mode":"daily"])
                }
            } catch let err as APIError where err.statusCode == 409 {
                app.activePlayOrder = nil
                await app.loadAll()
            } catch {
                state = nil
                errorMsg = app.t("החיבור נקטע. נסו שוב.", "Connection lost. Try again.")
            }
        }
    }

    private func bottomDock(_ q: ClientQuestion) -> some View {
        let left = state?.hintsLeft ?? max(0, GameRules.hints - app.questions.filter { $0.hint != nil }.count)
        let hasNext = DailyPlay.next(app.questions, after: q, justAnswered: justAnswered) != nil
        return VStack(spacing: 0) {
            Divider()
            Group {
                if q.answered {
                    Button {
                        Haptics.light()
                        advance(from: q)
                    } label: {
                        Label(
                            hasNext ? app.t("לשאלה הבאה", "Next Question") : app.t("לתוצאות היום", "Daily results"),
                            systemImage: app.isEn ? "arrow.right" : "arrow.left"
                        )
                    }
                    .buttonStyle(TactileButtonStyle())
                } else {
                    HStack(spacing: 10) {
                        VStack(alignment: .leading, spacing: 3) {
                            HStack(spacing: 4) {
                                ForEach(0..<GameRules.hints, id: \.self) { i in
                                    Circle()
                                        .fill(i < left ? AppPalette.accentWarm : AppPalette.borderSoft)
                                        .frame(width: 8, height: 8)
                                }
                            }
                            Text(app.t("\(left) רמזים · +3 נק׳ עם רמז", "\(left) hints · +3 pts w/ hint"))
                                .font(.caption2.weight(.bold))
                                .foregroundStyle(AppPalette.inkSecondary)
                        }
                        Spacer()
                        if loadingTurn {
                            ProgressView()
                        } else if state == nil {
                            Button(app.t("נסה שוב", "Retry")) { loadTurn() }
                                .font(.subheadline.bold())
                                .buttonStyle(.bordered)
                        } else if let hint = q.hint {
                            Text(hint == "half" ? app.t("50:50 הופעל", "50:50 active") : app.t("+30 שנ׳ הופעל", "+30s active"))
                                .font(.caption.weight(.heavy))
                                .foregroundStyle(AppPalette.accentWarm)
                                .padding(.horizontal, 12)
                                .padding(.vertical, 7)
                                .background(Capsule().fill(AppPalette.accentWarmSoft))
                        } else if left > 0 {
                            Button("50:50") { loadTurn("half") }
                                .font(.subheadline.bold())
                                .padding(.horizontal, 13)
                                .padding(.vertical, 9)
                                .background(Capsule().fill(AppPalette.surface).overlay(Capsule().stroke(AppPalette.borderSoft, lineWidth: 1.5)))
                            Button(app.t("+30 שנ׳", "+30s")) { loadTurn("time") }
                                .font(.subheadline.bold())
                                .padding(.horizontal, 13)
                                .padding(.vertical, 9)
                                .background(Capsule().fill(AppPalette.surface).overlay(Capsule().stroke(AppPalette.borderSoft, lineWidth: 1.5)))
                        } else {
                            Text(app.t("אין רמזים", "No hints"))
                                .font(.caption.weight(.bold))
                                .foregroundStyle(AppPalette.inkSecondary)
                        }
                    }
                    .foregroundStyle(AppPalette.inkPrimary)
                    .buttonStyle(.plain)
                    .disabled(isSubmitting || turn.choice != nil)
                }
            }
            .padding(.top, 10)
            .padding(.bottom, 4)
        }
    }

    private func questionCard(_ q: ClientQuestion) -> some View {
        let cat = CategoryInfo.all[q.categoryId] ?? CategoryInfo(id: q.categoryId, nameHe: q.categoryId, hex: "#0E6BA8", sfSymbol: "safari")
        let timerColor: Color = secondsLeft <= 10 ? AppPalette.wrong : secondsLeft <= 20 ? AppPalette.accentWarm : AppPalette.accentPrimary

        return VStack(alignment: .leading, spacing: 10) {
            GeometryReader { geo in
                ZStack(alignment: .leading) {
                    Rectangle().fill(AppPalette.subtle)
                    Rectangle()
                        .fill(timerColor)
                        .frame(width: geo.size.width * CGFloat(secondsLeft) / (q.hint == "time" ? 60 : 30))
                        .animation(.linear(duration: 0.9), value: secondsLeft)
                }
            }
            .frame(height: 4)
            .clipShape(Capsule())
            .opacity(q.answered || turn.choice != nil ? 0 : 1)

            HStack {
                HStack(spacing: 6) {
                    Circle().fill(Color(hexString: cat.hex)).frame(width: 8, height: 8)
                    Text(cat.name(app.isEn))
                        .font(.system(size: 12, weight: .bold))
                        .foregroundStyle(AppPalette.inkPrimary)
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 5)
                .background(Capsule().fill(AppPalette.subtle))

                Spacer()

                // Keep the timer slot in the layout while switching its content.
                Text(app.t("30 שנ׳", "30s"))
                    .font(.system(size: 12, weight: .heavy, design: .rounded))
                    .monospacedDigit()
                    .padding(.horizontal, 9)
                    .padding(.vertical, 4)
                    .hidden()
                    .overlay {
                        if isSubmitting && !q.answered {
                            ProgressView()
                                .controlSize(.mini)
                                .accessibilityLabel(app.t("התשובה נשמרת", "Saving answer"))
                        } else if !q.answered && turn.choice == nil {
                            Text(app.t("\(secondsLeft) שנ׳", "\(secondsLeft)s"))
                                .font(.system(size: 12, weight: .heavy, design: .rounded))
                                .monospacedDigit()
                                .foregroundStyle(timerColor)
                                .frame(maxWidth: .infinity, maxHeight: .infinity)
                                .background(Capsule().fill(timerColor.opacity(0.14)))
                        }
                    }

                Text(CategoryInfo.difficultyLabel(q.difficulty, en: app.isEn))
                    .font(.system(size: 11, weight: .bold))
                    .foregroundStyle(AppPalette.inkSecondary)
                    .padding(.horizontal, 9)
                    .padding(.vertical, 4)
                    .background(Capsule().fill(AppPalette.subtle))
            }

            Text(q.displayPrompt(app.isEn))
                .font(.system(size: 20, weight: .bold, design: .rounded))
                .foregroundStyle(AppPalette.inkPrimary)
                .fixedSize(horizontal: false, vertical: true)

            VisualPromptView(visualType: q.visualType, visualPayload: q.visualPayload)
        }
        .padding(16)
        .background(
            RoundedRectangle(cornerRadius: 18, style: .continuous)
                .fill(AppPalette.surface)
                .overlay(
                    RoundedRectangle(cornerRadius: 18, style: .continuous)
                        .stroke(AppPalette.borderSoft, lineWidth: 1)
                )
        )
    }

    private func answersList(_ q: ClientQuestion) -> some View {
        VStack(spacing: 8) {
            ForEach(q.answered ? [0,1,2,3] : (state?.visible ?? [0,1,2,3]), id: \.self) { idx in
                let isCorrectOpt = q.answered && q.correctIndex == idx
                let isWrongChosen = q.answered && q.selectedIndex == idx && !(q.isCorrect ?? false)
                let bg: Color = isCorrectOpt ? AppPalette.correctSoft : isWrongChosen ? AppPalette.wrongSoft : AppPalette.surface
                let border: Color = !q.answered && turn.choice == idx ? AppPalette.accentPrimary : isCorrectOpt ? AppPalette.correct : isWrongChosen ? AppPalette.wrong : AppPalette.borderSoft
                let badgeBg: Color = isCorrectOpt ? AppPalette.correct : isWrongChosen ? AppPalette.wrong : AppPalette.subtle
                let badgeFg: Color = (isCorrectOpt || isWrongChosen) ? .white : AppPalette.inkSecondary

                Button {
                    select(idx)
                } label: {
                    HStack(spacing: 12) {
                        Text(optionLetters[idx])
                            .font(.system(size: 14, weight: .heavy, design: .rounded))
                            .foregroundStyle(badgeFg)
                            .frame(width: 30, height: 30)
                            .background(RoundedRectangle(cornerRadius: 8, style: .continuous).fill(badgeBg))

                        Text(q.displayOptions(app.isEn)[idx])
                            .font(.system(size: 16, weight: .semibold))
                            .foregroundStyle(AppPalette.inkPrimary)
                            .multilineTextAlignment(.leading)

                        Spacer(minLength: 0)
                        Image(systemName: isCorrectOpt ? "checkmark.circle.fill" : "xmark.circle.fill")
                            .frame(width: 17)
                            .foregroundStyle(border)
                            .opacity(isCorrectOpt || isWrongChosen ? 1 : 0)
                            .accessibilityHidden(!isCorrectOpt && !isWrongChosen)
                            .accessibilityLabel(isCorrectOpt ? app.t("התשובה הנכונה", "Correct answer") : app.t("התשובה שבחרת", "Your answer"))
                    }
                    .padding(.horizontal, 12)
                    .padding(.vertical, 11)
                    .background(
                        RoundedRectangle(cornerRadius: 14, style: .continuous)
                            .fill(bg)
                            .overlay(
                                RoundedRectangle(cornerRadius: 14, style: .continuous)
                                    .stroke(border, lineWidth: isCorrectOpt || isWrongChosen ? 2 : 1.5)
                            )
                    )
                    .opacity(q.answered && !isCorrectOpt && !isWrongChosen ? 0.55 : 1.0)
                }
                .buttonStyle(.plain)
                .disabled(state == nil || loadingTurn || q.answered || isSubmitting || turn.choice != nil)
            }
        }
    }

    private func feedbackCard(_ q: ClientQuestion) -> some View {
        let ok = q.isCorrect ?? false
        let timedOut = q.timedOut ?? false
        return VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(ok
                    ? (q.hint != nil
                        ? app.t("נכון עם רמז! +3 נקודות", "Nice with hint! +3")
                        : app.t("בול! +5 נקודות", "Spot on! +5"))
                    : timedOut ? app.t("נגמר הזמן! (0 נקודות)", "Time's up! (0 points)") : app.t("לא הפעם", "Not quite"))
                    .font(.system(size: 16, weight: .heavy, design: .rounded))
                    .foregroundStyle(ok ? AppPalette.correct : AppPalette.wrong)
                Spacer()
                if !ok, let ci = q.correctIndex, ci < 4 {
                    Text(app.t("הנכונה: \(optionLetters[ci])", "Answer: \(optionLetters[ci])"))
                        .font(.system(size: 13, weight: .bold))
                        .foregroundStyle(AppPalette.inkSecondary)
                }
            }

            if let explanation = q.displayExplanation(app.isEn) {
                Text(explanation)
                    .font(.system(size: 14))
                    .foregroundStyle(AppPalette.inkPrimary)
                    .fixedSize(horizontal: false, vertical: true)
            }

            HStack {
                if let src = q.displaySource(app.isEn) {
                    let label = app.t("מקור: \(src)", "Source: \(src)")
                    Group {
                        if let url = q.sourceUrl, url.scheme == "https" {
                            Link(label, destination: url)
                        } else {
                            Text(label)
                                .foregroundStyle(AppPalette.inkSecondary)
                        }
                    }
                    .font(.system(size: 11, weight: .medium))
                }
                Spacer()
                Button {
                    reportSent = false
                    reportError = false
                    showReportSheet = true
                } label: {
                    Label(app.t("דווח על שאלה", "Report issue"), systemImage: "flag")
                        .font(.system(size: 12, weight: .bold))
                        .foregroundStyle(AppPalette.inkSecondary)
                }
            }
        }
        .padding(13)
        .background(
            RoundedRectangle(cornerRadius: 15, style: .continuous)
                .fill(ok ? AppPalette.correctSoft : AppPalette.wrongSoft)
                .overlay(
                    RoundedRectangle(cornerRadius: 15, style: .continuous)
                        .stroke(ok ? AppPalette.correct : AppPalette.wrong, lineWidth: 1.5)
                )
        )
    }

    private func storeCurrent() {
        guard !turnKey.isEmpty else { return }
        turn.pause(now: Date())
        daily.store(turn, key: turnKey)
        turnKey = ""
    }

    private func openQuestion() {
        storeCurrent()
        state = nil
        justAnswered = false
        errorMsg = nil
        reportDetails = ""
        reportReason = "טעות עובדתית בתשובה"
        guard let q = question, let owner = app.user?.id, let date = app.progress?.gameDate else { return }
        daily = DailyTurns.load(owner: owner, date: date)
        let key = q.id + ":" + (q.version ?? "")
        if q.answered {
            daily.store(nil, key: key)
            turn = QuestionTurn()
            return
        }
        turnKey = key
        turn = daily.turns[key] ?? QuestionTurn()
        loadTurn()
        secondsLeft = turn.seconds(at: Date())
        daily.store(turn, key: key)
        if turn.choice != nil {
            errorMsg = app.t("שמירת התשובה טרם אושרה.", "Your answer has not been confirmed.")
        }
    }

    private func tick() {
        if let midnight = app.midnight, midnight <= Date(), !isSubmitting {
            app.activePlayOrder = nil
            Task { await app.loadAll() }
            return
        }
        guard state != nil, !loadingTurn, let q = question, !q.answered, !isSubmitting, turn.choice == nil,
              !showingResults, !turnKey.isEmpty else { return }
        secondsLeft = turn.seconds(at: Date())
        if secondsLeft == 0 { select(QuestionTurn.timeout) }
    }

    private func select(_ index: Int) {
        guard turn.choice == nil, !turnKey.isEmpty, !isSubmitting, question?.answered == false else { return }
        turn.select(index, now: Date())
        daily.store(turn, key: turnKey)
        submit()
    }

    private func submit() {
        guard let q = question, !q.answered, !isSubmitting, let index = turn.choice,
              let progress = app.progress, progress.gameDate == daily.date else { return }
        let timedOut = index == QuestionTurn.timeout
        let key = turnKey
        if app.user == nil {
            isSubmitting = true
            Task { @MainActor in
                defer { isSubmitting = false }
                do {
                    let res = try await APIClient.shared.guestCheck(
                        q, date: progress.gameDate, selectedIndex: timedOut ? nil : index, timedOut: timedOut, hint: q.hint
                    )
                    errorMsg = nil
                    daily.store(nil, key: key)
                    turnKey = ""
                    turn = QuestionTurn()
                    if let idx = app.questions.firstIndex(where: { $0.order == q.order }) {
                        app.questions[idx].answered = true
                        app.questions[idx].selectedIndex = res.selectedIndex
                        app.questions[idx].isCorrect = res.isCorrect
                        app.questions[idx].timedOut = res.timedOut
                        app.questions[idx].correctIndex = res.correctIndex
                        app.questions[idx].explanation = res.explanation
                        app.questions[idx].sourceName = res.sourceName
                        app.questions[idx].explanationEn = res.explanationEn
                        app.questions[idx].sourceNameEn = res.sourceNameEn
                    }
                    if var p = app.progress {
                        p.answeredCount += 1
                        if res.isCorrect { p.correctCount += 1; p.currentStreak += 1 } else { p.currentStreak = 0 }
                        p.bestStreak = max(p.bestStreak, p.currentStreak)
                        p.score += res.pointsEarned
                        app.progress = p
                    }
                    justAnswered = true
                    if res.isCorrect { Haptics.success() } else { Haptics.error() }
                } catch {
                    errorMsg = app.t("החיבור נקטע. נסו שוב.", "Connection lost. Try again.")
                }
            }
            return
        }
        guard let user = app.user, user.id == daily.owner else { return }
        isSubmitting = true
        Task { @MainActor in
            defer { isSubmitting = false }
            do {
                let res = try await APIClient.shared.submitAnswer(
                    questionOrder: q.order, questionId: q.id, playerId: user.id, version: q.version,
                    selectedIndex: timedOut ? nil : index, timedOut: timedOut, gameDate: progress.gameDate
                )
                guard app.user?.id == user.id, app.progress?.gameDate == progress.gameDate,
                      question?.id == q.id, turnKey == key else { return }
                guard res.questionOrder == q.order, q.options.indices.contains(res.correctIndex),
                      res.timedOut == true || res.selectedIndex.map(q.options.indices.contains) == true,
                      res.isCorrect == (res.selectedIndex == res.correctIndex && res.timedOut != true),
                      (1...app.questions.count).contains(res.progress.answeredCount),
                      (0...res.progress.answeredCount).contains(res.progress.correctCount),
                      (res.progress.correctCount * 3...res.progress.correctCount * 5).contains(res.progress.score) else {
                    errorMsg = app.t("לא התקבל אישור מלא לשמירה.", "Incomplete save confirmation.")
                    return
                }
                errorMsg = nil
                daily.store(nil, key: key)
                turnKey = ""
                turn = QuestionTurn()
                justAnswered = true
                let needsSync = res.progress.answeredCount != app.questions.filter(\.answered).count + 1
                app.applyAnswerResult(res)
                if res.isCorrect { Haptics.success() } else { Haptics.error() }
                if !res.alreadyAnswered {
                    let count = res.progress.answeredCount

                    if count == GameRules.dailyQuestionCount { FirebaseService.shared.logEvent("game_completed", parameters:["mode":"daily"]) }
                    FirebaseService.shared.logEvent("question_answered", parameters: [
                        "question_order": q.order, "category_id": q.categoryId,
                        "mode":"daily", "is_correct": Int(res.isCorrect ? 1 : 0), "timed_out": Int(timedOut ? 1 : 0)
                    ])
                }
                if needsSync { await app.loadAll() }
            } catch let err as APIError where err.statusCode == 401 || err.statusCode == 409 {
                app.activePlayOrder = nil
                await app.loadAll()
            } catch {
                errorMsg = app.t("לא התקבל אישור שמירה. בדקו את החיבור ונסו שוב.", "Save not confirmed. Check your connection and retry.")
            }
        }
    }

    private func advance(from q: ClientQuestion) {
        if let next = DailyPlay.next(app.questions, after: q, justAnswered: justAnswered) {
            currentOrder = next.order
        } else {
            showingResults = true
            loadPercentile()
        }
    }

    private var dailyResults: some View {
        let qs = app.questions
        let isDayComplete = (app.progress?.answeredCount ?? 0) >= GameRules.dailyQuestionCount
        let cor = qs.filter { $0.isCorrect ?? false }.count
        let usedHints = qs.filter { $0.hint != nil }.count
        let rank = DailyRank.forScore(app.progress?.score ?? 0, usedHints: usedHints, en: app.isEn)
        return ScrollView {
            VStack(spacing: 14) {
                VStack(spacing: 10) {
                    Text(app.t("\(cor) מתוך \(GameRules.questionsPerRound) נכונות", "\(cor) of \(GameRules.questionsPerRound) correct"))
                        .font(.caption.weight(.heavy))
                        .foregroundStyle((rank.tier == .perfect || rank.tier == .gold) ? AppPalette.accentWarm : AppPalette.accentPrimary)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 4)
                        .background(Capsule().fill((rank.tier == .perfect || rank.tier == .gold) ? AppPalette.accentWarmSoft : AppPalette.accentPrimarySoft))

                    Text(rank.title)
                        .font(.system(size: 26, weight: .black, design: .rounded))
                    Text(rank.subtitle)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(AppPalette.inkSecondary)

                    LazyVGrid(columns: Array(repeating: GridItem(.fixed(26), spacing: 6), count: 5), spacing: 6) {
                        ForEach(0..<min(GameRules.dailyQuestionCount, qs.count), id: \.self) { i in
                            let item = qs[i]
                            RoundedRectangle(cornerRadius: 6, style: .continuous)
                                .fill(item.isCorrect == true ? (item.hint != nil ? AppPalette.accentWarm : AppPalette.correct) : AppPalette.wrong)
                                .frame(width: 26, height: 26)
                        }
                    }
                    .environment(\.layoutDirection, .leftToRight)
                    .padding(.vertical, 4)
                    .accessibilityHidden(true)

                    HStack(spacing: 0) {
                        summaryBox("\(app.progress?.score ?? 0)/100", app.t("ניקוד", "Score"))
                        Divider().frame(height: 30)
                        summaryBox("\(app.progress?.dayStreak ?? 0)", app.t("רצף", "Streak"))
                        Divider().frame(height: 30)
                        summaryBox("\(max(app.progress?.dayStreak ?? 0, app.progress?.longestDayStreak ?? 0))", app.t("שיא", "Best"))
                    }
                    .padding(.vertical, 6)
                    .background(RoundedRectangle(cornerRadius: 12).fill(AppPalette.surface))

                    if let pct = percentileText {
                        Text(pct)
                            .font(.system(size: 13, weight: .heavy, design: .rounded))
                            .foregroundStyle(AppPalette.accentPrimary)
                            .padding(.horizontal, 12)
                            .padding(.vertical, 5)
                            .background(Capsule().fill(AppPalette.accentPrimarySoft))
                    }

                    Text(app.t("רמזים שנוצלו: \(usedHints) • הבא בחצות שעון ישראל", "Hints used: \(usedHints) • Next at midnight Israel time"))
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(AppPalette.inkSecondary)

                    if let p = app.progress, p.dayStreak == 0, (p.longestDayStreak ?? 0) > 0 {
                        Text(app.t("הזדמנות מעולה להתחיל רצף חדש היום.", "Great moment to start a new streak today."))
                            .font(.caption.weight(.bold))
                            .foregroundStyle(AppPalette.accentWarm)
                    }
                }
                .padding(16)
                .frame(maxWidth: .infinity)
                .background(RoundedRectangle(cornerRadius: 20, style: .continuous).fill(AppPalette.subtle))

                Button {
                    app.showShareSheet = true
                } label: {
                    Label(app.t("שתף תוצאה", "Share Result"), systemImage: "square.and.arrow.up")
                }
                .buttonStyle(TactileButtonStyle())

                Button {
                    FirebaseService.shared.logEvent("challenge_created", parameters: ["mode": "private"])
                    app.activePlayOrder = nil
                } label: {
                    Label(app.t("אתגר חבר לדו-קרב", "Challenge a Friend to a Duel"), systemImage: "person.2.fill")
                }
                .buttonStyle(TactileButtonStyle(fill: AppPalette.accentPrimarySoft, lip: AppPalette.accentPrimarySoft, textColor: AppPalette.accentPrimary, border: AppPalette.accentPrimary.opacity(0.3)))

                if let reminderStatus {
                    Text(reminderStatus)
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(AppPalette.inkSecondary)
                }

                Divider().padding(.vertical, 2)

                HStack(spacing: 16) {
                    Button {
                        Task { @MainActor in
                            if reminderOn {
                                NotificationManager.cancelDailyReminder()
                                reminderOn = false
                                reminderStatus = app.t("התזכורת כובתה.", "Reminder turned off.")
                            } else {
                                let ok = await NotificationManager.scheduleDailyReminder(hour: NotificationManager.savedHour, playedToday: true)
                                reminderOn = ok
                                reminderStatus = ok
                                    ? app.t("תזכורת יומית הופעלה לשעה \(NotificationManager.savedHour):00.", "Daily reminder enabled for \(NotificationManager.savedHour):00.")
                                    : app.t("הרשאת ההתראות כבויה בהגדרות האייפון.", "Notifications are disabled in Settings.")
                            }
                        }
                    } label: {
                        Text(reminderOn ? app.t("כיבוי תזכורת", "Mute reminder") : app.t("תזכורת יומית", "Daily reminder"))
                    }
                    .font(.footnote.weight(.bold))
                    .foregroundStyle(AppPalette.inkSecondary)

                    if app.user == nil {
                        Button(app.t("שמירת ניקוד", "Save score")) {
                            app.showAuthSheet = true
                        }
                        .font(.footnote.weight(.bold))
                        .foregroundStyle(AppPalette.inkSecondary)
                    }

                    Button(isDayComplete ? app.t("חזרה הביתה", "Return Home") : app.t("חזרה ללוח", "Pause & Home")) {
                        app.activePlayOrder = nil
                    }
                    .font(.footnote.weight(.bold))
                    .foregroundStyle(AppPalette.inkSecondary)
                }

                MistakeReviewButton(questions: qs).environmentObject(app)
            }
            .padding(18)
        }
    }

    private func loadPercentile() {
        guard let p = app.progress else { return }
        Task { @MainActor in
            if let res = try? await APIClient.shared.getPercentile(score: p.score, date: p.gameDate),
               let info = res.percentile {
                percentileText = app.t(
                    "עקפת \(info.beatenPercent)% מהשחקנים שסיימו היום",
                    "You beat \(info.beatenPercent)% of players today"
                )
            } else {
                percentileText = nil
            }
        }
    }

    private func summaryBox(_ value: String, _ label: String) -> some View {
        VStack(spacing: 2) {
            Text(value).font(.system(size: 20, weight: .heavy, design: .rounded)).monospacedDigit()
            Text(label).font(.system(size: 11, weight: .semibold)).foregroundStyle(AppPalette.inkSecondary)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 4)
    }

    private var reportSheet: some View {
        NavigationStack {
            Form {
                if reportSent {
                    Label(app.t("הדיווח התקבל ונשלח לבדיקה", "Report received for review"), systemImage: "checkmark.circle")
                } else {
                    Picker(app.t("סיבת הדיווח", "Reason"), selection: $reportReason) {
                        Text(app.t("טעות עובדתית בתשובה", "Factual error in answer")).tag("טעות עובדתית בתשובה")
                        Text(app.t("שאלה דו-משמעית", "Ambiguous question")).tag("שאלה דו-משמעית")
                        Text(app.t("שגיאת כתיב", "Typo")).tag("שגיאת כתיב")
                        Text(app.t("שאלה כפולה", "Duplicate question")).tag("שאלה כפולה")
                        Text(app.t("אחר", "Other")).tag("אחר")
                    }
                    TextField(app.t("הערה קצרה (לא חובה)", "Short note (optional)"), text: $reportDetails)
                    if reportError {
                        Text(app.t("שליחת הדיווח נכשלה. אפשר לנסות שוב.", "Could not send the report. Please try again."))
                            .foregroundStyle(.red)
                    }
                }
            }
            .navigationTitle(app.t("דיווח על שאלה", "Report a Question"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    if !reportSent {
                        Button(app.t("ביטול", "Cancel")) { showReportSheet = false }
                            .disabled(reportSubmitting)
                    }
                }
                ToolbarItem(placement: .confirmationAction) {
                    if reportSent {
                        Button(app.t("סיום", "Done")) { showReportSheet = false }
                    } else {
                        Button(app.t("שלח", "Send")) {
                            guard let q = question, !reportSubmitting else { return }
                            reportSubmitting = true
                            reportError = false
                            Task {
                                defer { reportSubmitting = false }
                                do {
                                    try await APIClient.shared.reportQuestion(questionId: q.id, reason: reportReason, details: reportDetails)
                                    reportDetails = ""
                                    reportSent = true
                                } catch {
                                    reportError = true
                                }
                            }
                        }
                        .disabled(reportSubmitting)
                    }
                }
            }
        }
        .interactiveDismissDisabled(reportSubmitting)
        .presentationDetents([.medium])
        .environment(\.layoutDirection, app.layoutDirection)
    }
}

struct MistakeReviewButton: View {
    @EnvironmentObject private var app: AppState
    let questions: [ClientQuestion]
    var round: Int? = nil
    @State private var showReview = false

    var body: some View {
        let missed = DailyPlay.missed(questions)
        if !missed.isEmpty {
            let title = round.map { app.t("חזרה על טעויות בסבב \($0)", "Round \($0) review") }
                ?? app.t("חזרה על טעויות", "Review today's mistakes")
            Button { showReview = true } label: {
                Label("\(title) (\(missed.count))", systemImage: "book")
            }
            .buttonStyle(TactileButtonStyle(fill: AppPalette.surface, lip: AppPalette.lipSoft,
                                            textColor: AppPalette.inkPrimary, border: AppPalette.borderSoft))
            .accessibilityIdentifier("review-mistakes")
            .sheet(isPresented: $showReview) {
                MistakeReview(missed: missed, title: title).environmentObject(app)
                    .environment(\.layoutDirection, app.layoutDirection)
            }
        }
    }
}

private struct MistakeReview: View {
    @EnvironmentObject private var app: AppState
    @Environment(\.dismiss) private var dismiss
    let missed: [ClientQuestion]
    let title: String
    @State private var index = 0

    var body: some View {
        NavigationStack {
            if missed.indices.contains(index) {
                let q = missed[index]
                let options = q.displayOptions(app.isEn)
                VStack(spacing: 12) {
                    ScrollView {
                        VStack(alignment: .leading, spacing: 14) {
                            Text(app.t("שאלה \(q.order) · \(index + 1) מתוך \(missed.count) לחזרה",
                                       "Question \(q.order) · \(index + 1) of \(missed.count)"))
                                .font(.subheadline.weight(.semibold)).foregroundStyle(AppPalette.inkSecondary)
                            Text(q.displayPrompt(app.isEn)).font(.title3.bold())
                            VisualPromptView(visualType: q.visualType, visualPayload: q.visualPayload)
                            if let choice = q.selectedIndex, options.indices.contains(choice), q.timedOut != true {
                                answer(app.t("התשובה שבחרת", "Your answer"), options[choice], AppPalette.wrongSoft)
                            } else {
                                answer(app.t("הזמן נגמר לפני שבחרת תשובה", "Time ran out"), "", AppPalette.wrongSoft)
                            }
                            if let correct = q.correctIndex, options.indices.contains(correct) {
                                answer(app.t("התשובה הנכונה", "Correct answer"), options[correct], AppPalette.correctSoft)
                            }
                            if let explanation = q.displayExplanation(app.isEn) { Text(explanation) }
                            if let source = q.displaySource(app.isEn) {
                                Divider()
                                let label = app.t("מקור: \(source)", "Source: \(source)")
                                if let url = q.sourceUrl, url.scheme == "https" {
                                    Link(label, destination: url).font(.footnote)
                                } else { Text(label).font(.footnote) }
                            }
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding()
                    }
                    .id(q.id)
                    HStack {
                        if index > 0 {
                            Button(app.t("לקודמת", "Previous")) { index -= 1 }
                                .buttonStyle(TactileButtonStyle(fill: AppPalette.surface, lip: AppPalette.lipSoft,
                                                                textColor: AppPalette.inkPrimary, border: AppPalette.borderSoft))
                        }
                        let more = index + 1 < missed.count
                        Button(more ? app.t("לבאה", "Next") : app.t("סיום החזרה", "Done")) {
                            if more { index += 1 } else { dismiss() }
                        }.buttonStyle(TactileButtonStyle())
                    }
                    .padding(.horizontal).padding(.bottom, 8)
                }
                .background(AppPalette.canvas)
                .foregroundStyle(AppPalette.inkPrimary)
                .navigationTitle(title)
                .navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement: .cancellationAction) {
                    Button(app.t("סגירה", "Close")) { dismiss() }
                }}
            }
        }
    }

    private func answer(_ heading: String, _ text: String, _ color: Color) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(heading).font(.subheadline.bold())
            if !text.isEmpty { Text(text).fontWeight(.semibold) }
        }
        .padding(12).frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: 12).fill(color))
    }
}
