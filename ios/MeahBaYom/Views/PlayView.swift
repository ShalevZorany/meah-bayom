import SwiftUI

struct PlayView: View {
    @EnvironmentObject private var app: AppState
    @State var currentOrder: Int
    @State private var secondsLeft: Int = 60
    @State private var isSubmitting = false
    @State private var errorMsg: String?
    @State private var roundSummaryNum: Int? = nil
    @State private var showPerfectAlert = false
    @State private var showReportSheet = false
    @State private var reportReason = "טעות עובדתית בתשובה" // stored value stays Hebrew for the admin queue
    @State private var reportDetails = ""

    private var optionLetters: [String] { app.isEn ? ["A", "B", "C", "D"] : ["א", "ב", "ג", "ד"] }
    private let countdown = Timer.publish(every: 1, on: .main, in: .common).autoconnect()

    private var question: ClientQuestion? {
        app.questions.first(where: { $0.order == currentOrder }) ?? app.questions.first
    }

    var body: some View {
        VStack(spacing: 10) {
            if let q = question, let progress = app.progress {
                topBar(q: q, progress: progress)
                roundStrip(round: q.round, activeOrder: q.order)

                if let errorMsg {
                    Text(errorMsg)
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(AppPalette.wrong)
                        .padding(8)
                        .frame(maxWidth: .infinity)
                        .background(RoundedRectangle(cornerRadius: 10).fill(AppPalette.wrongSoft))
                }

                ScrollView(showsIndicators: false) {
                    VStack(spacing: 10) {
                        questionCard(q)
                        answersList(q)

                        if q.answered {
                            feedbackCard(q)
                                .transition(.opacity)
                        }
                    }
                    .padding(.bottom, 12)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
            }
        }
        .padding(.horizontal, 14)
        .padding(.top, 8)
        .padding(.bottom, 12)
        .background(AppPalette.canvas.ignoresSafeArea())
        .onChange(of: currentOrder) { _, _ in
            secondsLeft = 60
            errorMsg = nil
        }
        .onReceive(countdown) { _ in
            guard let q = question, !q.answered, !isSubmitting, roundSummaryNum == nil else { return }
            if secondsLeft > 1 {
                secondsLeft -= 1
            } else {
                secondsLeft = 0
                Task { await submit(selectedIndex: nil, timedOut: true) }
            }
        }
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
        return HStack(spacing: 4) {
            ForEach(qs) { rq in
                let fill: Color = rq.order == activeOrder
                    ? AppPalette.accentPrimary
                    : !rq.answered ? AppPalette.subtle : (rq.isCorrect ?? false) ? AppPalette.correct : AppPalette.wrong
                Capsule()
                    .fill(fill)
                    .frame(height: rq.order == activeOrder ? 8 : 6)
                    .onTapGesture {
                        Haptics.light()
                        currentOrder = rq.order
                    }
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
            .opacity(q.answered ? 0 : 1)

            HStack {
                Label(cat.name(app.isEn), systemImage: cat.sfSymbol)
                    .font(.system(size: 12, weight: .bold))
                    .foregroundStyle(.white)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 5)
                    .background(Capsule().fill(Color(hexString: cat.hex)))

                Spacer()

                Text(app.t("\(secondsLeft) שנ׳", "\(secondsLeft)s"))
                    .font(.system(size: 12, weight: .heavy, design: .rounded))
                    .monospacedDigit()
                    .foregroundStyle(timerColor)
                    .padding(.horizontal, 9)
                    .padding(.vertical, 4)
                    .background(Capsule().fill(timerColor.opacity(0.14)))
                    .opacity(q.answered ? 0 : 1)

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
                let border: Color = isCorrectOpt ? AppPalette.correct : isWrongChosen ? AppPalette.wrong : AppPalette.borderSoft
                let badgeBg: Color = isCorrectOpt ? AppPalette.correct : isWrongChosen ? AppPalette.wrong : AppPalette.subtle
                let badgeFg: Color = (isCorrectOpt || isWrongChosen) ? .white : AppPalette.inkSecondary

                Button {
                    guard !q.answered && !isSubmitting else { return }
                    Task { await submit(selectedIndex: idx, timedOut: false) }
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

                        Spacer()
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
                .disabled(q.answered || isSubmitting)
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
                    Text(app.t("מקור: \(src)", "Source: \(src)"))
                        .font(.system(size: 11, weight: .medium))
                        .foregroundStyle(AppPalette.inkSecondary)
                }
                Spacer()
                Button {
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
                    q.order % 10 == 0 ? app.t("לסיכום סבב \(q.round)", "Round \(q.round) Summary") : app.t("לשאלה הבאה", "Next Question"),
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

    private func submit(selectedIndex: Int?, timedOut: Bool) async {
        guard let q = question, let progress = app.progress else { return }
        isSubmitting = true
        errorMsg = nil
        do {
            let res = try await APIClient.shared.submitAnswer(
                questionOrder: q.order,
                selectedIndex: selectedIndex,
                timedOut: timedOut,
                gameDate: progress.gameDate
            )
            app.applyAnswerResult(res)
            if res.isCorrect {
                Haptics.success()
            } else {
                Haptics.error()
            }
            FirebaseService.shared.logEvent("question_answered", parameters: [
                "question_order": q.order,
                "category_id": q.categoryId,
                "is_correct": res.isCorrect,
                "timed_out": timedOut
            ])
            if res.progress.answeredCount >= app.questions.count && res.progress.score >= 1000 {
                showPerfectAlert = true
            }
        } catch let err as APIError where err.code == "DAY_ROLLED_OVER" {
            app.activePlayOrder = nil
            await app.loadAll()
        } catch {
            errorMsg = error.localizedDescription
        }
        isSubmitting = false
    }

    private func advance(from q: ClientQuestion) {
        let roundQs = app.questions.filter { $0.round == q.round }
        if q.order % 10 == 0 && roundQs.allSatisfy({ $0.answered }) {
            roundSummaryNum = q.round
            return
        }
        if currentOrder < app.questions.count {
            currentOrder += 1
        } else {
            app.activePlayOrder = nil
        }
    }

    private func roundSummarySheet(roundNum: Int) -> some View {
        let qs = app.questions.filter { $0.round == roundNum }
        let cor = qs.filter { $0.isCorrect ?? false }.count
        return VStack(spacing: 16) {
            Text(app.t("סיימת את סבב \(roundNum)", "Round \(roundNum) Complete!"))
                .font(.system(size: 24, weight: .black, design: .rounded))
            Text(app.t("ענית נכון על \(cor) מתוך 10 שאלות בסבב זה.", "You got \(cor) out of 10 questions right in this round."))
                .foregroundStyle(AppPalette.inkSecondary)

            HStack(spacing: 10) {
                summaryBox("+\(cor * 10)", app.t("בסבב זה", "This Round"))
                summaryBox("\(app.progress?.score ?? 0)", app.t("סה״כ היום", "Total Today"))
                summaryBox("\(app.progress?.bestStreak ?? 0)", app.t("רצף שיא", "Best Streak"))
            }

            if roundNum < 10 {
                Button(app.t("המשך לסבב \(roundNum + 1)", "Continue to Round \(roundNum + 1)")) {
                    roundSummaryNum = nil
                    currentOrder = roundNum * 10 + 1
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

            Button(app.t("עצור וחזור למסך הבית", "Pause & Return Home")) {
                roundSummaryNum = nil
                app.activePlayOrder = nil
            }
            .foregroundStyle(AppPalette.inkSecondary)
        }
        .padding(22)
        .presentationDetents([.medium])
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
                Picker(app.t("סיבת הדיווח", "Reason"), selection: $reportReason) {
                    Text(app.t("טעות עובדתית בתשובה", "Factual error in answer")).tag("טעות עובדתית בתשובה")
                    Text(app.t("ניסוח לא ברור או שגיאת כתיב", "Unclear wording or typo")).tag("ניסוח לא ברור או שגיאת כתיב")
                    Text(app.t("שאלה כפולה", "Duplicate question")).tag("שאלה כפולה")
                    Text(app.t("אחר", "Other")).tag("אחר")
                }
                TextField(app.t("הערה קצרה (לא חובה)", "Short note (optional)"), text: $reportDetails)
            }
            .navigationTitle(app.t("דיווח על שאלה", "Report a Question"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(app.t("ביטול", "Cancel")) { showReportSheet = false }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(app.t("שלח", "Send")) {
                        Task {
                            if let q = question {
                                try? await APIClient.shared.reportQuestion(questionId: q.id, reason: reportReason, details: reportDetails)
                            }
                            reportDetails = ""
                            showReportSheet = false
                        }
                    }
                }
            }
        }
        .presentationDetents([.medium])
        .environment(\.layoutDirection, app.layoutDirection)
    }
}

private struct RoundSummaryID: Identifiable {
    let id: Int
}
