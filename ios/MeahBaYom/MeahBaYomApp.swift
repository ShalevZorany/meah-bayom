import SwiftUI
import AppIntents
import Combine

@main
struct MeahBaYomApp: App {
    @Environment(\.scenePhase) private var scenePhase
    @StateObject private var appState = AppState()
    @State private var needsForegroundRefresh = false

    init() {
        FirebaseService.shared.configure()
    }

    var body: some Scene {
        WindowGroup {
            RootShellView()
                .modifier(LiveConnection())
                .environmentObject(appState)
                .environment(\.layoutDirection, appState.layoutDirection)
                .preferredColorScheme(appState.preferredColorScheme)
                .onChange(of: SiriNavigation.shared.request, initial: true) { _, request in
                    guard request != nil else { return }
                    SiriNavigation.shared.request = nil
                    appState.activePlayOrder = nil
                    appState.selectedTab = .stats
                }
                .onOpenURL { url in
                    _ = FirebaseService.shared.handleOpenURL(url)
                }
                .onReceive(Timer.publish(every: 15, on: .main, in: .common).autoconnect()) { _ in
                    FirebaseService.shared.tick(scenePhase == .active)
                }
                .task {
                    await appState.loadAll()
                }
                .onChange(of: scenePhase) { _, phase in
                    FirebaseService.shared.tick(phase == .active)
                    if phase == .background { needsForegroundRefresh = true }
                    if phase == .active && needsForegroundRefresh {
                        needsForegroundRefresh = false
                        if appState.activePlayOrder == nil && !appState.showAuthSheet {
                            Task { await appState.loadAll() }
                        }
                    }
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
                PlayView(currentOrder: playOrder).environmentObject(app)
            } else {
                VStack(spacing: 0) {
                    topHeader

                    TabView(selection: $app.selectedTab) {
                        HomeView()
                            .tabItem { Label(app.t("המשחק", "Play"), systemImage: "square.grid.2x2.fill") }
                            .tag(MainTab.home)

                        LeaderboardView()
                            .tabItem { Label(app.t("מובילים", "Leaders"), systemImage: "trophy.fill") }
                            .tag(MainTab.leaderboard)

                        StatsView()
                            .tabItem { Label(app.t("סטטיסטיקה", "Stats"), systemImage: "chart.bar.fill") }
                            .tag(MainTab.stats)

                        ProfileView()
                            .tabItem { Label(app.t("פרופיל", "Profile"), systemImage: "person.fill") }
                            .tag(MainTab.profile)
                    }
                    .tint(AppPalette.accentPrimary)
                }
            }
        }
        .sheet(isPresented: $app.showAuthSheet, onDismiss: app.resumeAfterAuth) {
            AuthSheet()
        }
        .sheet(isPresented: $app.showShareSheet) {
            ShareSheet().environmentObject(app)
        }
        .sheet(item: $app.infoSheetTab) { tab in
            InfoSheet(tab: tab)
        }
    }

    private var topHeader: some View {
        ViewThatFits(in: .horizontal) {
            if app.selectedTab == .home {
                HStack(spacing: 4) {
                    BrandLogoView(compact: true)
                    Spacer()
                    Button(action: app.toggleTheme) { Image(systemName: themeIcon).headerControl() }
                        .accessibilityLabel(themeTitle)
                    Button(action: showHelp) { Image(systemName: "questionmark.circle").headerControl() }
                        .accessibilityLabel(helpTitle)
                    Menu {
                        Button(app.isEn ? "עברית" : "English", systemImage: "globe", action: app.toggleLanguage)
                        if app.user == nil {
                            Button(app.t("כניסה", "Sign in"), systemImage: "person", action: { app.showAuthSheet = true })
                        } else {
                            Button(app.t("פרופיל", "Profile"), systemImage: "person", action: { app.selectedTab = .profile })
                        }
                    } label: { Image(systemName: "line.3.horizontal").headerControl() }
                    .accessibilityLabel(app.t("תפריט", "Menu"))
                }.font(.title3.bold()).buttonStyle(.plain)
            } else {
                header(compact: false, grouped: false)
            }
            header(compact: true, grouped: false)
            header(compact: true, grouped: true)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 8)
        .background(AppPalette.canvas)
        .overlay(alignment: .bottom) {
            if app.selectedTab != .home { Divider() }
        }
    }

