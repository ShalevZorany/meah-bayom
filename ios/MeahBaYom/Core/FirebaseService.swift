import AuthenticationServices
import CryptoKit
import FirebaseAnalytics
import FirebaseAuth
import FirebaseCore
import GoogleSignIn
import UIKit

@MainActor
final class FirebaseService: NSObject {
    static let shared = FirebaseService()
    private var appleNonce: String?
    private var appleContinuation: CheckedContinuation<String, Error>?
    private var currentAppleController: ASAuthorizationController?

    func configure() {
        if FirebaseApp.app() == nil {
            FirebaseApp.configure()
        }
    }

    func logEvent(_ name: String, parameters: [String: Any]? = nil) {
        Analytics.logEvent(name, parameters: parameters)
    }

    func handleOpenURL(_ url: URL) -> Bool {
        GIDSignIn.sharedInstance.handle(url)
    }

    // MARK: - Native Sign in with Google (Firebase Auth)
    func signInWithGoogle() async throws -> String {
        guard let clientID = FirebaseApp.app()?.options.clientID else {
            throw NSError(domain: "MeahBaYom", code: -1, userInfo: [NSLocalizedDescriptionKey: "חסרה הגדרת Firebase Client ID"])
        }
        GIDSignIn.sharedInstance.configuration = GIDConfiguration(clientID: clientID)

        guard let rootVC = Self.topViewController() else {
            throw NSError(domain: "MeahBaYom", code: -2, userInfo: [NSLocalizedDescriptionKey: "לא נמצא חלון פעיל להצגת ההתחברות"])
        }

        let result = try await GIDSignIn.sharedInstance.signIn(withPresenting: rootVC)
        guard let idToken = result.user.idToken?.tokenString else {
            throw NSError(domain: "MeahBaYom", code: -3, userInfo: [NSLocalizedDescriptionKey: "לא התקבל אסימון מזהה מגוגל"])
        }
        let accessToken = result.user.accessToken.tokenString
        let credential = GoogleAuthProvider.credential(withIDToken: idToken, accessToken: accessToken)
        let authResult = try await Auth.auth().signIn(with: credential)
        return try await authResult.user.getIDTokenResult(forcingRefresh: true).token
    }

    // MARK: - Native Sign in with Apple (Face ID / Touch ID -> Firebase Auth)
    func signInWithApple() async throws -> String {
        let nonce = Self.randomNonceString()
        appleNonce = nonce

        let request = ASAuthorizationAppleIDProvider().createRequest()
        request.requestedScopes = [.fullName, .email]
        request.nonce = Self.sha256(nonce)

        let controller = ASAuthorizationController(authorizationRequests: [request])
        controller.delegate = self
        controller.presentationContextProvider = self
        currentAppleController = controller

        return try await withCheckedThrowingContinuation { continuation in
            self.appleContinuation = continuation
            controller.performRequests()
        }
    }

    private static func topViewController() -> UIViewController? {
        UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .flatMap { $0.windows }
            .first(where: { $0.isKeyWindow })?
            .rootViewController
    }

    private static func randomNonceString(length: Int = 32) -> String {
        let charset = Array("0123456789ABCDEFGHIJKLMNOPQRSTUVXYZabcdefghijklmnopqrstuvwxyz-._")
        var result = ""
        var remaining = length
        while remaining > 0 {
            var randoms = [UInt8](repeating: 0, count: 16)
            _ = SecRandomCopyBytes(kSecRandomDefault, randoms.count, &randoms)
            for byte in randoms where remaining > 0 {
                if byte < charset.count {
                    result.append(charset[Int(byte)])
                    remaining -= 1
                }
            }
        }
        return result
    }

    private static func sha256(_ input: String) -> String {
        let data = Data(input.utf8)
        let hashed = SHA256.hash(data: data)
        return hashed.compactMap { String(format: "%02x", $0) }.joined()
    }
}

extension FirebaseService: ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
    nonisolated func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        MainActor.assumeIsolated {
            UIApplication.shared.connectedScenes
                .compactMap { $0 as? UIWindowScene }
                .flatMap { $0.windows }
                .first(where: { $0.isKeyWindow }) ?? ASPresentationAnchor()
        }
    }

    nonisolated func authorizationController(
        controller: ASAuthorizationController,
        didCompleteWithAuthorization authorization: ASAuthorization
    ) {
        Task { @MainActor in
            self.currentAppleController = nil
            guard let continuation = self.appleContinuation else { return }
            self.appleContinuation = nil

            guard
                let appleCredential = authorization.credential as? ASAuthorizationAppleIDCredential,
                let nonce = self.appleNonce,
                let tokenData = appleCredential.identityToken,
                let idTokenString = String(data: tokenData, encoding: .utf8)
            else {
                continuation.resume(throwing: NSError(domain: "MeahBaYom", code: -4, userInfo: [NSLocalizedDescriptionKey: "אימות חשבון אפל נכשל"]))
                return
            }

            do {
                let credential = OAuthProvider.appleCredential(
                    withIDToken: idTokenString,
                    rawNonce: nonce,
                    fullName: appleCredential.fullName
                )
                let authResult = try await Auth.auth().signIn(with: credential)
                let firebaseToken = try await authResult.user.getIDTokenResult(forcingRefresh: true).token
                continuation.resume(returning: firebaseToken)
            } catch {
                continuation.resume(throwing: error)
            }
        }
    }

    nonisolated func authorizationController(
        controller: ASAuthorizationController,
        didCompleteWithError error: Error
    ) {
        Task { @MainActor in
            self.currentAppleController = nil
            guard let continuation = self.appleContinuation else { return }
            self.appleContinuation = nil
            continuation.resume(throwing: error)
        }
    }
}
