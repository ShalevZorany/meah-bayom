import Combine
import SwiftUI

private struct LivePlayer: Decodable {
  let name, avatar: String
  let score, hits: Int
  let answered: Bool
  let choice: Int?
  let gain: Int?
  let ready: Bool?
  let isHost: Bool?
  let left: Bool?
  let place: Int?
}
private struct LiveMatch: Decodable {
  let mode: String?
  let phase: String
  let match, code, prompt: String?
  let round, selected, correct, outcome, remaining, place, minPlayers, maxPlayers: Int?
  let players: [LivePlayer]?
  let lobby: [LivePlayer]?
  let selfReady, ranked, publicLobby: Bool?
  let options: [String]?
  let quit: Bool?
}
private struct Standing: Decodable {
  let name: String
  let wins, games, rating: Int
}
private struct Update: Decodable {
  let online: Int?
  let duel: LiveMatch?
  let error: String?
  let ranks: [Standing]?
}

@MainActor private final class LiveSession: ObservableObject {
  @Published var online: Int?
  @Published var duel: LiveMatch?
  @Published var ranks = [Standing]()
  @Published var error = ""
  @Published var page = ""
  var until = Date()
  private var roomCode = ""
  private var socket: URLSessionWebSocketTask?

  func listen(english: Bool) async {
    while !Task.isCancelled {
      var req = URLRequest(url: APIClient.shared.liveURL)
      APIClient.tag(&req)
      if let token = KeychainStore.loadToken() {
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
      }
      let ws = URLSession.shared.webSocketTask(with: req)
      socket = ws
      ws.resume()
      let heartbeat = Task {
        while !Task.isCancelled {
          try await Task.sleep(for: .seconds(15))
          try await ws.send(.string(#"{"action":"ping"}"#))
        }
      }
      defer { heartbeat.cancel() }
      await withTaskCancellationHandler {
        do {
          send("lang", ["en": english])
          if !roomCode.isEmpty { send("join", ["code": roomCode, "resume": true]) }
          while !Task.isCancelled {
            let message = try await ws.receive()
            guard socket === ws, !Task.isCancelled else { break }
            guard case .string(let text) = message else { continue }
            let data = try JSONDecoder().decode(Update.self, from: Data(text.utf8))
            if let count = data.online { online = count }
            if let d = data.duel {
              roomCode = d.phase == "waiting" ? (d.code ?? "") : ""
              until = Date().addingTimeInterval(Double(d.remaining ?? 0) / 1000)
              if let game = d.match {
                let metrics = FirebaseService.shared
                let mode = d.mode ?? "unknown"
                if d.phase != "done" { metrics.play(mode,game:game) }
                if d.phase == "ready" { metrics.logEvent("game_start",parameters:["mode":mode,"participants":d.players?.count ?? 0],once:game) }
                if d.phase == "review", let round = d.round {
                  metrics.logEvent("question_answered",parameters:["mode":mode,"question_order":round,"is_correct":d.selected == d.correct ? 1:0,"timed_out":d.selected == nil ? 1:0],once:game+"q"+String(round))
                }
                if d.phase == "done" {
                  metrics.logEvent(d.quit == true || d.players?.first?.left == true ? "game_abandoned":"game_completed",parameters:["mode":mode],once:game+"end")
                  metrics.play(nil)
                }
              }
              duel = d
              page = "duel"
              error = ""
            }
            if let rows = data.ranks {
              ranks = rows
            }
            if let issue = data.error {
              error = issue
              if issue == "code", !roomCode.isEmpty {
                roomCode = ""
                page = ""
                duel = nil
              }
              if issue == "pool" {
                page = ""
                duel = nil
              }
            }
          }
        } catch { ws.cancel(with: .goingAway, reason: nil) }
      } onCancel: {
        ws.cancel(with: .goingAway, reason: nil)
      }
      guard socket === ws else { return }
      online = nil
      if duel?.phase != "done" && page == "duel" && roomCode.isEmpty {
        duel = nil
        page = ""
      }
      try? await Task.sleep(for: .seconds(2))
    }
  }

  func send(_ action: String, _ fields: [String: Any] = [:]) {
    var body = fields
    body["action"] = action
    if let id = duel?.match { body["match"] = id }
    if let round = duel?.round { body["round"] = round }
    guard let data = try? JSONSerialization.data(withJSONObject: body), let ws = socket else {
      return
    }
    Task { try await ws.send(.string(String(decoding: data, as: UTF8.self))) }
  }

  func close() {
    if page == "duel", duel?.phase != "done" { send("leave"); FirebaseService.shared.play(nil) }
    roomCode = ""
    duel = nil
    error = ""
    page = ""
  }
}

struct LiveConnection: ViewModifier {
  @EnvironmentObject private var app: AppState
  @Environment(\.scenePhase) private var phase
  @StateObject private var live = LiveSession()
  func body(content: Content) -> some View {
    content.environmentObject(live)
      .task(id: "\(app.user?.id ?? "")-\(app.isEn)-\(phase == .background)") {
        if phase != .background { await live.listen(english: app.isEn) }
      }
  }
}

struct LiveView: View {
  @EnvironmentObject private var app: AppState
  @EnvironmentObject private var live: LiveSession
  @State private var expanded = false
  @State private var period = "all"
  @State private var code = ""
  @State private var confirmExit = false
  @State private var copiedCode = false
  private func t(_ he: String, _ en: String) -> String { app.t(he, en) }
  private var letters: [String] { app.isEn ? ["A", "B", "C", "D"] : ["א", "ב", "ג", "ד"] }
  private func result(_ n: Int) -> String {
    n > 0 ? t("ניצחת!", "You won!") : n < 0 ? t("הפסדת", "You lost") : t("תיקו", "Draw")
  }
  private var issue: String {
    if live.error == "code" {
      return t("הקוד שגוי או שהחדר נסגר", "Invalid or expired code")
    }
    if live.error == "full" {
      return t("החדר מלא (עד 4 שחקנים)", "Room is full (up to 4 players)")
    }
    return t("לא ניתן להצטרף כרגע", "Unable to join")
  }
  private func table() {
    live.duel = nil
    live.page = "table"
    live.send("table", ["period": period])
  }

  private var multiplayerBar: some View {
    VStack(spacing: 9) {
      Button { expanded.toggle() } label: {
        HStack(spacing: 8) {
          Circle().fill(AppPalette.correct).frame(width: 8, height: 8)
          Label(t("משחק ברשת", "Online play"), systemImage: "person.2.fill")
            .font(.subheadline.weight(.bold))
          Spacer()
          Text(presenceShort)
            .font(.caption.weight(.semibold))
            .foregroundStyle(AppPalette.inkSecondary)
          Image(systemName: expanded ? "chevron.up" : "chevron.down")
            .font(.caption.weight(.bold))
            .foregroundStyle(AppPalette.inkSecondary)
        }.frame(minHeight: 28).contentShape(Rectangle())
      }.buttonStyle(.plain)
      if expanded {
      HStack(spacing: 8) {
        action(t("יריב אקראי", "Random match"), icon: "play.fill", primary: true) {
          if app.user == nil { app.showAuthSheet = true } else { live.send("join") }
        }
        action(t("חדר פרטי", "Private room"), icon: "lock.fill") {
          if app.user == nil { app.showAuthSheet = true } else { live.page = "invite" }
        }
        action(t("דירוג רשת", "Rankings"), icon: "trophy.fill", action: table)
      }
      }
      if !live.error.isEmpty && live.page.isEmpty {
        Text(issue).font(.footnote.weight(.semibold)).foregroundStyle(AppPalette.wrong)
      }
    }
    .padding(.horizontal, 14)
    .padding(.vertical, 9)
    .background(
      RoundedRectangle(cornerRadius: expanded ? 18 : 999, style: .continuous)
        .fill(AppPalette.surface)
        .overlay(
          RoundedRectangle(cornerRadius: expanded ? 18 : 999, style: .continuous)
            .stroke(AppPalette.borderSoft, lineWidth: 1)
        )
    )
    .frame(maxWidth: 430)
    .disabled(live.online == nil)
    .opacity(live.online == nil ? 0.72 : 1)
  }

  private var presenceShort: String {
    guard let n = live.online else { return t("מתחבר...", "Connecting...") }
    return t(n == 1 ? "מחובר 1" : "\(n) מחוברים", n == 1 ? "1 online" : "\(n) online")
  }

  private func action(_ title: String, icon: String, primary: Bool = false, action: @escaping () -> Void) -> some View {
    Button(action: action) {
      VStack(spacing: 4) {
        Image(systemName: icon).font(.system(size: 15, weight: .bold))
        Text(title).font(.system(size: 13, weight: .bold, design: .rounded))
          .lineLimit(1).minimumScaleFactor(0.72)
      }
      .frame(maxWidth: .infinity, minHeight: 52)
      .foregroundStyle(primary ? AppPalette.accentPrimary : AppPalette.inkPrimary)
      .background(
        RoundedRectangle(cornerRadius: 12, style: .continuous)
          .fill(primary ? AppPalette.accentPrimarySoft : AppPalette.subtle)
          .overlay(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
              .stroke(primary ? AppPalette.accentPrimary.opacity(0.35) : AppPalette.borderSoft, lineWidth: 1)
          )
      )
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
  }

  private var screenTitle: String {
    if live.page == "invite" { return t("חדר פרטי", "Private room") }
    if live.page == "table" { return t("מובילי הרשת", "Online rankings") }
    return t("משחק ברשת", "Online match")
  }

  var body: some View {
    multiplayerBar
      .onChange(of: app.pendingChallenge, initial: true) { _, pending in
        guard pending else { return }
        app.pendingChallenge = false
        if app.user == nil {
          app.showAuthSheet = true
        } else if live.online != nil {
          live.send("join", ["private": true])
        } else {
          live.page = "invite"
        }
      }
      .fullScreenCover(
        isPresented: Binding(get: { !live.page.isEmpty }, set: { if !$0 { live.close() } })
      ) {
        VStack(spacing: 0) {
          // Cohesive sticky top bar
          HStack {
            Label(screenTitle, systemImage: "person.2.fill")
              .font(.system(size: 17, weight: .black, design: .rounded))
              .foregroundStyle(AppPalette.inkPrimary)
            Spacer()
            Button {
              if live.duel?.match != nil && live.duel?.phase != "done" {
                confirmExit = true
              } else {
                live.close()
              }
            } label: {
              Text(live.duel?.match != nil && live.duel?.phase != "done" ? t("פרישה", "Leave") : t("סגירה", "Close"))
                .font(.system(size: 13, weight: .bold))
                .foregroundStyle(AppPalette.inkPrimary)
                .padding(.horizontal, 12)
                .padding(.vertical, 7)
                .background(
                  RoundedRectangle(cornerRadius: 10, style: .continuous)
                    .fill(AppPalette.surface)
                    .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).stroke(AppPalette.borderSoft, lineWidth: 1.5))
                )
            }
            .buttonStyle(.plain)
          }
          .padding(.horizontal, 14)
          .padding(.vertical, 10)
          .background(AppPalette.canvas)
          .overlay(Divider(), alignment: .bottom)

          ScrollView {
            VStack(spacing: 12) {
              if live.online == nil {
                HStack(spacing: 8) {
                  ProgressView().controlSize(.small)
                  Text(t("מתחבר מחדש...", "Reconnecting...")).font(.system(size: 13, weight: .bold))
                }
                .foregroundStyle(AppPalette.inkPrimary)
                .padding(10)
                .frame(maxWidth: .infinity)
                .background(RoundedRectangle(cornerRadius: 12).fill(AppPalette.accentPrimarySoft))
              }
              if !live.error.isEmpty {
                Text(issue)
                  .font(.system(size: 13, weight: .bold))
                  .foregroundStyle(AppPalette.wrong)
                  .padding(10)
                  .frame(maxWidth: .infinity)
                  .background(RoundedRectangle(cornerRadius: 12).fill(AppPalette.wrongSoft).overlay(RoundedRectangle(cornerRadius: 12).stroke(AppPalette.wrong, lineWidth: 1.2)))
              }

              if live.page == "invite" {
                inviteSection
              } else if live.page == "table" {
                standings
              } else if let d = live.duel {
                game(d)
              }
            }
            .padding(14)
          }
        }
        .background(AppPalette.canvas.ignoresSafeArea())
        .environment(\.layoutDirection, app.layoutDirection)
        .confirmationDialog(
          t("פרישה תיחשב להפסד. לפרוש?", "Leaving counts as a loss. Leave?"),
          isPresented: $confirmExit, titleVisibility: .visible
        ) {
          Button(t("פרישה", "Leave"), role: .destructive) { live.close() }
        }
      }
  }

  private var inviteSection: some View {
    VStack(spacing: 12) {
      VStack(spacing: 12) {
        ZStack {
          RoundedRectangle(cornerRadius: 16, style: .continuous)
            .fill(AppPalette.accentPrimarySoft)
            .frame(width: 56, height: 56)
            .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(AppPalette.accentPrimary, lineWidth: 1.5))
          Image(systemName: "lock.fill")
            .font(.system(size: 24, weight: .bold))
            .foregroundStyle(AppPalette.accentPrimary)
        }
        Text(t("חדר פרטי ל-2 עד 4 שחקנים", "Private room for 2-4 players"))
          .font(.system(size: 20, weight: .black, design: .rounded))
          .foregroundStyle(AppPalette.inkPrimary)
        Text(t("צרו חדר פרטי ושתפו את הקוד עם חברים. כשכולם לוחצים \"מוכן\" המשחק מתחיל יחד.", "Create a private room and share the code. Once everyone taps Ready, the match starts together."))
          .font(.system(size: 14))
          .foregroundStyle(AppPalette.inkSecondary)
          .multilineTextAlignment(.center)
        Button {
          Haptics.medium()
          live.send("join", ["private": true])
        } label: {
          Label(t("יצירת חדר והזמנת חברים", "Create a room"), systemImage: "play.fill")
        }
        .buttonStyle(TactileButtonStyle())
      }
      .padding(18)
      .background(
        RoundedRectangle(cornerRadius: 18, style: .continuous)
          .fill(AppPalette.surface)
          .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).stroke(AppPalette.borderSoft, lineWidth: 1.5))
      )

