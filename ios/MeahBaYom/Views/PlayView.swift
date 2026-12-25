import Combine
import SwiftUI

struct PlayView: View {
    @EnvironmentObject private var app: AppState
    @State var currentOrder: Int
    @State private var turn = QuestionTurn()
    @State private var daily = DailyTurns(owner: "", date: "")
    @State private var turnKey = ""
    @State private var justAnswered = false
    @State private var secondsLeft: Int = 60
    @State private var isSubmitting = false
    @State private var errorMsg: String?
    @State private var roundSummaryNum: Int? = nil
    @State private var showPerfectAlert = false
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
            if let q = question, let progress = app.progress {
                topBar(q: q, progress: progress).disabled(isSubmitting)
                roundStrip(round: q.round, activeOrder: q.order).disabled(isSubmitting)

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
        .sheet(item: Binding(
            get: { roundSummaryNum.map { RoundSummaryID(id: $0) } },
            set: { roundSummaryNum = $0?.id }
        )) { summary in
            roundSummarySheet(roundNum: summary.id)
        }
        .sheet(isPresented: $showReportSheet) {
            reportSheet
        }
        .alert(app.t("מאה מתוך מאה!", "100 out of 100!"), isPresented: $showPerfectAlert) {
            Button(app.t("מעולה", "Awesome")) {}
        } message: {
            Text(app.t("הישג נדיר: ענית נכון על כל 100 השאלות של היום והגעת ל-1,000 נקודות מושלמות.", "Rare achievement: you answered all 100 of today's questions right for a perfect 1,000 points!"))
        }
    }

    private func topBar(q: ClientQuestion, progress: DailyProgress) -> some View {
        HStack(spacing: 8) {
            Button {
                Haptics.light()
                app.activePlayOrder = nil
            } label: {
                Label(app.t("ללוח", "Board"), systemImage: app.isEn ? "chevron.backward" : "chevron.forward")
                    .font(.system(size: 14, weight: .bold))
                    .padding(.horizontal, 12)
                    .padding(.vertical, 7)
                    .background(Capsule().fill(AppPalette.surface).overlay(Capsule().stroke(AppPalette.borderSoft, lineWidth: 1.5)))
            }
            .buttonStyle(.plain)

            Spacer()

            Text(app.t("שאלה \(q.order)/\(app.questions.count)", "Q \(q.order)/\(app.questions.count)"))
                .font(.system(size: 13, weight: .bold))
                .monospacedDigit()
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
                .background(Capsule().fill(AppPalette.surface).overlay(Capsule().stroke(AppPalette.borderSoft, lineWidth: 1.2)))

            Text(app.t("\(progress.score) נק׳", "\(progress.score) pts"))
                .font(.system(size: 13, weight: .bold))
                .monospacedDigit()
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
                .background(Capsule().fill(AppPalette.surface).overlay(Capsule().stroke(AppPalette.borderSoft, lineWidth: 1.2)))

            if progress.currentStreak > 0 {
                Text(app.t("רצף \(progress.currentStreak)", "Streak \(progress.currentStreak)"))
                    .font(.system(size: 13, weight: .bold))
                    .monospacedDigit()
                    .foregroundStyle(AppPalette.accentWarm)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                    .background(Capsule().fill(AppPalette.accentWarmSoft).overlay(Capsule().stroke(AppPalette.accentWarm, lineWidth: 1.2)))
            }
        }
    }

