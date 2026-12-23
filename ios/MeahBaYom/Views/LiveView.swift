import Combine
import SwiftUI

private struct LivePlayer: Decodable {
  let name, avatar: String
  let score, hits: Int
  let answered: Bool
  let gain: Int?
}
private struct LiveMatch: Decodable {
  let phase: String
  let match, code, prompt: String?
  let round, selected, correct, outcome, remaining: Int?
  let players: [LivePlayer]?
  let options: [String]?
  let quit: Bool?
}
private struct Standing: Decodable {
  let name: String
  let wins, games, rating: Int
}
private struct Recent: Decodable {
  let day, opponent: String
  let score, other, outcome: Int
}
private struct Update: Decodable {
  let online: Int?
  let duel: LiveMatch?
  let error: String?
  let ranks: [Standing]?
  let history: [Recent]?
}

@MainActor private final class LiveSession: ObservableObject {
  @Published var online: Int?
  @Published var duel: LiveMatch?
  @Published var ranks = [Standing]()
  @Published var history = [Recent]()
  @Published var error = ""
  @Published var page = ""
  var until = Date()
  private var roomCode = ""
  private var socket: URLSessionWebSocketTask?

  func listen(english: Bool) async {
    while !Task.isCancelled {
      var req = URLRequest(url: APIClient.shared.liveURL)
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
              duel = d
              page = "duel"
              error = ""
            }
            if let rows = data.ranks {
              ranks = rows
              history = data.history ?? []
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
    if page == "duel", duel?.phase != "done" { send("leave") }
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
  @State private var period = "all"
  @State private var code = ""
  @State private var confirmExit = false
  private func t(_ he: String, _ en: String) -> String { app.t(he, en) }
  private func result(_ n: Int) -> String {
    n > 0 ? t("ניצחת!", "You won!") : n < 0 ? t("הפסדת", "You lost") : t("תיקו", "Draw")
  }
  private var issue: String {
    live.error == "code"
      ? t("הקוד שגוי או שהחדר נסגר", "Invalid or expired code")
      : t("לא ניתן להצטרף כרגע", "Unable to join")
  }
  private func table() {
    live.duel = nil
    live.page = "table"
    live.send("table", ["period": period])
  }
  private var multiplayerBar: some View {
    VStack(spacing: 8) {
      HStack {
        Label(t("משחק ברשת", "Online play"), systemImage: "person.2.fill")
          .font(.system(size: 14, weight: .heavy, design: .rounded))
          .foregroundStyle(AppPalette.inkPrimary)
        Spacer()
        HStack(spacing: 5) {
          Circle().fill(live.online == nil ? Color.gray : AppPalette.correct).frame(width: 7, height: 7)
          Text(presenceNow)
            .font(.system(size: 12, weight: .semibold))
            .foregroundStyle(AppPalette.inkSecondary)
        }
      }
      HStack(spacing: 8) {
        action(t("שחק נגד חבר", "Play a friend"), icon: "play.fill", primary: true) {
          if app.user == nil { app.showAuthSheet = true } else { live.send("join") }
        }
        action(t("חדר פרטי", "Private room"), icon: "lock.fill") {
          if app.user == nil { app.showAuthSheet = true } else { live.page = "invite" }
        }
        action(t("דירוג רשת", "Rankings"), icon: "trophy.fill", action: table)
      }
      if !live.error.isEmpty && live.page.isEmpty {
        Text(issue).font(.footnote).foregroundStyle(AppPalette.wrong)
      }
    }
    .padding(.horizontal, 12)
    .padding(.vertical, 10)
    .background(AppPalette.surface, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
    .overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).stroke(AppPalette.borderSoft, lineWidth: 1.2))
    .disabled(live.online == nil)
    .opacity(live.online == nil ? 0.75 : 1)
  }

  private var presenceNow: String {
    guard let n = live.online else { return t("מתחבר...", "Connecting...") }
    return t(n == 1 ? "מחובר אחד כעת" : "\(n) מחוברים כעת", n == 1 ? "1 online now" : "\(n) online now")
  }

  private func action(_ title: String, icon: String, primary: Bool = false, action: @escaping () -> Void) -> some View {
    Button(action: action) {
      VStack(spacing: 3) {
        Image(systemName: icon).font(.system(size: 15, weight: .bold))
        Text(title).font(.system(size: 13, weight: .heavy, design: .rounded))
          .lineLimit(1).minimumScaleFactor(0.72)
      }
      .frame(maxWidth: .infinity, minHeight: 52)
      .foregroundStyle(primary ? AppPalette.accentPrimary : AppPalette.inkPrimary)
      .background(primary ? AppPalette.accentPrimarySoft : AppPalette.surface,
                  in: RoundedRectangle(cornerRadius: 12, style: .continuous))
      .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous)
        .stroke(primary ? AppPalette.accentPrimary : AppPalette.borderSoft, lineWidth: 1.5))
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
  }

