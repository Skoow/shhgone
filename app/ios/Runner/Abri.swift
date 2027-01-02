import UIKit

/// Notre logo sur fond noir : ce que montrent une capture interdite, un enregistrement d'écran et le sélecteur d'apps.
final class Masque: UIView {
  private let trait = CAShapeLayer(), point = CAShapeLayer()

  override init(frame: CGRect) {
    super.init(frame: frame)
    backgroundColor = .black
    isUserInteractionEnabled = false
    isAccessibilityElement = false
    autoresizingMask = [.flexibleWidth, .flexibleHeight]
    let s = UIBezierPath()
    s.move(to: CGPoint(x: 77, y: 22))
    s.addLine(to: CGPoint(x: 37.5, y: 22))
    s.addArc(withCenter: CGPoint(x: 37.5, y: 36), radius: 14, startAngle: -.pi / 2, endAngle: .pi / 2, clockwise: false)
    s.addLine(to: CGPoint(x: 62.5, y: 50))
    s.addArc(withCenter: CGPoint(x: 62.5, y: 64), radius: 14, startAngle: -.pi / 2, endAngle: .pi / 2, clockwise: true)
    s.addLine(to: CGPoint(x: 47, y: 78))
    (trait.path, trait.lineWidth, trait.lineCap) = (s.cgPath, 13, .round)
    (trait.strokeColor, trait.fillColor) = (UIColor.white.cgColor, nil)
    point.path = UIBezierPath(ovalIn: CGRect(x: 17.5, y: 72, width: 12, height: 12)).cgPath
    point.fillColor = UIColor.white.cgColor
    for x in [trait, point] { layer.addSublayer(x) }
  }

  required init?(coder: NSCoder) { nil }

  override func layoutSubviews() {
    super.layoutSubviews()
    for x in [trait, point] { x.position = CGPoint(x: bounds.midX - 50, y: bounds.midY - 50) }
  }
}

/// L'écran posé dans la toile d'un champ de mot de passe : le système la laisse hors de toute image de l'écran, qui
/// montre alors le [Masque], posé dessous. Rien d'officiel chez Apple : sans cette toile, l'écran reste tel quel.
final class Abri {
  private let champ = UITextField(), masque = Masque()
  private lazy var toile: UIView? = {
    champ.isSecureTextEntry = true
    guard let t = champ.subviews.first else { return nil }
    for v in t.subviews { v.removeFromSuperview() }
    t.isUserInteractionEnabled = true
    t.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    return t
  }()

  func ferme(_ vue: UIView) {
    guard let toile, masque.superview == nil, let sur = vue.superview else { return }
    for v in [masque, toile] {
      v.frame = sur.bounds
      sur.insertSubview(v, belowSubview: vue)
    }
    toile.addSubview(vue)
  }

  func ouvre(_ vue: UIView) {
    guard let toile, let sur = masque.superview else { return }
    sur.insertSubview(vue, aboveSubview: toile)
    toile.removeFromSuperview()
    masque.removeFromSuperview()
  }
}
