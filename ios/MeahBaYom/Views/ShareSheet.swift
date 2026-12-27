import SwiftUI
import UIKit

struct ShareSheet: View {
    @EnvironmentObject private var app: AppState
    @Environment(\.dismiss) private var dismiss

    @State private var draftText = ""
    @State private var sharingText = false
    @State private var storyImage: UIImage? = nil
    @State private var sharingImage = false
    @State private var copied = false

    private let directChannels: [SocialNetwork] = [.whatsapp, .telegram, .x, .facebook]

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 12) {
                    Text(app.t("שתפו בלחיצה אחת בלי לחשוף שאלות או תשובות:", "Share directly without revealing any questions or answers:"))
                        .font(.system(size: 13))
                        .foregroundStyle(AppPalette.inkSecondary)
                        .frame(maxWidth: .infinity, alignment: .leading)

                    if let p = app.progress, !app.questions.isEmpty {
                        let usedHints = app.questions.filter { $0.hint != nil }.count
                        let rank = DailyRank.forScore(p.score, usedHints: usedHints, en: app.isEn)
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("\(p.score)/100")
                                    .font(.system(size: 22, weight: .black, design: .rounded))
                                    .foregroundStyle(AppPalette.accentPrimary)
                                Text(rank.title)
                                    .font(.system(size: 14, weight: .heavy))
                                    .foregroundStyle(AppPalette.inkPrimary)
                                Text(app.t("\(p.correctCount)/20 נכונות · \(usedHints) רמזים", "\(p.correctCount)/20 correct · \(usedHints) hints"))
                                    .font(.system(size: 12, weight: .semibold))
                                    .foregroundStyle(AppPalette.inkSecondary)
                            }
                            Spacer()
                            LazyVGrid(columns: Array(repeating: GridItem(.fixed(13), spacing: 3), count: 5), spacing: 3) {
                                ForEach(0..<min(20, app.questions.count), id: \.self) { i in
                                    let q = app.questions[i]
                                    RoundedRectangle(cornerRadius: 3)
                                        .fill(q.isCorrect == true ? (q.hint != nil ? AppPalette.accentWarm : AppPalette.correct) : AppPalette.wrong)
                                        .frame(width: 13, height: 13)
                                }
                            }
                            .frame(width: 80)
                            .environment(\.layoutDirection, .leftToRight)
                        }
                        .padding(12)
                        .background(RoundedRectangle(cornerRadius: 14).fill(AppPalette.subtle))
                    }

                    LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: 2), spacing: 8) {
                        ForEach(directChannels) { net in
                            Button {
                                Haptics.light()
                                FirebaseService.shared.logEvent("share_\(net.rawValue)", parameters: ["mode": "daily"])
                                if let url = net.channelURL(text: draftText) {
                                    UIApplication.shared.open(url)
                                }
                            } label: {
                                Text(channelName(net))
                                    .font(.system(size: 15, weight: .heavy, design: .rounded))
                                    .foregroundStyle(.white)
                                    .frame(maxWidth: .infinity, minHeight: 44)
                                    .background(RoundedRectangle(cornerRadius: 12).fill(channelColor(net)))
                            }
                            .buttonStyle(.plain)
                        }
                    }

                    TextEditor(text: $draftText)
                        .font(.system(size: 14))
                        .padding(8)
                        .frame(minHeight: 165)
                        .scrollContentBackground(.hidden)
                        .background(RoundedRectangle(cornerRadius: 12).fill(AppPalette.surface).overlay(RoundedRectangle(cornerRadius: 12).stroke(AppPalette.borderSoft, lineWidth: 1.5)))

                    Button {
                        UIPasteboard.general.string = draftText
                        Haptics.success()
                        copied = true
                        FirebaseService.shared.logEvent("share_copy", parameters: ["mode": "daily"])
                    } label: {
                        Label(
                            copied ? app.t("הטקסט הועתק ללוח!", "Copied!") : app.t("העתקת טקסט", "Copy text"),
                            systemImage: copied ? "checkmark" : "doc.on.doc"
                        )
                    }
                    .buttonStyle(TactileButtonStyle(fill: copied ? AppPalette.accentWarm : AppPalette.accentPrimary, lip: copied ? AppPalette.accentWarm.opacity(0.75) : AppPalette.accentPrimaryDark))

                    Button {
                        Haptics.light()
                        FirebaseService.shared.logEvent("share_instagram", parameters: ["mode": "daily"])
                        if let p = app.progress {
                            storyImage = StoryImageRenderer.render(progress: p, questions: app.questions, en: app.isEn)
                            sharingImage = true
                        }
                    } label: {
                        Label(
                            app.t("תמונת תוצאה לסטורי באינסטגרם", "Instagram Story image (9:16)"),
                            systemImage: "photo.on.rectangle.angled"
                        )
                    }
                    .buttonStyle(TactileButtonStyle(fill: Color(red: 0.80, green: 0.21, blue: 0.45), lip: Color(red: 0.60, green: 0.14, blue: 0.34)))

                    Button { sharingText = true } label: {
                        Label(app.t("פתח תפריט שיתוף במכשיר", "Open iPhone share sheet"), systemImage: "square.and.arrow.up")
                    }
                    .buttonStyle(TactileButtonStyle(fill: AppPalette.surface, lip: AppPalette.lipSoft, textColor: AppPalette.inkPrimary, border: AppPalette.borderSoft))
                }
                .padding(16)
            }
            .background(AppPalette.canvas)
            .navigationTitle(app.t("שיתוף תוצאה", "Share Result"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(app.t("סגירה", "Close")) { dismiss() }
                }
            }
            .onAppear {
                refreshDraft()
                FirebaseService.shared.logEvent("share_clicked", parameters: ["mode": "daily"])
            }
            .sheet(isPresented: $sharingText) { ResultActivity(items: [draftText]) }
            .sheet(isPresented: $sharingImage) {
                if let img = storyImage {
                    ResultActivity(items: [img])
                }
            }
        }
        .presentationDetents([.large])
        .environment(\.layoutDirection, app.layoutDirection)
    }

    private func channelName(_ net: SocialNetwork) -> String {
        switch net {
        case .whatsapp: return "WhatsApp"
        case .telegram: return "Telegram"
        case .x: return "X"
        case .facebook: return "Facebook"
        default: return net.label
        }
    }

    private func channelColor(_ net: SocialNetwork) -> Color {
        switch net {
        case .whatsapp: return Color(red: 0.12, green: 0.62, blue: 0.33)
        case .telegram: return Color(red: 0.13, green: 0.62, blue: 0.85)
        case .x: return Color(red: 0.11, green: 0.15, blue: 0.20)
        case .facebook: return Color(red: 0.09, green: 0.47, blue: 0.95)
        default: return AppPalette.accentPrimary
        }
    }

    private func refreshDraft() {
        copied = false
        if let p = app.progress {
            draftText = SocialNetwork.whatsapp.buildCopy(progress: p, questions: app.questions, en: app.isEn)
        }
    }
}