    private func roundStrip(round: Int, activeOrder: Int) -> some View {
        let qs = app.questions.filter { $0.round == round }
        return HStack(spacing: 3) {
            ForEach(qs) { rq in
                let active = rq.order == activeOrder
                let color = rq.isCorrect == true ? AppPalette.correct : AppPalette.wrong
                let status = rq.answered
                    ? (rq.isCorrect == true ? app.t("נכון", "Correct") : app.t("טעות", "Incorrect"))
                    : app.t("ללא תשובה", "Unanswered")
                Button {
                    Haptics.light()
                    currentOrder = rq.order
                } label: {
                    VStack(spacing: 4) {
                        Text("\(rq.order)").font(.system(size: 13, weight: .bold)).monospacedDigit()
                        Capsule().fill(rq.answered ? color : AppPalette.borderSoft).frame(height: 4)
                    }
                    .padding(.horizontal, 3)
                    .frame(maxWidth: .infinity, minHeight: 38)
                    .foregroundStyle(active ? AppPalette.accentPrimary : AppPalette.inkPrimary)
                    .background(RoundedRectangle(cornerRadius: 8).fill(active ? AppPalette.accentPrimarySoft : AppPalette.surface))
                    .overlay(RoundedRectangle(cornerRadius: 8).stroke(active ? AppPalette.accentPrimary : Color.clear, lineWidth: 2))
                }
                .buttonStyle(.plain)
                .accessibilityLabel(app.t("שאלה \(rq.order), \(status)", "Question \(rq.order), \(status)"))
                .accessibilityAddTraits(active ? .isSelected : [])
            }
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
                        .frame(width: geo.size.width * CGFloat(secondsLeft) / 60.0)
                        .animation(.linear(duration: 0.9), value: secondsLeft)
                }
            }
            .frame(height: 4)
            .clipShape(Capsule())
            .opacity(q.answered || turn.choice != nil ? 0 : 1)

            HStack {
                Label(cat.name(app.isEn), systemImage: cat.sfSymbol)
                    .font(.system(size: 12, weight: .bold))
                    .foregroundStyle(.white)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 5)
                    .background(Capsule().fill(Color(hexString: cat.hex)))

                Spacer()

                // Keep the timer slot in the layout while switching its content.
                Text(app.t("60 שנ׳", "60s"))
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

