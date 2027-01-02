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

/// L'écran dessiné dans la couche d'un champ de mot de passe : le système la laisse hors de toute image de l'écran, qui
/// montre alors le [Masque], posé dessous. Rien d'officiel chez Apple : sans cette couche, l'écran reste tel quel.
final class Abri {
  private let champ = UITextField(), masque = Masque()

  func ferme(_ vue: UIView) {
    guard masque.superview == nil, let sur = vue.superview else { return }
    champ.isSecureTextEntry = true
    champ.isUserInteractionEnabled = false
    champ.frame = sur.bounds
    guard let couche = champ.subviews.first?.layer ?? champ.layer.sublayers?.first else { return }
    masque.frame = sur.bounds
    sans {
      sur.insertSubview(masque, belowSubview: vue)
      sur.insertSubview(champ, aboveSubview: masque)
      couche.frame = champ.bounds
      couche.masksToBounds = false
      couche.addSublayer(vue.layer)
    }
  }

  func ouvre(_ vue: UIView) {
    guard masque.superview != nil, let sur = vue.superview else { return }
    sans {
      sur.layer.insertSublayer(vue.layer, above: champ.layer)
      champ.removeFromSuperview()
      masque.removeFromSuperview()
    }
  }

  private func sans(_ fait: () -> Void) {
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    fait()
    CATransaction.commit()
  }
}
