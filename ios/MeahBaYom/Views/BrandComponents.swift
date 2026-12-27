import SwiftUI

struct BrandLogoView: View {
    @EnvironmentObject private var app: AppState
    var compact: Bool = false

    var body: some View {
        HStack(spacing: compact ? 7 : 9) {
            ZStack {
                RoundedRectangle(cornerRadius: compact ? 10 : 12, style: .continuous)
                    .fill(AppPalette.accentPrimary)
                Circle()
                    .fill(Color(hexString: "#FAF8F3"))
                    .padding(compact ? 4.5 : 5.5)
                Text("100")
                    .font(.system(size: compact ? 11 : 13, weight: .black, design: .rounded))
                    .foregroundStyle(Color(hexString: "#162133"))
                    .kerning(-0.5)
            }
            .frame(width: compact ? 34 : 38, height: compact ? 34 : 38)

            VStack(alignment: .leading, spacing: 1) {
                Text(app.t("מאה ביום", "100 a Day"))
                    .font(.system(size: compact ? 18 : 19, weight: .black, design: .rounded))
                    .foregroundStyle(AppPalette.inkPrimary)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                    .allowsTightening(true)
                if !compact {
                    Text(app.t("עשרים שאלות חדשות בכל חצות", "20 fresh questions every midnight"))
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundStyle(AppPalette.inkSecondary)
                        .lineLimit(1)
                }
            }
        }
    }
}

struct AvatarBadgeView: View {
    let avatarId: String
    var size: CGFloat = 34

    private var choice: AvatarChoice {
        AvatarChoice.all.first(where: { $0.id == avatarId }) ?? AvatarChoice.all[0]
    }

    var body: some View {
        ZStack {
            Circle()
                .fill(Color(hexString: choice.bgHex))
            Image(systemName: choice.symbol)
                .font(.system(size: size * 0.46, weight: .bold))
                .foregroundStyle(Color(hexString: "#162133"))
        }
        .frame(width: size, height: size)
    }
}

struct VisualPromptView: View {
    let visualType: String?
    let visualPayload: String?

    var body: some View {
        if let visualType, let visualPayload,
           let data = visualPayload.data(using: .utf8),
           let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            Group {
                if visualType == "flag" {
                    flagView(obj)
                } else if visualType == "shape" || visualType == "diagram" {
                    shapeOrOrbitView(obj)
                }
            }
            .padding(10)
            .frame(maxWidth: .infinity)
            .background(
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .fill(AppPalette.subtle)
                    .overlay(
                        RoundedRectangle(cornerRadius: 12, style: .continuous)
                            .stroke(AppPalette.borderSoft, lineWidth: 1.5)
                    )
            )
        }
    }

    @ViewBuilder
    private func flagView(_ obj: [String: Any]) -> some View {
        let kind = obj["kind"] as? String ?? ""
        let colors = (obj["colors"] as? [String] ?? []).map { Color(hexString: $0) }
        ZStack {
            if kind == "hstripes" {
                VStack(spacing: 0) {
                    ForEach(colors.indices, id: \.self) { idx in colors[idx] }
                }
            } else if kind == "vstripes" {
                HStack(spacing: 0) {
                    ForEach(colors.indices, id: \.self) { idx in colors[idx] }
                }
            } else if kind == "circle", colors.count >= 2 {
                colors[0]
                Circle().fill(colors[1]).frame(width: 56, height: 56)
            } else if kind == "cross", colors.count >= 2 {
                colors[0]
                Rectangle().fill(colors[1]).frame(width: 24, height: 68)
                Rectangle().fill(colors[1]).frame(width: 68, height: 24)
            } else if kind == "nordic", colors.count >= 2 {
                colors[0]
                Rectangle().fill(colors[1]).frame(width: 20).offset(x: -24)
                Rectangle().fill(colors[1]).frame(height: 20)
                if colors.count >= 3 {
                    Rectangle().fill(colors[2]).frame(width: 10).offset(x: -24)
                    Rectangle().fill(colors[2]).frame(height: 10)
                }
            }
        }
        .frame(width: 170, height: 106)
        .clipShape(RoundedRectangle(cornerRadius: 6, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 6).stroke(AppPalette.borderSoft, lineWidth: 1))
        .environment(\.layoutDirection, .leftToRight)
    }

    @ViewBuilder
    private func shapeOrOrbitView(_ obj: [String: Any]) -> some View {
        let kind = obj["kind"] as? String ?? ""
        if kind == "polygon", let sides = obj["sides"] as? Int, sides >= 3 {
            PolygonShape(sides: sides)
                .fill(AppPalette.accentPrimarySoft)
                .overlay(PolygonShape(sides: sides).stroke(AppPalette.accentPrimary, lineWidth: 3.5))
                .frame(width: 96, height: 96)
        } else if kind == "orbit", let value = obj["value"] as? Int {
            HStack(spacing: 8) {
                Circle().fill(AppPalette.accentWarm).frame(width: 22, height: 22)
                ForEach(1...8, id: \.self) { idx in
                    VStack(spacing: 2) {
                        Circle()
                            .fill(idx == value ? AppPalette.accentPrimary : AppPalette.borderSoft)
                            .frame(width: idx == value ? 16 : 9, height: idx == value ? 16 : 9)
                        if idx == value {
                            Text("?")
                                .font(.system(size: 11, weight: .black))
                                .foregroundStyle(AppPalette.accentPrimary)
                        }
                    }
                }
            }
            .environment(\.layoutDirection, .leftToRight)
            .frame(height: 56)
        }
    }
}

struct PolygonShape: Shape {
    let sides: Int
    func path(in rect: CGRect) -> Path {
        let center = CGPoint(x: rect.midX, y: rect.midY)
        let radius = min(rect.width, rect.height) / 2.2
        var path = Path()
        for i in 0..<sides {
            let angle = (Double(i) * 2.0 * .pi / Double(sides)) - (.pi / 2.0)
            let pt = CGPoint(x: center.x + CGFloat(cos(angle)) * radius, y: center.y + CGFloat(sin(angle)) * radius)
            if i == 0 { path.move(to: pt) } else { path.addLine(to: pt) }
        }
        path.closeSubpath()
        return path
    }
}
