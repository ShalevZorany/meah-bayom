import SwiftUI

struct ShareSheet: View {
    @EnvironmentObject private var app: AppState
    @Environment(\.dismiss) private var dismiss

    @State private var selectedNetwork: SocialNetwork = .whatsapp
    @State private var draftText = ""
    @State private var sharing = false
    @State private var copied = false

    var body: some View {
        NavigationStack {
            VStack(spacing: 12) {
                Text(app.t("בחר רשת חברתית, העתק את הנוסח המותאם והדבק בקלות (ללא חשיפת תשובות):", "Pick a network, copy the tailored text and paste it (no answers revealed):"))
                    .font(.system(size: 13))
                    .foregroundStyle(AppPalette.inkSecondary)
                    .frame(maxWidth: .infinity, alignment: .leading)

                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 6), count: 3), spacing: 6) {
                    ForEach(SocialNetwork.allCases) { net in
                        Button {
                            Haptics.light()
                            selectedNetwork = net
                            refreshDraft()
                        } label: {
                            Text(net.label)
                                .font(.system(size: 13, weight: .bold, design: .rounded))
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 9)
                                .background(
                                    RoundedRectangle(cornerRadius: 10)
                                        .fill(selectedNetwork == net ? AppPalette.accentPrimarySoft : AppPalette.surface)
                                        .overlay(RoundedRectangle(cornerRadius: 10).stroke(selectedNetwork == net ? AppPalette.accentPrimary : AppPalette.borderSoft, lineWidth: 1.5))
                                )
                                .foregroundStyle(selectedNetwork == net ? AppPalette.accentPrimary : AppPalette.inkSecondary)
                        }
                        .buttonStyle(.plain)
                    }
                }

                TextEditor(text: $draftText)
                    .font(.system(size: 14))
                    .padding(8)
                    .frame(minHeight: 150)
                    .scrollContentBackground(.hidden)
                    .background(RoundedRectangle(cornerRadius: 12).fill(AppPalette.surface).overlay(RoundedRectangle(cornerRadius: 12).stroke(AppPalette.borderSoft, lineWidth: 1.5)))

                Button {
                    UIPasteboard.general.string = draftText
                    Haptics.success()
                    copied = true
                    FirebaseService.shared.logEvent("share_copied", parameters: ["social_network": selectedNetwork.rawValue])
                } label: {
                    Label(
                        copied ? app.t("הועתק ללוח! מוכן להדבקה ב-\(selectedNetwork.label)", "Copied! Ready to paste into \(selectedNetwork.label)") : app.t("העתק נוסח ל-\(selectedNetwork.label)", "Copy text for \(selectedNetwork.label)"),
                        systemImage: copied ? "checkmark" : "doc.on.doc"
                    )
                }
                .buttonStyle(TactileButtonStyle(fill: copied ? AppPalette.accentWarm : AppPalette.accentPrimary, lip: copied ? AppPalette.accentWarm.opacity(0.75) : AppPalette.accentPrimaryDark))

                Button { sharing = true } label: {
                    Label(app.t("פתח תפריט שיתוף באייפון", "Open iPhone share sheet"), systemImage: "square.and.arrow.up")
                }
                .buttonStyle(TactileButtonStyle(fill: AppPalette.surface, lip: AppPalette.lipSoft, textColor: AppPalette.inkPrimary, border: AppPalette.borderSoft))

                Spacer(minLength: 0)
            }
            .padding(16)
            .background(AppPalette.canvas)
            .navigationTitle(app.t("שיתוף ופרסום תוצאה", "Share Score"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(app.t("סגירה", "Close")) { dismiss() }
                }
            }
            .onAppear { refreshDraft(); FirebaseService.shared.logEvent("share_clicked", parameters: ["mode":"daily"]) }
            .sheet(isPresented: $sharing) { ResultActivity(text: draftText) }
        }
        .presentationDetents([.large])
        .environment(\.layoutDirection, app.layoutDirection)
    }

    private func refreshDraft() {
        copied = false
        if let p = app.progress {
            draftText = selectedNetwork.buildCopy(progress: p, questions: app.questions, en: app.isEn)
        }
    }
}

private struct ResultActivity: UIViewControllerRepresentable {
    let text: String
    func makeUIViewController(context: Context) -> UIActivityViewController {
        let vc = UIActivityViewController(activityItems: [text], applicationActivities: nil)
        vc.completionWithItemsHandler = { _, completed, _, _ in
            if completed { Task { @MainActor in FirebaseService.shared.logEvent("share_completed", parameters: ["mode":"daily"]) } }
        }
        return vc
    }
    func updateUIViewController(_ vc: UIActivityViewController, context: Context) {}
}