    private func header(compact: Bool, grouped: Bool) -> some View {
        HStack(spacing: 6) {
            BrandLogoView(compact: compact)
                .accessibilityElement(children: .combine)
                .accessibilityAddTraits(.isHeader)
            Spacer(minLength: 2)
            Button { app.toggleLanguage() } label: {
                Text(app.isEn ? "עב" : "EN")
                    .font(.system(size: 13, weight: .heavy, design: .rounded))
                    .headerControl()
            }
            .accessibilityLabel(app.isEn ? "החלף שפה לעברית" : "Switch language to English")

            if grouped {
                Menu {
                    Button(helpTitle, systemImage: "questionmark.circle", action: showHelp)
                    Button(themeTitle, systemImage: themeIcon, action: app.toggleTheme)
                } label: {
                    Image(systemName: "ellipsis").headerControl()
                }
                .accessibilityLabel(app.t("אפשרויות נוספות", "More options"))
            } else {
                Button(action: showHelp) {
                    Image(systemName: "questionmark.circle").headerControl()
                }
                .accessibilityLabel(helpTitle)
                Button(action: app.toggleTheme) {
                    Image(systemName: themeIcon).headerControl()
                }
                .accessibilityLabel(themeTitle)
            }

            if let user = app.user {
                Button { app.selectedTab = .profile } label: {
                    HStack(spacing: 6) {
                        AvatarBadgeView(avatarId: user.avatarId, size: 26)
                        if !compact {
                            Text(user.nickname)
                                .font(.system(size: 13, weight: .bold))
                                .lineLimit(1)
                        }
                    }
                    .padding(.horizontal, compact ? 5 : 10)
                    .frame(height: 36)
                    .background(Capsule().fill(AppPalette.surface).overlay(Capsule().stroke(AppPalette.borderSoft, lineWidth: 1.5)))
                }
                .accessibilityLabel(app.t("פרופיל", "Profile") + ", " + user.nickname)
            } else {
                Button { app.showAuthSheet = true } label: {
                    if compact {
                        Image(systemName: "person.badge.plus").headerControl()
                    } else {
                        Text(app.t("כניסה", "Sign in"))
                            .font(.system(size: 13, weight: .bold))
                            .foregroundStyle(.white)
                            .padding(.horizontal, 12)
                            .frame(height: 36)
                            .background(Capsule().fill(AppPalette.accentPrimary))
                    }
                }
                .accessibilityLabel(app.t("כניסה", "Sign in"))
            }
        }
        .buttonStyle(.plain)
        .font(.system(size: 18, weight: .semibold))
    }

    private var helpTitle: String { app.t("איך משחקים", "How to play") }
    private var themeIcon: String { app.themePreference == "dark" ? "sun.max" : "moon" }
    private var themeTitle: String {
        app.themePreference == "dark" ? app.t("מעבר למצב בהיר", "Light mode") : app.t("מעבר למצב כהה", "Dark mode")
    }

    private func showHelp() {
        Haptics.light()
        app.infoSheetTab = .how
    }
}

private extension View {
    func headerControl() -> some View {
        frame(width: 36, height: 36)
            .background(RoundedRectangle(cornerRadius: 10, style: .continuous)
                .fill(AppPalette.surface)
                .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous)
                    .stroke(AppPalette.borderSoft, lineWidth: 1.5)))
    }
}

@MainActor @Observable
private final class SiriNavigation {
    static let shared = SiriNavigation()
    var request: UUID?
}

struct StudyStatsIntent: AppIntent {
    static var title: LocalizedStringResource = "הצגת סטטיסטיקה"
    static var authenticationPolicy: IntentAuthenticationPolicy { .requiresAuthentication }
    static var openAppWhenRun: Bool { true }
    @MainActor
    func perform() async throws -> some IntentResult {
        SiriNavigation.shared.request = UUID()
        return .result()
    }
}

struct StudyStatsShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: StudyStatsIntent(), phrases: [
            "הצג את ההתקדמות שלי ב-\(.applicationName)",
            "Show my progress in \(.applicationName)"
        ], shortTitle: "הצגת סטטיסטיקה", systemImageName: "chart.bar")
    }
}