  var body: some View {
    multiplayerBar
    .fullScreenCover(
      isPresented: Binding(get: { !live.page.isEmpty }, set: { if !$0 { live.close() } })
    ) {
      ScrollView {
        VStack(spacing: 16) {
          HStack {
            Text(t("משחק ברשת", "Online match")).bold()
            Spacer()
            Button(t("סגירה", "Close")) {
              if live.duel?.match != nil && live.duel?.phase != "done" {
                confirmExit = true
              } else {
                live.close()
              }
            }
          }
          if live.online == nil { Text(t("מתחבר מחדש...", "Reconnecting...")) }
          if !live.error.isEmpty { Text(issue).foregroundStyle(AppPalette.wrong) }
          if live.page == "invite" {
            Button(t("יצירת חדר פרטי", "Create private room")) {
              live.send("join", ["private": true])
            }
            TextField(t("קוד חדר", "Room code"), text: $code).textFieldStyle(.roundedBorder)
              .textInputAutocapitalization(.never).autocorrectionDisabled()
            Button(t("הצטרפות עם קוד", "Join with code")) {
              live.send(
                "join", ["code": code.lowercased().trimmingCharacters(in: .whitespacesAndNewlines)])
            }.disabled(code.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
          } else if live.page == "table" {
            standings
          } else if let d = live.duel {
            game(d)
          }
        }.padding().buttonStyle(.bordered).tint(AppPalette.accentPrimary)
      }
      .background(AppPalette.canvas)
      .confirmationDialog(
        t("פרישה תיחשב להפסד. לפרוש?", "Leaving counts as a loss. Leave?"),
        isPresented: $confirmExit, titleVisibility: .visible
      ) {
        Button(t("פרישה", "Leave"), role: .destructive) { live.close() }
      }
    }
  }
  @ViewBuilder private func game(_ d: LiveMatch) -> some View {
    if d.phase == "waiting" {
      ProgressView()
      Text(t("ממתינים ליריב...", "Waiting for opponent...")).font(.title2.bold())
      if let key = d.code, !key.isEmpty {
        Text(key).font(.title.monospaced()).textSelection(.enabled)
        if let url = URL(string: "https://meah-bayom.connection-lab-il.workers.dev/?duel=" + key) {
          ShareLink(item: url, message: Text(t("קוד החדר במשחק מאה ביום", "Room code") + " " + key))
          { Text(t("הזמנת חבר", "Invite friend")) }
        }
      }
      Text(
        t(
          "במשחק 10 שאלות ו-30 שניות לכל שאלה. תשובה נכונה שווה 10 נקודות ועוד בונוס של 30 נקודות שיורד ב-5 כל חמש שניות.",
          "10 questions, 30 seconds each. Earn 10 points plus a 30-point bonus that drops by 5 every five seconds."
        ))
    }
    if let players = d.players {
      HStack {
        ForEach(players.indices, id: \.self) { i in
          let p = players[i]
          VStack {
            AvatarBadgeView(avatarId: p.avatar)
            Text(p.name + (i == 0 ? t(" (אני)", " (me)") : "")).bold()
            Text("\(p.score)").font(.title.bold())
            Text(
              d.phase == "done"
                ? "\(p.hits)/10"
                : d.phase == "review" ? "+\(p.gain ?? 0)" : p.answered ? t("ענה", "Answered") : " ")
          }.padding(8).frame(maxWidth: .infinity).background(
            AppPalette.accentPrimarySoft, in: RoundedRectangle(cornerRadius: 16))
        }
      }
      if let outcome = d.outcome {
        Text(result(outcome)).font(.largeTitle.bold())
        if d.quit == true { Text(t("המשחק הסתיים בפרישה", "A player left")) }
        Button(t("משחק חוזר ללא דירוג", "Unranked rematch")) { live.send("join", ["again": true]) }
        Button(t("חיפוש יריב חדש", "Find another opponent")) { live.send("join") }
        Button(t("דירוג רשת", "Rankings"), action: table)
      } else {
        TimelineView(.periodic(from: .now, by: 0.25)) { context in
          let seconds = max(0, Int(ceil(live.until.timeIntervalSince(context.date))))
          Text(
            d.phase == "ready"
              ? t("מתחילים בעוד ", "Starting in ") + "\(seconds)"
              : t("שאלה ", "Question ") + "\(d.round ?? 1)/10  |  \(seconds) " + t("שניות", "sec")
          ).bold()
        }
        if let prompt = d.prompt, let options = d.options {
          Text(prompt).font(.title3.bold()).multilineTextAlignment(.center)
          ForEach(options.indices, id: \.self) { i in
            Button {
              live.send("answer", ["choice": i])
            } label: {
              Text(options[i]).bold().frame(maxWidth: .infinity).padding(14)
                .background(answerColor(d, i), in: RoundedRectangle(cornerRadius: 14))
            }.buttonStyle(.plain).disabled(
              d.selected != nil || d.phase != "play" || live.online == nil)
          }
        }
      }
    }
  }
  private func answerColor(_ d: LiveMatch, _ i: Int) -> Color {
    if d.correct == i { return AppPalette.correct.opacity(0.3) }
    if d.selected == i {
      return d.correct == nil ? AppPalette.accentPrimarySoft : AppPalette.wrong.opacity(0.25)
    }
    return AppPalette.subtle
  }
  @ViewBuilder private var standings: some View {
    Text(t("מובילי הרשת", "Online rankings")).font(.title2.bold())
    Text(
      t(
        "הדירוג מתחיל ב-1,000 ומושפע רק ממשחקים מול יריבים אקראיים.",
        "Start at 1,000. Only random matches affect ratings.")
    ).font(.footnote)
    Picker(t("תקופה", "Period"), selection: $period) {
      Text(t("כללי", "All")).tag("all")
      Text(t("היום", "Day")).tag("day")
      Text(t("השבוע", "Week")).tag("week")
      Text(t("החודש", "Month")).tag("month")
    }.pickerStyle(.segmented).onChange(of: period) { _, _ in table() }
    Text(
      period == "all"
        ? t("דירוג כללי", "Rating") : t("נקודות בתקופה שנבחרה", "Points in this period")
    ).font(.caption)
    if live.ranks.isEmpty { Text(t("עדיין אין תוצאות", "No results yet")) }
    ForEach(live.ranks.indices, id: \.self) { i in
      let r = live.ranks[i]
      HStack {
        Text("\(i+1). \(r.name)")
        Spacer()
        Text("\(r.wins)/\(r.games) " + t("ניצחונות", "wins")).font(.caption)
        Text("\(r.rating)").bold()
      }
    }
    if !live.history.isEmpty { Text(t("המשחקים האחרונים שלי", "My recent matches")).bold() }
    ForEach(live.history.indices, id: \.self) { i in
      let r = live.history[i]
      HStack {
        Text(r.day).font(.caption)
        Text(r.opponent)
        Spacer()
        Text("\(r.score) : \(r.other)").environment(\.layoutDirection, .leftToRight)
        Text(result(r.outcome))
      }
    }
  }
}
