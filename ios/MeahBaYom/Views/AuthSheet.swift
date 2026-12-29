import SwiftUI

struct AuthSheet: View {
    @EnvironmentObject private var app: AppState
    @Environment(\.dismiss) private var dismiss

    @State private var mode = 0 // 0 = new, 1 = recover
    @State private var nickname = ""
    @State private var avatarId = "owl"
    @State private var recoveryCodeInput = ""
    @State private var createdRecoveryCode: String?
    @State private var errorMsg: String?
    @State private var isLoading = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 14) {
                    if let code = createdRecoveryCode {
                        Text(app.t("הפרופיל שלך מוכן", "Your profile is ready"))
                            .font(.system(size: 22, weight: .black, design: .rounded))
                        Text(app.t("שמור את קוד השחזור האישי שלך להתחברות ממכשיר אחר ללא מייל או טלפון:", "Save your personal recovery code to sign in from another device without email or phone:"))
                            .foregroundStyle(AppPalette.inkSecondary)
                            .multilineTextAlignment(.center)
                        Text(code)
                            .font(.system(size: 20, weight: .black, design: .monospaced))
                            .padding()
                            .frame(maxWidth: .infinity)
                            .background(RoundedRectangle(cornerRadius: 12).fill(AppPalette.accentWarmSoft).overlay(RoundedRectangle(cornerRadius: 12).stroke(AppPalette.accentWarm, style: StrokeStyle(lineWidth: 2, dash: [6]))))
                            .environment(\.layoutDirection, .leftToRight)

                        Button {
                            UIPasteboard.general.string = code
                            Haptics.success()
                        } label: {
                            Label(app.t("העתק קוד שחזור", "Copy recovery code"), systemImage: "doc.on.doc")
                        }
                        .buttonStyle(TactileButtonStyle(fill: AppPalette.surface, lip: AppPalette.lipSoft, textColor: AppPalette.inkPrimary, border: AppPalette.borderSoft))

                        Button(app.t("התחל לשחק", "Start playing")) {
                            dismiss()
                        }
                        .buttonStyle(TactileButtonStyle())
                    } else {
                        Button {
                            Task { await socialLogin(apple: true) }
                        } label: {
                            Label(app.t("המשך עם חשבון אפל", "Continue with Apple"), systemImage: "apple.logo")
                        }
                        .buttonStyle(TactileButtonStyle(fill: Color.primary, lip: Color.primary.opacity(0.75), textColor: Color(UIColor.systemBackground)))
                        .disabled(isLoading)

                        Button {
                            Task { await socialLogin(apple: false) }
                        } label: {
                            Label(app.t("המשך עם חשבון גוגל", "Continue with Google"), systemImage: "g.circle.fill")
                        }
                        .buttonStyle(TactileButtonStyle(fill: AppPalette.surface, lip: AppPalette.lipSoft, textColor: AppPalette.inkPrimary, border: AppPalette.borderSoft))
                        .disabled(isLoading)

                        Text(app.t("או באמצעות כינוי בלבד", "or with a nickname only"))
                            .font(.system(size: 12, weight: .bold))
                            .foregroundStyle(AppPalette.inkSecondary)

                        Picker(app.t("מצב", "Mode"), selection: $mode) {
                            Text(app.t("שחקן חדש", "New player")).tag(0)
                            Text(app.t("יש לי קוד שחזור", "I have a recovery code")).tag(1)
                        }
                        .pickerStyle(.segmented)

                        if let errorMsg {
                            Text(errorMsg)
                                .font(.system(size: 13, weight: .semibold))
                                .foregroundStyle(AppPalette.wrong)
                                .padding(8)
                                .frame(maxWidth: .infinity)
                                .background(RoundedRectangle(cornerRadius: 10).fill(AppPalette.wrongSoft))
                        }

                        TextField(app.t("כינוי במשחק (2-24 תווים)", "Nickname (2-24 characters)"), text: $nickname)
                            .padding(12)
                            .background(RoundedRectangle(cornerRadius: 12).fill(AppPalette.surface).overlay(RoundedRectangle(cornerRadius: 12).stroke(AppPalette.borderSoft, lineWidth: 1.5)))

                        if mode == 0 {
                            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 6), count: 4), spacing: 6) {
                                ForEach(AvatarChoice.all) { opt in
                                    Button {
                                        avatarId = opt.id
                                    } label: {
                                        VStack(spacing: 3) {
                                            AvatarBadgeView(avatarId: opt.id, size: 34)
                                            Text(opt.name(app.isEn)).font(.system(size: 10, weight: .bold)).lineLimit(1)
                                        }
                                        .frame(maxWidth: .infinity)
                                        .padding(.vertical, 6)
                                        .background(
                                            RoundedRectangle(cornerRadius: 10)
                                                .fill(avatarId == opt.id ? AppPalette.accentPrimarySoft : AppPalette.surface)
                                                .overlay(RoundedRectangle(cornerRadius: 10).stroke(avatarId == opt.id ? AppPalette.accentPrimary : AppPalette.borderSoft, lineWidth: 1.5))
                                        )
                                    }
                                    .buttonStyle(.plain)
                                }
                            }
                        } else {
                            TextField("MB-XXXX-XXXX-XXXX", text: $recoveryCodeInput)
                                .multilineTextAlignment(.center)
                                .font(.system(.body, design: .monospaced))
                                .padding(12)
                                .background(RoundedRectangle(cornerRadius: 12).fill(AppPalette.surface).overlay(RoundedRectangle(cornerRadius: 12).stroke(AppPalette.borderSoft, lineWidth: 1.5)))
                                .environment(\.layoutDirection, .leftToRight)
                        }

                        Button(mode == 0 ? app.t("שמור והתחל לשחק", "Save & start playing") : app.t("שחזר פרופיל", "Recover profile")) {
                            Task { await submitNicknameAuth() }
                        }
                        .buttonStyle(TactileButtonStyle())
                        .disabled(isLoading || nickname.trimmingCharacters(in: .whitespaces).count < 2)
                    }
                }
                .padding(18)
            }
            .background(AppPalette.canvas)
            .navigationTitle(app.t("כניסה והרשמה", "Sign in"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(app.t("סגירה", "Close")) { dismiss() }
                }
            }
        }
        .environment(\.layoutDirection, app.layoutDirection)
    }

    private func socialLogin(apple: Bool) async {
        errorMsg = nil
        isLoading = true
        let pendingGuest = app.pendingGuestClaimPayload()
        do {
            let token = apple
                ? try await FirebaseService.shared.signInWithApple()
                : try await FirebaseService.shared.signInWithGoogle()
            let res = try await APIClient.shared.loginWithFirebase(idToken: token, avatarId: avatarId)
            if let pendingGuest {
                try? await APIClient.shared.claimGuestGame(gameDate: pendingGuest.gameDate, answers: pendingGuest.answers)
                GuestDailyStore.clear(gameDate: pendingGuest.gameDate)
            }
            app.user = res.user
            FirebaseService.shared.logEvent(res.isNewUser == true ? "sign_up" : "login", parameters: ["method": apple ? "apple" : "google"])
            Haptics.success()
            await app.loadAll()
            dismiss()
        } catch {
            errorMsg = error.localizedDescription
        }
        isLoading = false
    }

    private func submitNicknameAuth() async {
        errorMsg = nil
        isLoading = true
        let pendingGuest = app.pendingGuestClaimPayload()
        do {
            if mode == 0 {
                let res = try await APIClient.shared.register(nickname: nickname, avatarId: avatarId)
                if let pendingGuest {
                    try? await APIClient.shared.claimGuestGame(gameDate: pendingGuest.gameDate, answers: pendingGuest.answers)
                    GuestDailyStore.clear(gameDate: pendingGuest.gameDate)
                }
                app.user = res.user
                createdRecoveryCode = res.recoveryCode
                FirebaseService.shared.logEvent("sign_up", parameters: ["method": "nickname"])
                await app.loadAll()
            } else {
                let res = try await APIClient.shared.recover(nickname: nickname, recoveryCode: recoveryCodeInput)
                if let pendingGuest {
                    try? await APIClient.shared.claimGuestGame(gameDate: pendingGuest.gameDate, answers: pendingGuest.answers)
                    GuestDailyStore.clear(gameDate: pendingGuest.gameDate)
                }
                app.user = res.user
                FirebaseService.shared.logEvent("login", parameters: ["method": "recovery_code"])
                await app.loadAll()
                dismiss()
            }
            Haptics.success()
        } catch {
            errorMsg = error.localizedDescription
        }
        isLoading = false
    }
}