                Text(app.t("סבב \(q.round)", "Round \(q.round)") + " | " + CategoryInfo.difficultyLabel(q.difficulty, en: app.isEn))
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
        .padding(14)
        .background(
            RoundedRectangle(cornerRadius: 18, style: .continuous)
                .fill(AppPalette.surface)
                .overlay(
                    RoundedRectangle(cornerRadius: 18, style: .continuous)
                        .stroke(AppPalette.borderStrong, lineWidth: 2)
                )
        )
    }

    private func answersList(_ q: ClientQuestion) -> some View {
        VStack(spacing: 8) {
            ForEach(0..<min(4, q.displayOptions(app.isEn).count), id: \.self) { idx in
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
                .disabled(q.answered || isSubmitting || turn.choice != nil)
            }
        }
    }

    private func feedbackCard(_ q: ClientQuestion) -> some View {
        let ok = q.isCorrect ?? false
        let timedOut = q.timedOut ?? false
        return VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(ok ? app.t("תשובה נכונה! +10 נקודות", "Correct! +10 points") : timedOut ? app.t("נגמר הזמן! (0 נקודות)", "Time's up! (0 points)") : app.t("לא הפעם", "Not quite"))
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
                    Label(app.t("דווח על טעות", "Report issue"), systemImage: "flag")
                        .font(.system(size: 12, weight: .bold))
                        .foregroundStyle(AppPalette.inkSecondary)
                }
            }

            Button {
                Haptics.light()
                advance(from: q)
            } label: {
                Label(
                    DailyPlay.next(app.questions, after: q, justAnswered: justAnswered) == nil ? app.t("לסיכום סבב \(q.round)", "Round \(q.round) Summary") : app.t("לשאלה הבאה", "Next Question"),
                    systemImage: app.isEn ? "arrow.right" : "arrow.left"
                )
            }
            .buttonStyle(TactileButtonStyle())
            .padding(.top, 2)
        }
        .padding(13)
        .background(
            RoundedRectangle(cornerRadius: 15, style: .continuous)
                .fill(ok ? AppPalette.correctSoft : AppPalette.wrongSoft)
                .overlay(
                    RoundedRectangle(cornerRadius: 15, style: .continuous)
                        .stroke(ok ? AppPalette.correct : AppPalette.wrong, lineWidth: 1.8)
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
        turn.resume(now: Date())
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
        guard let q = question, !q.answered, !isSubmitting, turn.choice == nil,
              roundSummaryNum == nil, !turnKey.isEmpty else { return }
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
              let progress = app.progress, let user = app.user, user.id == daily.owner,
              progress.gameDate == daily.date else { return }
        let timedOut = index == QuestionTurn.timeout
        let key = turnKey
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
                      res.progress.score == res.progress.correctCount * 10 else {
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
                    if count == 1 { FirebaseService.shared.logEvent("game_start", parameters:["mode":"daily"]) }
                    if count % 10 == 0 { FirebaseService.shared.logEvent("round_completed", parameters:["round_number":count/10,"mode":"daily"]) }
                    if count == 100 { FirebaseService.shared.logEvent("game_completed", parameters:["mode":"daily"]) }
                    FirebaseService.shared.logEvent("question_answered", parameters: [
                        "question_order": q.order, "category_id": q.categoryId,
                        "mode":"daily", "is_correct": Int(res.isCorrect ? 1 : 0), "timed_out": Int(timedOut ? 1 : 0)
                    ])
                    if res.progress.answeredCount == app.questions.count && res.progress.score == GameRules.maxScore {
                        showPerfectAlert = true
                    }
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
            roundSummaryNum = q.round
        }
    }

    private func roundSummarySheet(roundNum: Int) -> some View {
        let qs = app.questions.filter { $0.round == roundNum }
        let isDayComplete = (app.progress?.answeredCount ?? 0) >= GameRules.dailyQuestionCount
        let cor = qs.filter { $0.isCorrect ?? false }.count
        return ScrollView {
            VStack(spacing: 16) {
            Text(app.t("סיימת את סבב \(roundNum)", "Round \(roundNum) Complete!"))
                .font(.system(size: 24, weight: .black, design: .rounded))
            Text(app.t("ענית נכון על \(cor) מתוך \(GameRules.questionsPerRound) שאלות בסבב זה.", "You got \(cor) out of \(GameRules.questionsPerRound) questions right in this round."))
                .foregroundStyle(AppPalette.inkSecondary)

            HStack(spacing: 10) {
                summaryBox("+\(cor * 10)", app.t("בסבב זה", "This Round"))
                summaryBox("\(app.progress?.score ?? 0)", app.t("סה״כ היום", "Total Today"))
                summaryBox("\(app.progress?.bestStreak ?? 0)", app.t("רצף שיא", "Best Streak"))
            }

            MistakeReviewButton(questions: qs, round: roundNum)

            if let next = DailyPlay.nextRound(app.questions, after: roundNum) {
                Button(app.t("המשך לסבב \(next.round)", "Continue to Round \(next.round)")) {
                    roundSummaryNum = nil
                    currentOrder = next.order
                }
                .buttonStyle(TactileButtonStyle())
            }

            Button {
                roundSummaryNum = nil
                app.showShareSheet = true
            } label: {
                Label(app.t("שתף ופרסם תוצאה", "Share Score"), systemImage: "square.and.arrow.up")
            }
            .buttonStyle(TactileButtonStyle(fill: AppPalette.surface, lip: AppPalette.lipSoft, textColor: AppPalette.inkPrimary, border: AppPalette.borderSoft))

            Button(isDayComplete ? app.t("חזרה למסך הבית", "Return Home") : app.t("עצור וחזור למסך הבית", "Pause & Return Home")) {
                roundSummaryNum = nil
                app.activePlayOrder = nil
            }
            .foregroundStyle(AppPalette.inkSecondary)
        }
            .padding(22)
        }
        .presentationDetents([.large])
        .environment(\.layoutDirection, app.layoutDirection)
    }

    private func summaryBox(_ value: String, _ label: String) -> some View {
        VStack(spacing: 3) {
            Text(value).font(.system(size: 22, weight: .heavy, design: .rounded)).monospacedDigit()
            Text(label).font(.system(size: 12, weight: .semibold)).foregroundStyle(AppPalette.inkSecondary)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 10)
        .background(RoundedRectangle(cornerRadius: 12).fill(AppPalette.subtle))
    }

    private var reportSheet: some View {
        NavigationStack {
            Form {
                if reportSent {
                    Label(app.t("הדיווח התקבל ונשלח לבדיקה", "Report received for review"), systemImage: "checkmark.circle")
                } else {
                    Picker(app.t("סיבת הדיווח", "Reason"), selection: $reportReason) {
                        Text(app.t("טעות עובדתית בתשובה", "Factual error in answer")).tag("טעות עובדתית בתשובה")
                        Text(app.t("ניסוח לא ברור או שגיאת כתיב", "Unclear wording or typo")).tag("ניסוח לא ברור או שגיאת כתיב")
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

private struct RoundSummaryID: Identifiable {
    let id: Int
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
                MistakeReview(missed: missed, title: title)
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
