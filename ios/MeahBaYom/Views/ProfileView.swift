import SwiftUI

struct ProfileView: View {
    @EnvironmentObject private var app: AppState
    @State private var nickname = ""
    @State private var avatarId = "owl"
    @State private var statusMsg: String?
    @State private var errorMsg: String?
    @State private var isLinking = false
    @State private var reminderEnabled = false
    @State private var newRecoveryCode: String?
    @State private var showDeleteConfirm = false

    var body: some View {
        VStack(spacing: 10) {
            if let user = app.user {
                if let statusMsg {
                    Text(statusMsg)
                        .font(.system(size: 13, weight: .bold))
                        .foregroundStyle(AppPalette.accentPrimary)
                        .padding(8)
                        .frame(maxWidth: .infinity)
                        .background(RoundedRectangle(cornerRadius: 10).fill(AppPalette.accentPrimarySoft))
                }
                if let errorMsg {
                    Text(errorMsg)
                        .font(.system(size: 13, weight: .bold))
                        .foregroundStyle(AppPalette.wrong)
                        .padding(8)
                        .frame(maxWidth: .infinity)
                        .background(RoundedRectangle(cornerRadius: 10).fill(AppPalette.wrongSoft))
                }

                VStack(alignment: .leading, spacing: 10) {
                    Text("כינוי במשחק").font(.system(size: 13, weight: .bold))
                    TextField("כינוי", text: $nickname)
                        .padding(10)
                        .background(RoundedRectangle(cornerRadius: 10).fill(AppPalette.canvas).overlay(RoundedRectangle(cornerRadius: 10).stroke(AppPalette.borderSoft, lineWidth: 1.2)))

                    Text("דמות פרופיל").font(.system(size: 13, weight: .bold))
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 6), count: 4), spacing: 6) {
                        ForEach(AvatarChoice.all) { opt in
                            Button {
                                Haptics.light()
                                avatarId = opt.id
                            } label: {
                                VStack(spacing: 3) {
                                    AvatarBadgeView(avatarId: opt.id, size: 30)
                                    Text(opt.label).font(.system(size: 10, weight: .bold)).lineLimit(1)
                                }
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 6)
                                .background(
                                    RoundedRectangle(cornerRadius: 10)
                                        .fill(avatarId == opt.id ? AppPalette.accentPrimarySoft : AppPalette.canvas)
                                        .overlay(RoundedRectangle(cornerRadius: 10).stroke(avatarId == opt.id ? AppPalette.accentPrimary : AppPalette.borderSoft, lineWidth: 1.5))
                                )
                            }
                            .buttonStyle(.plain)
                        }
                    }