      VStack(spacing: 12) {
        Text(t("או הצטרפות עם קוד", "or join with a code"))
          .font(.system(size: 13, weight: .bold))
          .foregroundStyle(AppPalette.inkSecondary)
        TextField(t("הזינו קוד חדר", "Enter room code"), text: $code)
          .font(.system(size: 18, weight: .bold, design: .monospaced))
          .multilineTextAlignment(.center)
          .textInputAutocapitalization(.never)
          .autocorrectionDisabled()
          .environment(\.layoutDirection, .leftToRight)
          .padding(12)
          .background(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
              .fill(AppPalette.canvas)
              .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(AppPalette.borderSoft, lineWidth: 1.5))
          )
        Button {
          Haptics.light()
          live.send("join", ["code": code.lowercased().trimmingCharacters(in: .whitespacesAndNewlines)])
        } label: {
          Text(t("הצטרפות לחדר", "Join room"))
        }
        .buttonStyle(TactileButtonStyle(fill: AppPalette.surface, lip: AppPalette.lipSoft, textColor: AppPalette.inkPrimary, border: AppPalette.borderSoft))
        .disabled(code.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        .opacity(code.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? 0.55 : 1)
      }
      .padding(18)
      .background(
        RoundedRectangle(cornerRadius: 18, style: .continuous)
          .fill(AppPalette.surface)
          .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).stroke(AppPalette.borderSoft, lineWidth: 1.5))
      )
    }
  }

  @ViewBuilder private func roundResult(_ d: LiveMatch) -> some View {
    let gain = d.players?.first?.gain ?? 0
    if gain > 0 {
      HStack(spacing: 5) {
        Image(systemName: "checkmark")
        Text("10")
        Text("+").foregroundStyle(AppPalette.inkSecondary)
        Image(systemName: "bolt.fill").foregroundStyle(AppPalette.accentWarm)
        Text("\(gain - 10)")
      }
      .font(.system(size: 13, weight: .heavy, design: .rounded))
      .monospacedDigit()
      .foregroundStyle(AppPalette.correct)
      .environment(\.layoutDirection, .leftToRight)
      .accessibilityElement(children: .ignore)
      .accessibilityLabel(t("תשובה נכונה, 10 נקודות ועוד \(gain - 10) על מהירות", "Correct, 10 points plus \(gain - 10) for speed"))
    } else {
      Text(d.selected == nil ? t("נגמר הזמן", "Time’s up") : t("לא נכון", "Incorrect"))
        .font(.system(size: 13, weight: .bold))
        .foregroundStyle(AppPalette.wrong)
    }
  }

  @ViewBuilder private func playerStatus(_ p: LivePlayer, phase: String, isSelf: Bool = false, correct: Int? = nil) -> some View {
    if phase == "review", p.left != true {
      let gain = p.gain ?? 0
      HStack(spacing: 4) {
        Text(verbatim: "+\(gain)")
          .font(.system(size: 13, weight: .heavy, design: .rounded))
          .monospacedDigit()
          .environment(\.layoutDirection, .leftToRight)
          .foregroundStyle(gain > 0 ? AppPalette.correct : AppPalette.inkSecondary)
          .padding(.horizontal, 8)
          .frame(height: 22)
          .background(Capsule().fill(gain > 0 ? AppPalette.correctSoft : AppPalette.subtle))
        if !isSelf {
          let label: String = {
            if let c = p.choice, c >= 0, c < letters.count {
              return t("ענה: \(letters[c])", "Picked: \(letters[c])")
            }
            return t("לא ענה", "No answer")
          }()
          let color: Color = {
            guard let c = p.choice, let right = correct else { return AppPalette.inkSecondary }
            return c == right ? AppPalette.correct : AppPalette.wrong
          }()
          let bg: Color = {
            guard let c = p.choice, let right = correct else { return AppPalette.subtle }
            return c == right ? AppPalette.correctSoft : AppPalette.wrongSoft
          }()
          Text(label)
            .font(.system(size: 11, weight: .heavy))
            .foregroundStyle(color)
            .padding(.horizontal, 7)
            .frame(height: 22)
            .background(Capsule().fill(bg))
            .lineLimit(1)
        }
      }
    } else {
      Text(p.left == true ? t("פרש", "Left") : phase == "done"
        ? "\(p.place.map { "#\($0) · " } ?? "")\(p.hits)/10"
        : phase == "ready" ? t("מוכן", "Ready") : p.answered ? t("ענה", "Answered") : t("חושב...", "Thinking..."))
        .font(.system(size: 11, weight: .bold))
        .foregroundStyle(p.answered && phase == "play" && p.left != true ? AppPalette.correct : AppPalette.inkSecondary)
        .padding(.horizontal, 8)
        .frame(height: 22)
        .background(Capsule().fill(AppPalette.canvas.opacity(0.75)))
    }
  }

  @ViewBuilder private func game(_ d: LiveMatch) -> some View {
    if d.phase == "waiting" {
      let members = d.lobby ?? []
      let maxP = d.maxPlayers ?? 4
      let minP = d.minPlayers ?? 2
      let readyCount = members.filter { $0.ready == true }.count
      let selfReady = d.selfReady == true
      let slotCount = max(maxP, members.count)
      let isPublicLobby = d.publicLobby == true
      let isPrivateLobby = d.code != nil && !isPublicLobby
      let hasLobby = isPublicLobby || isPrivateLobby

      VStack(spacing: 14) {
        ProgressView()
          .tint(AppPalette.accentPrimary)
          .scaleEffect(1.15)
        Text(isPublicLobby
          ? t("חדר אקראי (עד 4 שחקנים)", "Random room (up to 4 players)")
          : isPrivateLobby
            ? t("לובי החדר הפרטי", "Private room lobby")
            : t("מחפש יריב...", "Finding an opponent..."))
          .font(.system(size: 21, weight: .black, design: .rounded))
          .foregroundStyle(AppPalette.inkPrimary)

        if isPublicLobby {
          Text(t(
            "משחק מדורג. ברגע שכולם בחדר לוחצים \"מוכן\" (לפחות 2 שחקנים) המשחק מתחיל.",
            "Ranked match. Once everyone in the room taps Ready (min 2 players), the game starts."
          ))
          .font(.system(size: 13))
          .foregroundStyle(AppPalette.inkSecondary)
          .multilineTextAlignment(.center)
        }

        if isPrivateLobby, let key = d.code, !key.isEmpty {
          Text(key)
            .font(.system(size: 26, weight: .black, design: .monospaced))
            .tracking(3)
            .textSelection(.enabled)
            .foregroundStyle(AppPalette.accentPrimary)
            .frame(maxWidth: .infinity)
            .padding(.vertical, 13)
            .background(
              RoundedRectangle(cornerRadius: 14, style: .continuous)
                .fill(AppPalette.accentPrimarySoft)
                .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(AppPalette.accentPrimary, style: StrokeStyle(lineWidth: 2, dash: [6])))
            )
            .environment(\.layoutDirection, .leftToRight)

          HStack(spacing: 8) {
            if let url = URL(string: "https://meah-bayom.connection-lab-il.workers.dev/?duel=" + key + "&src=challenge") {
              ShareLink(item: url, message: Text(t("קוד החדר במשחק מאה ביום", "Room code") + " " + key)) {
                Label(t("הזמנת חברים", "Invite friends"), systemImage: "square.and.arrow.up")
              }
              .buttonStyle(TactileButtonStyle(fill: AppPalette.surface, lip: AppPalette.lipSoft, textColor: AppPalette.inkPrimary, border: AppPalette.borderSoft))
            }
            Button {
              UIPasteboard.general.string = key
              FirebaseService.shared.logEvent("share",parameters:["mode":"private"])
              Haptics.success()
              copiedCode = true
            } label: {
              Label(copiedCode ? t("הועתק", "Copied") : t("קוד", "Code"), systemImage: copiedCode ? "checkmark" : "doc.on.doc")
            }
            .buttonStyle(TactileButtonStyle(fill: AppPalette.surface, lip: AppPalette.lipSoft, textColor: AppPalette.inkPrimary, border: AppPalette.borderSoft))
            .frame(maxWidth: 112)
          }
        }

        if hasLobby {
          HStack {
            Text(t("\(members.count)/\(maxP) שחקנים בחדר", "\(members.count)/\(maxP) players joined"))
            Spacer()
            Text(t("\(readyCount)/\(members.count) מוכנים", "\(readyCount)/\(members.count) ready"))
              .monospacedDigit()
          }
          .font(.system(size: 12, weight: .bold))
          .foregroundStyle(AppPalette.inkSecondary)

          LazyVGrid(columns: [GridItem(.flexible(), spacing: 8), GridItem(.flexible(), spacing: 8)], spacing: 8) {
            // Keep one stable, unique ID per seat as players join and leave.
            ForEach(0..<slotCount, id: \.self) { i in
              if i < members.count {
                let m = members[i]
                let isReady = m.ready == true
                VStack(spacing: 5) {
                  AvatarBadgeView(avatarId: m.avatar, size: 32)
                  Text(m.name + (m.isHost == true && isPrivateLobby ? t(" (מארח)", " (Host)") : ""))
                    .font(.system(size: 13, weight: .heavy, design: .rounded))
                    .lineLimit(1)
                  Text(isReady ? t("מוכן!", "Ready!") : t("ממתין", "Waiting"))
                    .font(.system(size: 11, weight: .heavy))
                    .foregroundStyle(isReady ? .white : AppPalette.inkSecondary)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 2)
                    .background(Capsule().fill(isReady ? AppPalette.correct : AppPalette.subtle))
                }
                .padding(10)
                .frame(maxWidth: .infinity, minHeight: 96)
                .background(
                  RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .fill(isReady ? AppPalette.correctSoft : AppPalette.canvas)
                    .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(isReady ? AppPalette.correct : AppPalette.borderSoft, lineWidth: 1.5))
                )
              } else {
                VStack {
                  Text(t("מקום פנוי", "Open slot"))
                    .font(.system(size: 12, weight: .bold))
                    .foregroundStyle(AppPalette.inkSecondary)
                }
                .frame(maxWidth: .infinity, minHeight: 96)
                .background(
                  RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .fill(AppPalette.canvas.opacity(0.6))
                    .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(AppPalette.borderSoft, style: StrokeStyle(lineWidth: 1.5, dash: [5])))
                )
              }
            }
          }

          Button {
            Haptics.medium()
            live.send("ready", ["ready": !selfReady])
          } label: {
            Label(
              selfReady ? t("ביטול מוכנות", "Cancel ready") : t("מוכן!", "Ready!"),
              systemImage: selfReady ? "xmark.circle" : "checkmark.circle.fill"
            )
          }
          .buttonStyle(
            TactileButtonStyle(
              fill: selfReady ? AppPalette.surface : AppPalette.correct,
              lip: selfReady ? AppPalette.lipSoft : AppPalette.correct.opacity(0.75),
              textColor: selfReady ? AppPalette.inkPrimary : .white,
              border: selfReady ? AppPalette.borderSoft : AppPalette.correct
            )
          )

          if members.count < minP {
            Text(t("צריך לפחות 2 שחקנים בחדר. המשחק יתחיל אוטומטית כשכולם ילחצו \"מוכן\".", "Need at least 2 players. The game starts automatically once everyone taps Ready."))
              .font(.system(size: 12))
              .foregroundStyle(AppPalette.inkSecondary)
              .multilineTextAlignment(.center)
          }
        }

        Text(t(
          "לכל שאלה 30 שניות. תשובה נכונה שווה 10 נקודות ועוד נקודה לכל שנייה שנותרה. אחרת מקבלים 0.",
          "30 seconds per question. Correct answers earn 10 points plus one per second left. Otherwise, zero."
        ))
        .font(.system(size: 13))
        .foregroundStyle(AppPalette.inkSecondary)
        .multilineTextAlignment(.center)
        .padding(12)
        .frame(maxWidth: .infinity)
        .background(RoundedRectangle(cornerRadius: 12).fill(AppPalette.subtle))

        Button(hasLobby ? t("יציאה מהחדר", "Leave room") : t("ביטול חיפוש", "Cancel")) {
          live.close()
        }
        .buttonStyle(TactileButtonStyle(fill: AppPalette.surface, lip: AppPalette.lipSoft, textColor: AppPalette.inkPrimary, border: AppPalette.borderSoft))
      }
      .padding(16)
      .background(
        RoundedRectangle(cornerRadius: 18, style: .continuous)
          .fill(AppPalette.surface)
          .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).stroke(AppPalette.borderSoft, lineWidth: 1.5))
      )
    }

    if let players = d.players {
      LazyVGrid(columns: [GridItem(.flexible(), spacing: 8), GridItem(.flexible(), spacing: 8)], spacing: 8) {
        ForEach(players.indices, id: \.self) { i in
          let p = players[i]
          let isSelf = i == 0
          let isLeft = p.left == true
          VStack(spacing: 4) {
            AvatarBadgeView(avatarId: p.avatar, size: 32)
            Text(p.name + (isSelf ? t(" (אני)", " (me)") : ""))
              .font(.system(size: 13, weight: .heavy, design: .rounded))
              .lineLimit(1)
            Text("\(p.score)")
              .lineLimit(1).minimumScaleFactor(0.75)
              .font(.system(size: 24, weight: .black, design: .rounded))
              .monospacedDigit()
            playerStatus(p, phase: d.phase, isSelf: isSelf, correct: d.correct)
          }
          .padding(.vertical, 10)
          .padding(.horizontal, 8)
          .frame(maxWidth: .infinity)
          .opacity(isLeft ? 0.55 : 1)
          .background(
            RoundedRectangle(cornerRadius: 16, style: .continuous)
              .fill(isSelf ? AppPalette.accentPrimarySoft : AppPalette.surface)
              .overlay(
                RoundedRectangle(cornerRadius: 16, style: .continuous)
                  .stroke(isSelf ? AppPalette.accentPrimary : AppPalette.borderSoft, lineWidth: 1.6)
              )
          )
        }
      }

      if let outcome = d.outcome {
        let heading: String = {
          if players.count > 2, let place = d.place {
            if outcome > 0 { return t("ניצחת! מקום 1", "You won! #1") }
            if outcome == 0 { return t("תיקו במקום הראשון!", "Tied for 1st!") }
            return t("סיימת במקום \(place)", "Finished #\(place)")
          }
          return result(outcome)
        }()
        VStack(spacing: 12) {
          ZStack {
            RoundedRectangle(cornerRadius: 16, style: .continuous)
              .fill(outcome > 0 ? AppPalette.correctSoft : outcome < 0 ? AppPalette.wrongSoft : AppPalette.accentWarmSoft)
              .frame(width: 56, height: 56)
            Image(systemName: outcome > 0 ? "trophy.fill" : outcome < 0 ? "flag.fill" : "equal.circle.fill")
              .font(.system(size: 24, weight: .bold))
              .foregroundStyle(outcome > 0 ? AppPalette.correct : outcome < 0 ? AppPalette.wrong : AppPalette.accentWarm)
          }
          Text(heading).font(.system(size: 25, weight: .black, design: .rounded))
          let rankedPlayers = players.sorted { ($0.place ?? 99) < ($1.place ?? 99) || ($0.place == $1.place && $0.score > $1.score) }
          if rankedPlayers.count >= 2 {
            let winner = rankedPlayers[0]
            let runnerUp = rankedPlayers[1]
            let diff = winner.score - runnerUp.score
            let isDraw = winner.place == runnerUp.place
            let diffText = diff == 1 ? t("נקודה אחת", "1 point") : t("\(diff) נקודות", "\(diff) points")
            VStack(spacing: 3) {
              Text(isDraw
                ? t("תיקו מוחלט בהפרש של 0 נקודות", "Exact tie - 0 point difference")
                : diff > 0
                  ? outcome > 0
                    ? t("המנצח: \(winner.name) (אתם) - ב-\(diffText) יותר", "Winner: \(winner.name) (you) by \(diffText)")
                    : t("המנצח: \(winner.name) - ב-\(diffText) יותר", "Winner: \(winner.name) by \(diffText)")
                  : t("המנצח: \(winner.name) - הכרעה בשוויון נקודות", "Winner: \(winner.name) on tiebreaker"))
                .font(.system(size: 15, weight: .black, design: .rounded))
                .foregroundStyle(AppPalette.inkPrimary)
                .multilineTextAlignment(.center)
              Text(players.count > 2
                ? t("מקום 1: \(winner.score) נק׳ · מקום 2: \(runnerUp.score) נק׳ (הפרש: \(diff))", "1st: \(winner.score) pts · 2nd: \(runnerUp.score) pts (diff: \(diff))")
                : t("\(winner.score) מול \(runnerUp.score) נק׳ (הפרש: \(diff))", "\(winner.score) vs \(runnerUp.score) pts (diff: \(diff))"))
                .font(.system(size: 13, weight: .bold))
                .monospacedDigit()
                .foregroundStyle(AppPalette.inkSecondary)
                .multilineTextAlignment(.center)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .frame(maxWidth: .infinity)
            .background(
              RoundedRectangle(cornerRadius: 13, style: .continuous)
                .fill(AppPalette.subtle)
                .overlay(RoundedRectangle(cornerRadius: 13, style: .continuous).stroke(AppPalette.borderSoft, lineWidth: 1.5))
            )
          }
          if let ranked = d.ranked {
            Text(ranked ? t("משחק מדורג", "Ranked") : t("ללא דירוג", "Unranked"))
              .font(.system(size: 14, weight: .semibold))
              .foregroundStyle(AppPalette.inkSecondary)
          }
          if d.quit == true {
            Text(t("שחקן עזב את המשחק", "A player left the match"))
              .font(.system(size: 14))
              .foregroundStyle(AppPalette.inkSecondary)
          }
          if players.count == 2 {
            Button(t("משחק חוזר ללא דירוג", "Unranked rematch")) { live.send("join", ["again": true]) }
              .buttonStyle(TactileButtonStyle())
          }
          Button(t("חדר פרטי חדש (2-4)", "New private room (2-4)")) {
            live.duel = nil
            live.page = "invite"
          }
          .buttonStyle(TactileButtonStyle(
            fill: players.count == 2 ? AppPalette.surface : AppPalette.accentPrimary,
            lip: players.count == 2 ? AppPalette.lipSoft : AppPalette.accentPrimaryDark,
            textColor: players.count == 2 ? AppPalette.inkPrimary : .white,
            border: players.count == 2 ? AppPalette.borderSoft : AppPalette.accentPrimaryDark
          ))
          Button(t("חיפוש יריב אקראי", "Find random opponent")) { live.send("join") }
            .buttonStyle(TactileButtonStyle(fill: AppPalette.surface, lip: AppPalette.lipSoft, textColor: AppPalette.inkPrimary, border: AppPalette.borderSoft))
          Button(t("דירוג רשת", "Rankings"), action: table)
            .buttonStyle(TactileButtonStyle(fill: AppPalette.surface, lip: AppPalette.lipSoft, textColor: AppPalette.inkPrimary, border: AppPalette.borderSoft))
        }
        .padding(18)
        .background(
          RoundedRectangle(cornerRadius: 18, style: .continuous)
            .fill(AppPalette.surface)
            .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).stroke(AppPalette.borderSoft, lineWidth: 1.5))
        )
      } else {
        TimelineView(.periodic(from: .now, by: 0.25)) { context in
          let seconds = max(0, Int(ceil(live.until.timeIntervalSince(context.date))))
          let timerColor: Color = seconds <= 7 ? AppPalette.wrong : seconds <= 15 ? AppPalette.accentWarm : AppPalette.accentPrimary
          if d.phase == "ready" {
            VStack(spacing: 10) {
              ProgressView().tint(AppPalette.accentPrimary)
              Text(t("מתחילים בעוד ", "Starting in ") + "\(seconds)")
                .font(.system(size: 22, weight: .black, design: .rounded))
                .monospacedDigit()
            }
            .padding(24)
            .frame(maxWidth: .infinity)
            .background(RoundedRectangle(cornerRadius: 18).fill(AppPalette.surface).overlay(RoundedRectangle(cornerRadius: 18).stroke(AppPalette.borderSoft, lineWidth: 1.5)))
          } else {
            VStack(spacing: 10) {
              VStack(alignment: .leading, spacing: 10) {
                GeometryReader { geo in
                  ZStack(alignment: .leading) {
                    Capsule().fill(AppPalette.subtle)
                    Capsule().fill(timerColor)
                      .frame(width: geo.size.width * min(1, CGFloat(seconds) / 30.0))
                  }
                }
                .frame(height: 5)
                .opacity(d.phase == "review" ? 0 : 1)

                HStack {
                  Text(t("שאלה ", "Question ") + "\(d.round ?? 1)/10")
                    .font(.system(size: 12, weight: .bold))
                    .foregroundStyle(AppPalette.inkSecondary)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 4)
                    .background(Capsule().fill(AppPalette.subtle))
                  Spacer()
                  if d.phase == "review" {
                    roundResult(d)
                  } else {
                    Text("\(seconds) " + t("שנ׳", "s"))
                      .font(.system(size: 12, weight: .heavy, design: .rounded))
                      .monospacedDigit()
                      .foregroundStyle(timerColor)
                      .padding(.horizontal, 10)
                      .padding(.vertical, 4)
                      .background(Capsule().fill(timerColor.opacity(0.14)))
                  }
                }

                if let prompt = d.prompt {
                  Text(prompt)
                    .font(.system(size: 19, weight: .bold, design: .rounded))
                    .foregroundStyle(AppPalette.inkPrimary)
                    .fixedSize(horizontal: false, vertical: true)
                }
              }
              .padding(14)
              .background(
                RoundedRectangle(cornerRadius: 18, style: .continuous)
                  .fill(AppPalette.surface)
                  .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).stroke(AppPalette.borderStrong, lineWidth: 2))
              )

              if let options = d.options {
                VStack(spacing: 8) {
                  ForEach(options.indices, id: \.self) { i in
                    let isRight = d.correct == i
                    let isChosen = d.selected == i
                    let isWrong = isChosen && d.correct != nil && !isRight
                    let bg: Color = isRight ? AppPalette.correctSoft : isWrong ? AppPalette.wrongSoft : isChosen ? AppPalette.accentPrimarySoft : AppPalette.surface
                    let border: Color = isRight ? AppPalette.correct : isWrong ? AppPalette.wrong : isChosen ? AppPalette.accentPrimary : AppPalette.borderSoft
                    let badgeBg: Color = isRight ? AppPalette.correct : isWrong ? AppPalette.wrong : isChosen ? AppPalette.accentPrimary : AppPalette.subtle
                    let badgeFg: Color = (isRight || isWrong || isChosen) ? .white : AppPalette.inkSecondary

                    let rivalPicks = d.phase == "review"
                      ? (d.players?.dropFirst().filter { $0.left != true && $0.choice == i } ?? [])
                      : []
                    Button {
                      Haptics.light()
                      live.send("answer", ["choice": i])
                    } label: {
                      HStack(spacing: 12) {
                        Text(letters[i])
                          .font(.system(size: 14, weight: .heavy, design: .rounded))
                          .foregroundStyle(badgeFg)
                          .frame(width: 30, height: 30)
                          .background(RoundedRectangle(cornerRadius: 8, style: .continuous).fill(badgeBg))
                        Text(options[i])
                          .font(.system(size: 16, weight: .semibold))
                          .foregroundStyle(AppPalette.inkPrimary)
                          .multilineTextAlignment(.leading)
                        Spacer(minLength: 0)
                        if !rivalPicks.isEmpty {
                          VStack(alignment: .trailing, spacing: 3) {
                            ForEach(Array(rivalPicks.enumerated()), id: \.offset) { _, p in
                              HStack(spacing: 4) {
                                AvatarBadgeView(avatarId: p.avatar, size: 16)
                                Text(p.name)
                                  .font(.system(size: 11, weight: .heavy))
                                  .foregroundStyle(AppPalette.inkPrimary)
                                  .lineLimit(1)
                              }
                              .padding(.horizontal, 6)
                              .padding(.vertical, 2)
                              .background(
                                Capsule()
                                  .fill(AppPalette.canvas)
                                  .overlay(Capsule().stroke(AppPalette.borderSoft, lineWidth: 1))
                              )
                            }
                          }
                        }
                      }
                      .padding(.horizontal, 12)
                      .padding(.vertical, 11)
                      .background(
                        RoundedRectangle(cornerRadius: 14, style: .continuous)
                          .fill(bg)
                          .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(border, lineWidth: isRight || isWrong || isChosen ? 2 : 1.5))
                      )
                    }
                    .buttonStyle(.plain)
                    .disabled(d.selected != nil || d.phase != "play" || live.online == nil)
                  }
                }
              }

              if d.selected != nil && d.phase == "play" {
                Text(t("ממתינים לשאר השחקנים...", "Waiting for other players…"))
                  .font(.system(size: 13, weight: .bold))
                  .foregroundStyle(AppPalette.inkPrimary)
                  .padding(10)
                  .frame(maxWidth: .infinity)
                  .background(RoundedRectangle(cornerRadius: 12).fill(AppPalette.accentPrimarySoft))
              }
            }
          }
        }
      }
    }
  }

  @ViewBuilder private var standings: some View {
    VStack(spacing: 10) {
      Text(t("הדירוג לפי סך הנקודות מול יריבים אקראיים, ללא משחקים חוזרים.", "Total points against random opponents, excluding rematches."))
        .font(.system(size: 13))
        .foregroundStyle(AppPalette.inkSecondary)
        .multilineTextAlignment(.center)
      Picker(t("תקופה", "Period"), selection: $period) {
        Text(t("כללי", "All")).tag("all")
        Text(t("היום", "Day")).tag("day")
        Text(t("השבוע", "Week")).tag("week")
        Text(t("החודש", "Month")).tag("month")
      }
      .pickerStyle(.segmented)
      .onChange(of: period) { _, _ in table() }
    }
    .padding(13)
    .background(RoundedRectangle(cornerRadius: 16).fill(AppPalette.surface).overlay(RoundedRectangle(cornerRadius: 16).stroke(AppPalette.borderSoft, lineWidth: 1.5)))

    if live.ranks.isEmpty {
      Text(t("עדיין אין תוצאות לתקופה זו.", "No results for this period yet."))
        .font(.system(size: 14))
        .foregroundStyle(AppPalette.inkSecondary)
        .padding(24)
        .frame(maxWidth: .infinity)
        .background(RoundedRectangle(cornerRadius: 16).fill(AppPalette.surface).overlay(RoundedRectangle(cornerRadius: 16).stroke(AppPalette.borderSoft, lineWidth: 1.5)))
    } else {
      LazyVStack(spacing: 7) {
        ForEach(live.ranks.indices, id: \.self) { i in
          let r = live.ranks[i]
          HStack(spacing: 10) {
            Text("\(i + 1)")
              .font(.system(size: 14, weight: .heavy, design: .rounded))
              .monospacedDigit()
              .frame(width: 30, height: 30)
              .background(RoundedRectangle(cornerRadius: 8).fill(rankBadgeColor(i + 1)))
              .foregroundStyle(i < 3 ? Color(hexString: "#1F2A3A") : AppPalette.inkPrimary)
            VStack(alignment: .leading, spacing: 2) {
              Text(r.name).font(.system(size: 15, weight: .bold))
              Text("\(r.wins)/\(r.games) " + t("ניצחונות", "wins"))
                .font(.system(size: 12))
                .foregroundStyle(AppPalette.inkSecondary)
            }
            Spacer()
            Text("\(r.rating) " + t("נק׳", "pts"))
              .font(.system(size: 18, weight: .heavy, design: .rounded))
              .monospacedDigit()
              .foregroundStyle(AppPalette.accentPrimary)
          }
          .padding(.horizontal, 12)
          .padding(.vertical, 9)
          .background(RoundedRectangle(cornerRadius: 14).fill(AppPalette.surface).overlay(RoundedRectangle(cornerRadius: 14).stroke(AppPalette.borderSoft, lineWidth: 1.5)))
        }
      }
    }
  }

  private func rankBadgeColor(_ rank: Int) -> Color {
    switch rank {
    case 1: return Color(hexString: "#F4C44E")
    case 2: return Color(hexString: "#D3DBE5")
    case 3: return Color(hexString: "#DF9E6C")
    default: return AppPalette.subtle
    }
  }
}
