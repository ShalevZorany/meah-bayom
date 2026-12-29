import Foundation

struct APIError: LocalizedError {
    let message: String
    let statusCode: Int
    let code: String?
    var errorDescription: String? { message }
}

final class APIClient {
    static let shared = APIClient()
    static let visit = UUID().uuidString
    static let version = (Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0") + "." + (Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "0")
    #if DEBUG || MB_INTERNAL || targetEnvironment(simulator)
    static let testing = true
    #else
    static let testing = Bundle.main.appStoreReceiptURL?.lastPathComponent == "sandboxReceipt"
    #endif
    static func tag(_ req: inout URLRequest) {
        if let internalKey = Bundle.main.object(forInfoDictionaryKey: "InternalAccess") as? String, !internalKey.isEmpty, !internalKey.hasPrefix("$(") {
            req.setValue(internalKey, forHTTPHeaderField: "X-Internal")
        }
        req.setValue("20", forHTTPHeaderField: "X-Daily-Format")
        for (key,value) in ["platform":"ios","visit":visit,"version":version,"source":"app","test":testing ? "1":"0"] {
            req.setValue(value, forHTTPHeaderField: "X-MB-" + key)
        }
    }
    #if DEBUG && targetEnvironment(simulator)
    private let baseURL = URL(string: "http://127.0.0.1:5179")!
    #else
    private let baseURL: URL = {
        if let override = Bundle.main.object(forInfoDictionaryKey: "APIBaseURL") as? String,
           let url = URL(string: override), !override.isEmpty, !override.hasPrefix("$(") {
            return url
        }
        return URL(string: "https://meah-bayom.connection-lab-il.workers.dev")!
    }()
    #endif
    func engagement(_ data: Data) async throws {
        var req = URLRequest(url: baseURL.appendingPathComponent("api/engagement"))
        Self.tag(&req)
        if let body = try? JSONSerialization.jsonObject(with:data) as? [String:Any],
           let visit = body["visit"] as? String {
            req.setValue(visit, forHTTPHeaderField:"X-MB-visit")
        }
        req.httpMethod = "POST"
        req.httpBody = data
        req.setValue("application/json", forHTTPHeaderField:"Content-Type")
        if let token = KeychainStore.loadToken() { req.setValue("Bearer " + token, forHTTPHeaderField: "Authorization") }
        let (_,response) = try await URLSession.shared.data(for:req)
        guard (response as? HTTPURLResponse)?.statusCode == 204 else { throw URLError(.badServerResponse) }
    }
    var liveURL: URL { URL(string: baseURL.appendingPathComponent("api/live").absoluteString.replacingOccurrences(of: "https://", with: "wss://").replacingOccurrences(of:"http://",with:"ws://"))! }

    private func request<T: Decodable>(
        _ path: String,
        method: String = "GET",
        body: [String: Any]? = nil
    ) async throws -> T {
        var req = URLRequest(url: baseURL.appendingPathComponent(path))
        Self.tag(&req)
        req.httpMethod = method
        req.timeoutInterval = 15
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if let token = KeychainStore.loadToken() {
            req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        if let body {
            req.httpBody = try JSONSerialization.data(withJSONObject: body)
        }

        let (data, response) = try await URLSession.shared.data(for: req)
        let http = response as? HTTPURLResponse
        let status = http?.statusCode ?? 0

        if !(200...299).contains(status) {
            let errObj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
            let msg = (errObj?["error"] as? String) ?? "אירעה שגיאה בתקשורת עם השרת"
            let code = errObj?["code"] as? String
            throw APIError(message: msg, statusCode: status, code: code)
        }

        return try JSONDecoder().decode(T.self, from: data)
    }

    func getMe() async throws -> MeResponse {
        try await request("/api/auth/me")
    }

    func register(nickname: String, avatarId: String) async throws -> RegisterResponse {
        let res: RegisterResponse = try await request(
            "/api/auth/register",
            method: "POST",
            body: ["nickname": nickname, "avatarId": avatarId]
        )
        if let token = res.sessionToken { KeychainStore.saveToken(token) }
        return res
    }

    func recover(nickname: String, recoveryCode: String) async throws -> AuthSessionResponse {
        let res: AuthSessionResponse = try await request(
            "/api/auth/recover",
            method: "POST",
            body: ["nickname": nickname, "recoveryCode": recoveryCode]
        )
        if let token = res.sessionToken { KeychainStore.saveToken(token) }
        return res
    }

    func loginWithFirebase(idToken: String, avatarId: String = "owl") async throws -> AuthSessionResponse {
        let res: AuthSessionResponse = try await request(
            "/api/auth/firebase-google",
            method: "POST",
            body: ["idToken": idToken, "avatarId": avatarId]
        )
        if let token = res.sessionToken { KeychainStore.saveToken(token) }
        return res
    }

    func linkProvider(idToken: String) async throws -> LinkResponse {
        try await request(
            "/api/auth/link-google",
            method: "POST",
            body: ["idToken": idToken]
        )
    }

    func updateProfile(nickname: String, avatarId: String) async throws -> MeResponse {
        try await request(
            "/api/auth/profile",
            method: "PATCH",
            body: ["nickname": nickname, "avatarId": avatarId]
        )
    }

    func rotateRecovery() async throws -> RotateRecoveryResponse {
        try await request("/api/auth/rotate-recovery", method: "POST")
    }

    func logout() async {
        let _: [String: Bool]? = try? await request("/api/auth/logout", method: "POST")
        KeychainStore.deleteToken()
    }

    func deleteAccount() async throws {
        let _: [String: Bool] = try await request("/api/auth/me", method: "DELETE")
        KeychainStore.deleteToken()
    }

    func dailyTurn(_ q: ClientQuestion, date: String, hint: String?) async throws -> TurnState {
        var payload: [String: Any] = ["gameDate": date, "questionOrder": q.order, "questionId": q.id]
        payload["hint"] = hint
        return try await request("/api/game/turn", method: "POST", body: payload)
    }

    func guestHint(_ q: ClientQuestion, date: String) async throws -> GuestHintResponse {
        try await request("/api/game/guest-hint", method: "POST", body: [
            "gameDate": date, "questionOrder": q.order, "questionId": q.id
        ])
    }

    func guestCheck(_ q: ClientQuestion, date: String, selectedIndex: Int?, timedOut: Bool, hint: String?) async throws -> GuestCheckResponse {
        var payload: [String: Any] = [
            "gameDate": date, "questionOrder": q.order, "questionId": q.id, "timedOut": timedOut
        ]
        if let selectedIndex { payload["selectedIndex"] = selectedIndex }
        if let hint { payload["hint"] = hint }
        return try await request("/api/game/guest-check", method: "POST", body: payload)
    }

    func claimGuestGame(gameDate: String, answers: [[String: Any]]) async throws {
        guard !answers.isEmpty else { return }
        struct ClaimResponse: Decodable { let ok: Bool }
        let _: ClaimResponse = try await request("/api/game/claim-guest", method: "POST", body: [
            "gameDate": gameDate,
            "answers": answers,
        ])
    }

    func getPercentile(score: Int, date: String) async throws -> PercentileResponse {
        var comps = URLComponents(url: baseURL.appendingPathComponent("/api/game/percentile"), resolvingAgainstBaseURL: false)!
        comps.queryItems = [
            URLQueryItem(name: "score", value: String(score)),
            URLQueryItem(name: "date", value: date)
        ]
        var req = URLRequest(url: comps.url!)
        Self.tag(&req)
        if let token = KeychainStore.loadToken() {
            req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        let (data, _) = try await URLSession.shared.data(for: req)
        return try JSONDecoder().decode(PercentileResponse.self, from: data)
    }

    func getTodayGame() async throws -> TodayGameResponse {
        try await request("/api/game/today")
    }

    func submitAnswer(
        questionOrder: Int,
        questionId: String,
        playerId: String,
        version: String?,
        selectedIndex: Int?,
        timedOut: Bool,
        gameDate: String
    ) async throws -> SubmitAnswerResponse {
        var payload: [String: Any] = [
            "questionOrder": questionOrder,
            "playerId": playerId,
            "questionId": questionId,
            "timedOut": timedOut,
            "gameDate": gameDate
        ]
        if let version { payload["version"] = version }
        if let selectedIndex {
            payload["selectedIndex"] = selectedIndex
        }
        return try await request("/api/game/answer", method: "POST", body: payload)
    }

    private struct ReportResponse: Decodable { let id: String }

    func reportQuestion(questionId: String, reason: String, details: String) async throws {
        let _: ReportResponse = try await request(
            "/api/game/report",
            method: "POST",
            body: ["questionId": questionId, "reason": reason, "details": details]
        )
    }

    func getLeaderboard(period: String) async throws -> LeaderboardResponse {
        var comps = URLComponents(url: baseURL.appendingPathComponent("/api/leaderboard"), resolvingAgainstBaseURL: false)!
        comps.queryItems = [URLQueryItem(name: "period", value: period)]
        var req = URLRequest(url: comps.url!)
        Self.tag(&req)
        if let token = KeychainStore.loadToken() {
            req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        let (data, _) = try await URLSession.shared.data(for: req)
        return try JSONDecoder().decode(LeaderboardResponse.self, from: data)
    }

    func getMyStats() async throws -> UserStats {
        try await request("/api/stats/me")
    }
}