                    Button {
                        Task { await saveProfile() }
                    } label: {
                        Label("שמור שינויים", systemImage: "checkmark")
                    }
                    .buttonStyle(TactileButtonStyle())
                }
                .padding(13)
                .background(RoundedRectangle(cornerRadius: 16).fill(AppPalette.surface).overlay(RoundedRectangle(cornerRadius: 16).stroke(AppPalette.borderSoft, lineWidth: 1.5)))

                VStack(spacing: 8) {
                    if user.hasGoogle == true {
                        HStack(spacing: 6) {
                            Image(systemName: user.authProvider == "apple" ? "apple.logo" : "checkmark.seal.fill")
                            Text(user.authProvider == "apple" ? "הפרופיל משויך ומגובה בחשבון אפל" : "הפרופיל משויך ומגובה בחשבון גוגל")
                                .font(.system(size: 13, weight: .bold))
                        }
                        .foregroundStyle(AppPalette.accentPrimary)
                        .padding(9)
                        .frame(maxWidth: .infinity)
                        .background(RoundedRectangle(cornerRadius: 10).fill(AppPalette.accentPrimarySoft))
                    } else {
                        HStack(spacing: 8) {
                            Button {
                                Task { await linkProvider(apple: true) }
                            } label: {
                                Label("שייך לאפל", systemImage: "apple.logo")
                                    .font(.system(size: 13, weight: .bold))
                            }
                            .buttonStyle(TactileButtonStyle(fill: Color.primary, lip: Color.primary.opacity(0.75), textColor: Color(UIColor.systemBackground)))
                            .disabled(isLinking)

                            Button {
                                Task { await linkProvider(apple: false) }
                            } label: {
                                Label("שייך לגוגל", systemImage: "g.circle.fill")
                                    .font(.system(size: 13, weight: .bold))
                            }
                            .buttonStyle(TactileButtonStyle(fill: AppPalette.surface, lip: AppPalette.lipSoft, textColor: AppPalette.inkPrimary, border: AppPalette.borderSoft))
                            .disabled(isLinking)
                        }
                    }

                    Toggle(isOn: Binding(
                        get: { reminderEnabled },
                        set: { enabled in
                            Task {
                                if enabled {
                                    reminderEnabled = await NotificationManager.scheduleDailyReminder()
                                } else {
                                    NotificationManager.cancelDailyReminder()
                                    reminderEnabled = false
                                }
                            }
                        }
                    )) {
                        Label("תזכורת בוקר יומית (08:30)", systemImage: "bell.badge")
                            .font(.system(size: 13, weight: .bold))
                    }
                    .tint(AppPalette.accentPrimary)
                    .padding(.horizontal, 4)

                    HStack(spacing: 8) {
                        Button {
                            Task {
                                if let res = try? await APIClient.shared.rotateRecovery() {
                                    newRecoveryCode = res.recoveryCode
                                }
                            }
                        } label: {
                            Label("קוד שחזור", systemImage: "key.fill")
                                .font(.system(size: 13, weight: .bold))
                        }
                        .buttonStyle(TactileButtonStyle(fill: AppPalette.surface, lip: AppPalette.lipSoft, textColor: AppPalette.inkPrimary, border: AppPalette.borderSoft))

                        Button {
                            Task {
                                await APIClient.shared.logout()
                                app.user = nil
                                app.selectedTab = .home
                                await app.loadAll()
                            }
                        } label: {
                            Label("התנתק", systemImage: "rectangle.portrait.and.arrow.right")
                                .font(.system(size: 13, weight: .bold))
                        }
                        .buttonStyle(TactileButtonStyle(fill: AppPalette.surface, lip: AppPalette.lipSoft, textColor: AppPalette.inkPrimary, border: AppPalette.borderSoft))
                    }

                    Button(role: .destructive) {
                        showDeleteConfirm = true
                    } label: {
                        Label("מחיקת פרופיל ונתונים לצמיתות", systemImage: "trash")
                            .font(.system(size: 12, weight: .bold))
                    }
                    .padding(.top, 2)
                }
                .padding(13)
                .background(RoundedRectangle(cornerRadius: 16).fill(AppPalette.surface).overlay(RoundedRectangle(cornerRadius: 16).stroke(AppPalette.borderSoft, lineWidth: 1.5)))

                Spacer(minLength: 0)
            } else {
                Spacer()
                VStack(spacing: 12) {
                    Text("פרופיל שחקן").font(.system(size: 20, weight: .black, design: .rounded))
                    Text("התחבר עם חשבון אפל, גוגל או כינוי בלבד כדי לשמור התקדמות.")
                        .foregroundStyle(AppPalette.inkSecondary)
                        .multilineTextAlignment(.center)
                    Button("כניסה או יצירת פרופיל") { app.showAuthSheet = true }
                        .buttonStyle(TactileButtonStyle())
                }
                .padding()
                Spacer()
            }
        }
        .padding(.horizontal, 14)
        .padding(.top, 8)
        .onAppear {
            nickname = app.user?.nickname ?? ""
            avatarId = app.user?.avatarId ?? "owl"
            Task { reminderEnabled = await NotificationManager.isReminderEnabled() }
        }
        .alert("קוד שחזור חדש", isPresented: Binding(get: { newRecoveryCode != nil }, set: { if !$0 { newRecoveryCode = nil } })) {
            Button("העתק") {
                if let code = newRecoveryCode { UIPasteboard.general.string = code }
                newRecoveryCode = nil
            }
            Button("סגור", role: .cancel) { newRecoveryCode = nil }
        } message: {
            Text("שמור קוד זה להתחברות ממכשיר אחר:\n\(newRecoveryCode ?? "")")
        }
        .confirmationDialog("מחיקת פרופיל לצמיתות?", isPresented: $showDeleteConfirm, titleVisibility: .visible) {
            Button("אישור מחיקה סופית", role: .destructive) {
                Task {
                    try? await APIClient.shared.deleteAccount()
                    app.user = nil
                    app.selectedTab = .home
                    await app.loadAll()
                }
            }
            Button("ביטול", role: .cancel) {}
        } message: {
            Text("פעולה זו מוחקת את הפרופיל, ההיסטוריה והתוצאות שלך לצמיתות ולא ניתנת לביטול.")
        }
    }

    private func saveProfile() async {
        errorMsg = nil
        statusMsg = nil
        do {
            let res = try await APIClient.shared.updateProfile(nickname: nickname, avatarId: avatarId)
            if let u = res.user { app.user = u }
            Haptics.success()
            statusMsg = "הפרופיל עודכן בהצלחה"
        } catch {
            errorMsg = error.localizedDescription
        }
    }

    private func linkProvider(apple: Bool) async {
        errorMsg = nil
        statusMsg = nil
        isLinking = true
        do {
            let token = apple
                ? try await FirebaseService.shared.signInWithApple()
                : try await FirebaseService.shared.signInWithGoogle()
            let res = try await APIClient.shared.linkProvider(idToken: token)
            app.user = res.user
            Haptics.success()
            FirebaseService.shared.logEvent("account_linked", parameters: ["method": apple ? "apple" : "google"])
            statusMsg = apple ? "הפרופיל שויך בהצלחה לחשבון אפל" : "הפרופיל שויך בהצלחה לחשבון גוגל"
        } catch {
            errorMsg = error.localizedDescription
        }
        isLinking = false
    }
}
