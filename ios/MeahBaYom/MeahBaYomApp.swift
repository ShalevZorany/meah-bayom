import SwiftUI

@main
struct MeahBaYomApp: App {
    @StateObject private var appState = AppState()

    init() {
        FirebaseService.shared.configure()
    }

    var body: some Scene {
        WindowGroup {
            RootShellView()
                .environmentObject(appState)
                .environment(\.layoutDirection, .rightToLeft)
                .preferredColorScheme(appState.preferredColorScheme)
                .onOpenURL { url in
                    _ = FirebaseService.shared.handleOpenURL(url)
                }
                .task {
                    await appState.loadAll()
                }
        }
    }
}

struct RootShellView: View {
    @EnvironmentObject private var app: AppState

    var body: some View {
        ZStack {
            AppPalette.canvas.ignoresSafeArea()

            if let playOrder = app.activePlayOrder {
                PlayView(currentOrder: playOrder)
            } else {
                VStack(spacing: 0) {
                    topHeader

                    TabView(selection: $app.selectedTab) {
                        HomeView()
                            .tabItem { Label("המשחק", systemImage: "square.grid.2x2.fill") }
                            .tag(MainTab.home)

                        LeaderboardView()
                            .tabItem { Label("מובילים", systemImage: "trophy.fill") }
                            .tag(MainTab.leaderboard)

                        StatsView()
                            .tabItem { Label("סטטיסטיקה", systemImage: "chart.bar.fill") }
                            .tag(MainTab.stats)

                        ProfileView()
                            .tabItem { Label("פרופיל", systemImage: "person.fill") }
                            .tag(MainTab.profile)
                    }
                    .tint(AppPalette.accentPrimary)
                }
            }
        }
        .sheet(isPresented: $app.showAuthSheet) {
            AuthSheet()
        }
        .sheet(isPresented: $app.showShareSheet) {
            ShareSheet()
        }
        .sheet(item: $app.infoSheetTab) { tab in
            InfoSheet(tab: tab)
        }
    }

    private var topHeader: some View {
        HStack(spacing: 8) {
            BrandLogoView(compact: false)
            Spacer()

            Button {
                Haptics.light()
                app.infoSheetTab = .how
            } label: {
                Image(systemName: "questionmark.circle")
                    .font(.system(size: 18, weight: .semibold))
                    .frame(width: 36, height: 36)
                    .background(RoundedRectangle(cornerRadius: 10).fill(AppPalette.surface).overlay(RoundedRectangle(cornerRadius: 10).stroke(AppPalette.borderSoft, lineWidth: 1.5)))
            }
            .buttonStyle(.plain)

            Button {
                app.toggleTheme()
            } label: {
                Image(systemName: app.themePreference == "dark" ? "sun.max" : "moon")
                    .font(.system(size: 17, weight: .semibold))
                    .frame(width: 36, height: 36)
                    .background(RoundedRectangle(cornerRadius: 10).fill(AppPalette.surface).overlay(RoundedRectangle(cornerRadius: 10).stroke(AppPalette.borderSoft, lineWidth: 1.5)))
            }
            .buttonStyle(.plain)

            if let user = app.user {
                Button {
                    app.selectedTab = .profile
                } label: {
                    HStack(spacing: 6) {
                        AvatarBadgeView(avatarId: user.avatarId, size: 24)
                        Text(user.nickname)
                            .font(.system(size: 13, weight: .bold))
                            .lineLimit(1)
                    }
                    .padding(.horizontal, 9)
                    .padding(.vertical, 6)
                    .background(Capsule().fill(AppPalette.surface).overlay(Capsule().stroke(AppPalette.borderSoft, lineWidth: 1.5)))
                }
                .buttonStyle(.plain)
            } else {
                Button {
                    app.showAuthSheet = true
                } label: {
                    Text("כניסה")
                        .font(.system(size: 13, weight: .bold))
                        .foregroundStyle(.white)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 8)
                        .background(Capsule().fill(AppPalette.accentPrimary))
                }
                .buttonStyle(.plain)
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 8)
        .background(AppPalette.canvas)
        .overlay(Divider(), alignment: .bottom)
    }
}
