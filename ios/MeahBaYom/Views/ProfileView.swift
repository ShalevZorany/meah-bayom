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
        ScrollView {
            VStack(spacing: 10) {
                if let user = app.user {
                    profileHeroCard(user)
                }

                languageSettingsRow

                if let user = app.user {
                    if let statusMsg {
                        Text(statusMsg)
                            .font(.system(size: 13, weight: .bold))
                            .foregroundStyle(AppPalette.accentPrimary)
                            .padding(10)
                            .frame(maxWidth: .infinity)
                            .background(RoundedRectangle(cornerRadius: 12).fill(AppPalette.accentPrimarySoft))
                    }
                    if let errorMsg {
                        Text(errorMsg)
                            .font(.system(size: 13, weight: .bold))
                            .foregroundStyle(AppPalette.wrong)
                            .padding(10)
                            .frame(maxWidth: .infinity)
                            .background(RoundedRectangle(cornerRadius: 12).fill(AppPalette.wrongSoft))
                    }

                    VStack(alignment: .leading, spacing: 10) {
                        Text(app.t("כינוי במשחק", "Nickname"))
                            .font(.system(size: 13, weight: .bold))
                            .foregroundStyle(AppPalette.inkSecondary)
                        TextField(app.t("כינוי", "Nickname"), text: $nickname)
                            .padding(11)
                            .background(RoundedRectangle(cornerRadius: 11).fill(AppPalette.canvas).overlay(RoundedRectangle(cornerRadius: 11).stroke(AppPalette.borderSoft, lineWidth: 1.3)))

                        Text(app.t("דמות פרופיל", "Avatar"))
                            .font(.system(size: 13, weight: .bold))
                            .foregroundStyle(AppPalette.inkSecondary)
                        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 7), count: 4), spacing: 7) {
                            ForEach(AvatarChoice.all) { opt in
                                Button {
                                    Haptics.light()
                                    avatarId = opt.id
                                } label: {
                                    VStack(spacing: 3) {
                                        AvatarBadgeView(avatarId: opt.id, size: 32)
                                        Text(opt.name(app.isEn)).font(.system(size: 10, weight: .bold)).lineLimit(1)
                                    }
                                    .frame(maxWidth: .infinity)
                                    .padding(.vertical, 7)
                                    .background(
                                        RoundedRectangle(cornerRadius: 11)
                                            .fill(avatarId == opt.id ? AppPalette.accentPrimarySoft : AppPalette.canvas)
                                            .overlay(RoundedRectangle(cornerRadius: 11).stroke(avatarId == opt.id ? AppPalette.accentPrimary : AppPalette.borderSoft, lineWidth: 1.5))
                                    )
                                }
                                .buttonStyle(.plain)
                            }
                        }

                        Button {
                            Task { await saveProfile() }
                        } label: {
                            Label(app.t("שמור שינויים", "Save changes"), systemImage: "checkmark")
                        }
                        .buttonStyle(TactileButtonStyle())
                    }
                    .padding(14)
                    .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(AppPalette.surface).overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).stroke(AppPalette.borderSoft, lineWidth: 1.5)))

                    VStack(spacing: 9) {
                        if user.hasGoogle == true {
                            HStack(spacing: 6) {
                                Image(systemName: user.authProvider == "apple" ? "apple.logo" : "checkmark.seal.fill")
                                Text(user.authProvider == "apple" ? app.t("הפרופיל משויך ומגובה בחשבון אפל", "Profile linked and backed up with Apple") : app.t("הפרופיל משויך ומגובה בחשבון גוגל", "Profile linked and backed up with Google"))
                                    .font(.system(size: 13, weight: .bold))
                            }
                            .foregroundStyle(AppPalette.accentPrimary)
                            .padding(10)
                            .frame(maxWidth: .infinity)
                            .background(RoundedRectangle(cornerRadius: 11).fill(AppPalette.accentPrimarySoft))
                        } else {
                            HStack(spacing: 8) {
                                Button {
                                    Task { await linkProvider(apple: true) }
                                } label: {
                                    Label(app.t("שייך לאפל", "Link Apple"), systemImage: "apple.logo")
                                        .font(.system(size: 13, weight: .bold))
                                        .lineLimit(1).minimumScaleFactor(0.8)
                                }
                                .buttonStyle(TactileButtonStyle(fill: Color.primary, lip: Color.primary.opacity(0.75), textColor: Color(UIColor.systemBackground)))
                                .disabled(isLinking)

                                Button {
                                    Task { await linkProvider(apple: false) }
                                } label: {
                                    Label(app.t("שייך לגוגל", "Link Google"), systemImage: "g.circle.fill")
                                        .font(.system(size: 13, weight: .bold))
                                        .lineLimit(1).minimumScaleFactor(0.8)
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
                            Label(app.t("תזכורת בוקר יומית (08:30)", "Daily morning reminder (08:30)"), systemImage: "bell.badge")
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
                                Label(app.t("קוד שחזור", "Recovery code"), systemImage: "key.fill")
                                    .font(.system(size: 13, weight: .bold))
                                    .lineLimit(1).minimumScaleFactor(0.8)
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
                                Label(app.t("התנתק", "Sign out"), systemImage: "rectangle.portrait.and.arrow.right")
                                    .font(.system(size: 13, weight: .bold))
                                    .lineLimit(1).minimumScaleFactor(0.8)
                            }
                            .buttonStyle(TactileButtonStyle(fill: AppPalette.surface, lip: AppPalette.lipSoft, textColor: AppPalette.inkPrimary, border: AppPalette.borderSoft))
                        }

                        Divider().padding(.vertical, 2)

                        Button(role: .destructive) {
                            showDeleteConfirm = true
                        } label: {
                            Label(app.t("מחיקת פרופיל ונתונים לצמיתות", "Delete profile & data permanently"), systemImage: "trash")
                                .font(.system(size: 12, weight: .bold))
                        }
                    }
                    .padding(14)
                    .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(AppPalette.surface).overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).stroke(AppPalette.borderSoft, lineWidth: 1.5)))
                } else {
                    VStack(spacing: 12) {
                        Text(app.t("פרופיל שחקן", "Player Profile")).font(.system(size: 20, weight: .black, design: .rounded))
                        Text(app.t("התחבר עם חשבון אפל, גוגל או כינוי בלבד כדי לשמור התקדמות.", "Sign in with Apple, Google or just a nickname to save your progress."))
                            .foregroundStyle(AppPalette.inkSecondary)
                            .multilineTextAlignment(.center)
                        Button(app.t("כניסה או יצירת פרופיל", "Sign in or create profile")) { app.showAuthSheet = true }
                            .buttonStyle(TactileButtonStyle())
                    }
                    .padding(20)
                    .frame(maxWidth: .infinity)
                    .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(AppPalette.surface).overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).stroke(AppPalette.borderSoft, lineWidth: 1.5)))
                }
            }
            .padding(.horizontal, 14)
            .padding(.top, 8)
            .padding(.bottom, 18)
        }
        .onAppear {
            nickname = app.user?.nickname ?? ""
            avatarId = app.user?.avatarId ?? "owl"
            Task { reminderEnabled = await NotificationManager.isReminderEnabled() }
        }
        .alert(app.t("קוד שחזור חדש", "New recovery code"), isPresented: Binding(get: { newRecoveryCode != nil }, set: { if !$0 { newRecoveryCode = nil } })) {
            Button(app.t("העתק", "Copy")) {
                if let code = newRecoveryCode { UIPasteboard.general.string = code }
                newRecoveryCode = nil
            }
            Button(app.t("סגור", "Close"), role: .cancel) { newRecoveryCode = nil }
        } message: {
            Text(app.t("שמור קוד זה להתחברות ממכשיר אחר:", "Save this code to sign in from another device:") + "\n\(newRecoveryCode ?? "")")
        }
        .confirmationDialog(app.t("מחיקת פרופיל לצמיתות?", "Delete profile permanently?"), isPresented: $showDeleteConfirm, titleVisibility: .visible) {
            Button(app.t("אישור מחיקה סופית", "Confirm permanent deletion"), role: .destructive) {
                Task {
                    do { try await APIClient.shared.deleteAccount() }
                    catch { errorMsg = error.localizedDescription; return }
                    app.user = nil
                    app.selectedTab = .home
                    await app.loadAll()
                }
            }
            Button(app.t("ביטול", "Cancel"), role: .cancel) {}
        } message: {
            Text(app.t("פעולה זו מוחקת את הפרופיל, ההיסטוריה והתוצאות שלך לצמיתות ולא ניתנת לביטול.", "This permanently deletes your profile, history and scores and cannot be undone."))
        }
    }

    private func profileHeroCard(_ user: UserProfile) -> some View {
        let linked = user.hasGoogle == true
        let badge = linked
            ? (user.authProvider == "apple"
                ? app.t("מגובה בחשבון אפל", "Backed up with Apple")
                : app.t("מגובה בחשבון גוגל", "Backed up with Google"))
            : app.t("פרופיל מקומי (קוד שחזור)", "Local profile (recovery code)")

        return HStack(spacing: 12) {
            AvatarBadgeView(avatarId: user.avatarId, size: 52)
            VStack(alignment: .leading, spacing: 4) {
                Text(user.nickname)
                    .font(.system(size: 19, weight: .black, design: .rounded))
                    .foregroundStyle(AppPalette.inkPrimary)
                Text(badge)
                    .font(.system(size: 11, weight: .heavy))
                    .foregroundStyle(linked ? AppPalette.correct : AppPalette.inkSecondary)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 3)
                    .background(Capsule().fill(linked ? AppPalette.correctSoft : AppPalette.subtle))
            }
            Spacer()
        }
        .padding(14)
        .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(AppPalette.surface).overlay(RoundedRectangle(cornerRadius: 18, style: .continuous).stroke(AppPalette.borderSoft, lineWidth: 1.5)))
    }

    private var languageSettingsRow: some View {
        HStack {
            Label(app.t("שפה", "Language"), systemImage: "globe")
                .font(.system(size: 13, weight: .bold))
            Spacer()
            Picker("", selection: Binding(get: { app.lang }, set: { app.setLanguage($0) })) {
                Text("עברית").tag("he")
                Text("English").tag("en")
            }
            .pickerStyle(.segmented)
            .frame(maxWidth: 190)
        }
        .padding(12)
        .background(RoundedRectangle(cornerRadius: 16, style: .continuous).fill(AppPalette.surface).overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(AppPalette.borderSoft, lineWidth: 1.5)))
    }

    private func saveProfile() async {
        errorMsg = nil
        statusMsg = nil
        do {
            let res = try await APIClient.shared.updateProfile(nickname: nickname, avatarId: avatarId)
            if let u = res.user { app.user = u }
            Haptics.success()
            statusMsg = app.t("הפרופיל עודכן בהצלחה", "Profile updated successfully")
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
            statusMsg = apple ? app.t("הפרופיל שויך בהצלחה לחשבון אפל", "Profile linked to Apple successfully") : app.t("הפרופיל שויך בהצלחה לחשבון גוגל", "Profile linked to Google successfully")
        } catch {
            errorMsg = error.localizedDescription
        }
        isLinking = false
    }
}