private struct ResultActivity: UIViewControllerRepresentable {
    let items: [Any]
    func makeUIViewController(context: Context) -> UIActivityViewController {
        let vc = UIActivityViewController(activityItems: items, applicationActivities: nil)
        vc.completionWithItemsHandler = { _, completed, _, _ in
            if completed {
                Task { @MainActor in
                    FirebaseService.shared.logEvent("share_completed", parameters: ["mode": "daily"])
                }
            }
        }
        return vc
    }
    func updateUIViewController(_ vc: UIActivityViewController, context: Context) {}
}

enum StoryImageRenderer {
    static func render(progress: DailyProgress, questions: [ClientQuestion], en: Bool) -> UIImage {
        let size = CGSize(width: 1080, height: 1920)
        let format = UIGraphicsImageRendererFormat.default()
        format.scale = 1
        let renderer = UIGraphicsImageRenderer(size: size, format: format)
        return renderer.image { ctx in
            let cg = ctx.cgContext
            let colors = [
                UIColor(red: 0.055, green: 0.42, blue: 0.66, alpha: 1).cgColor,
                UIColor(red: 0.03, green: 0.23, blue: 0.37, alpha: 1).cgColor,
            ]
            if let gradient = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: colors as CFArray, locations: [0, 1]) {
                cg.drawLinearGradient(gradient, start: .zero, end: CGPoint(x: size.width, y: size.height), options: [])
            }

            let cardRect = CGRect(x: 86, y: 230, width: size.width - 172, height: 1440)
            let cardPath = UIBezierPath(roundedRect: cardRect, cornerRadius: 54)
            UIColor(red: 0.98, green: 0.97, blue: 0.95, alpha: 1).setFill()
            cardPath.fill()

            let centerStyle = NSMutableParagraphStyle()
            centerStyle.alignment = .center

            let title = en ? "100 a Day" : "מאה ביום"
            (title as NSString).draw(
                in: CGRect(x: 86, y: 390, width: size.width - 172, height: 120),
                withAttributes: [
                    .font: UIFont.systemFont(ofSize: 92, weight: .black),
                    .foregroundColor: UIColor(red: 0.09, green: 0.14, blue: 0.20, alpha: 1),
                    .paragraphStyle: centerStyle,
                ]
            )

            let dateStr = formatIsraelShortDate(progress.gameDate)
            (dateStr as NSString).draw(
                in: CGRect(x: 86, y: 512, width: size.width - 172, height: 60),
                withAttributes: [
                    .font: UIFont.systemFont(ofSize: 42, weight: .semibold),
                    .foregroundColor: UIColor(red: 0.32, green: 0.38, blue: 0.46, alpha: 1),
                    .paragraphStyle: centerStyle,
                ]
            )

            // 4x5 grid of 20 cells
            let cols = 5, rows = 4
            let cell: CGFloat = 118, gap: CGFloat = 24
            let gridW = CGFloat(cols) * cell + CGFloat(cols - 1) * gap
            let startX = (size.width - gridW) / 2
            let startY: CGFloat = 640

            for i in 0..<20 {
                let r = i / cols
                let c = i % cols
                let rect = CGRect(x: startX + CGFloat(c) * (cell + gap), y: startY + CGFloat(r) * (cell + gap), width: cell, height: cell)
                let q = i < questions.count ? questions[i] : nil
                let fill: UIColor = (q?.isCorrect == true)
                    ? (q?.hint != nil ? UIColor(red: 0.94, green: 0.55, blue: 0.0, alpha: 1) : UIColor(red: 0.18, green: 0.62, blue: 0.27, alpha: 1))
                    : UIColor(red: 0.88, green: 0.19, blue: 0.19, alpha: 1)
                fill.setFill()
                UIBezierPath(roundedRect: rect, cornerRadius: 24).fill()
            }

            let used = questions.filter { $0.hint != nil }.count
            let rank = DailyRank.forScore(progress.score, usedHints: used, en: en)
            let scoreY = startY + CGFloat(rows) * cell + CGFloat(rows - 1) * gap + 50
            ("\(progress.score)/100" as NSString).draw(
                in: CGRect(x: 86, y: scoreY, width: size.width - 172, height: 126),
                withAttributes: [
                    .font: UIFont.systemFont(ofSize: 108, weight: .black),
                    .foregroundColor: UIColor(red: 0.055, green: 0.42, blue: 0.66, alpha: 1),
                    .paragraphStyle: centerStyle,
                ]
            )

            (rank.title as NSString).draw(
                in: CGRect(x: 86, y: scoreY + 118, width: size.width - 172, height: 60),
                withAttributes: [
                    .font: UIFont.systemFont(ofSize: 44, weight: .heavy),
                    .foregroundColor: UIColor(red: 0.09, green: 0.14, blue: 0.20, alpha: 1),
                    .paragraphStyle: centerStyle,
                ]
            )

            let summary = en
                ? "\(progress.correctCount)/20 correct  |  \(used) hints"
                : "\(progress.correctCount)/20 נכונות  |  \(used) רמזים"
            (summary as NSString).draw(
                in: CGRect(x: 86, y: scoreY + 182, width: size.width - 172, height: 52),
                withAttributes: [
                    .font: UIFont.systemFont(ofSize: 34, weight: .bold),
                    .foregroundColor: UIColor(red: 0.32, green: 0.38, blue: 0.46, alpha: 1),
                    .paragraphStyle: centerStyle,
                ]
            )

            let ctaRect = CGRect(x: size.width / 2 - 250, y: scoreY + 258, width: 500, height: 92)
            UIColor(red: 0.055, green: 0.42, blue: 0.66, alpha: 1).setFill()
            UIBezierPath(roundedRect: ctaRect, cornerRadius: 46).fill()
            let cta = en ? "Who can beat me?" : "מי מנצח אותי?"
            (cta as NSString).draw(
                in: CGRect(x: ctaRect.minX, y: ctaRect.minY + 18, width: ctaRect.width, height: 60),
                withAttributes: [
                    .font: UIFont.systemFont(ofSize: 44, weight: .heavy),
                    .foregroundColor: UIColor.white,
                    .paragraphStyle: centerStyle,
                ]
            )

            ("meah-bayom.connection-lab-il.workers.dev" as NSString).draw(
                in: CGRect(x: 86, y: cardRect.maxY - 90, width: size.width - 172, height: 48),
                withAttributes: [
                    .font: UIFont.systemFont(ofSize: 28, weight: .semibold),
                    .foregroundColor: UIColor(red: 0.32, green: 0.38, blue: 0.46, alpha: 1),
                    .paragraphStyle: centerStyle,
                ]
            )
        }
    }
}
