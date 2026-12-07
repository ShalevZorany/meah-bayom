import SwiftUI
import UIKit

enum AppPalette {
    static let canvas = Color(UIColor { tc in
        tc.userInterfaceStyle == .dark ? UIColor(hex: 0x111822) : UIColor(hex: 0xFAF8F3)
    })
    static let surface = Color(UIColor { tc in
        tc.userInterfaceStyle == .dark ? UIColor(hex: 0x1A2433) : UIColor(hex: 0xFFFFFF)
    })
    static let subtle = Color(UIColor { tc in
        tc.userInterfaceStyle == .dark ? UIColor(hex: 0x222F42) : UIColor(hex: 0xF2EFE6)
    })
    static let inkPrimary = Color(UIColor { tc in
        tc.userInterfaceStyle == .dark ? UIColor(hex: 0xF3F6FA) : UIColor(hex: 0x162133)
    })
    static let inkSecondary = Color(UIColor { tc in
        tc.userInterfaceStyle == .dark ? UIColor(hex: 0xB5C3D6) : UIColor(hex: 0x4B586B)
    })
    static let borderStrong = Color(UIColor { tc in
        tc.userInterfaceStyle == .dark ? UIColor(hex: 0x4A607D) : UIColor(hex: 0x1E2C40)
    })
    static let borderSoft = Color(UIColor { tc in
        tc.userInterfaceStyle == .dark ? UIColor(hex: 0x2D3D54) : UIColor(hex: 0xDCD6C8)
    })
    static let lipSoft = Color(UIColor { tc in
        tc.userInterfaceStyle == .dark ? UIColor(hex: 0x0C121B) : UIColor(hex: 0xCFC8B8)
    })
    static let accentPrimary = Color(UIColor { tc in
        tc.userInterfaceStyle == .dark ? UIColor(hex: 0x4DA8E8) : UIColor(hex: 0x0E6BA8)
    })
    static let accentPrimaryDark = Color(UIColor { tc in
        tc.userInterfaceStyle == .dark ? UIColor(hex: 0x2B7CB8) : UIColor(hex: 0x094E7D)
    })
    static let accentPrimarySoft = Color(UIColor { tc in
        tc.userInterfaceStyle == .dark ? UIColor(hex: 0x173047) : UIColor(hex: 0xE5F1F9)
    })
    static let accentWarm = Color(UIColor { tc in
        tc.userInterfaceStyle == .dark ? UIColor(hex: 0xF4B03E) : UIColor(hex: 0xD98212)
    })
    static let accentWarmSoft = Color(UIColor { tc in
        tc.userInterfaceStyle == .dark ? UIColor(hex: 0x352915) : UIColor(hex: 0xFDF2DF)
    })
    static let correct = Color(UIColor { tc in
        tc.userInterfaceStyle == .dark ? UIColor(hex: 0x2DC48B) : UIColor(hex: 0x157A56)
    })
    static let correctSoft = Color(UIColor { tc in
        tc.userInterfaceStyle == .dark ? UIColor(hex: 0x133528) : UIColor(hex: 0xE5F5EE)
    })
    static let wrong = Color(UIColor { tc in
        tc.userInterfaceStyle == .dark ? UIColor(hex: 0xF0675E) : UIColor(hex: 0xC4362D)
    })
    static let wrongSoft = Color(UIColor { tc in
        tc.userInterfaceStyle == .dark ? UIColor(hex: 0x3A1C1B) : UIColor(hex: 0xFDECEB)
    })
}

extension UIColor {
    convenience init(hex: UInt32) {
        let r = CGFloat((hex >> 16) & 0xFF) / 255.0
        let g = CGFloat((hex >> 8) & 0xFF) / 255.0
        let b = CGFloat(hex & 0xFF) / 255.0
        self.init(red: r, green: g, blue: b, alpha: 1.0)
    }
}

extension Color {
    init(hexString: String) {
        let cleaned = hexString.trimmingCharacters(in: CharacterSet.alphanumerics.inverted)
        var int: UInt64 = 0
        Scanner(string: cleaned).scanHexInt64(&int)
        self.init(UIColor(hex: UInt32(int)))
    }
}

enum Haptics {
    static func light() {
        UIImpactFeedbackGenerator(style: .light).impactOccurred()
    }
    static func medium() {
        UIImpactFeedbackGenerator(style: .medium).impactOccurred()
    }
    static func success() {
        UINotificationFeedbackGenerator().notificationOccurred(.success)
    }
    static func error() {
        UINotificationFeedbackGenerator().notificationOccurred(.error)
    }
}

struct TactileButtonStyle: ButtonStyle {
    var fill: Color = AppPalette.accentPrimary
    var lip: Color = AppPalette.accentPrimaryDark
    var textColor: Color = .white
    var border: Color? = nil

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(.headline, design: .rounded, weight: .bold))
            .foregroundStyle(textColor)
            .frame(maxWidth: .infinity)
            .padding(.vertical, 13)
            .padding(.horizontal, 16)
            .background(
                ZStack {
                    RoundedRectangle(cornerRadius: 14, style: .continuous)
                        .fill(lip)
                        .offset(y: configuration.isPressed ? 1 : 3.5)
                    RoundedRectangle(cornerRadius: 14, style: .continuous)
                        .fill(fill)
                        .overlay(
                            RoundedRectangle(cornerRadius: 14, style: .continuous)
                                .stroke(border ?? lip, lineWidth: 1.5)
                        )
                        .offset(y: configuration.isPressed ? 2.5 : 0)
                }
            )
            .animation(.easeOut(duration: 0.08), value: configuration.isPressed)
    }
}

func formatIsraelShortDate(_ iso: String) -> String {
    let parts = iso.split(separator: "-")
    guard parts.count == 3 else { return iso }
    return "\(parts[2]).\(parts[1]).\(parts[0])"
}
