import Flutter
import UIKit

/// La barre d'onglets du système (`lib/commun/barre_systeme.dart`).
final class FabriqueBarre: NSObject, FlutterPlatformViewFactory {
  private let prise: FlutterBinaryMessenger
  init(_ prise: FlutterBinaryMessenger) { self.prise = prise }

  func createArgsCodec() -> FlutterMessageCodec & NSObjectProtocol { FlutterStandardMessageCodec.sharedInstance() }

  func create(withFrame cadre: CGRect, viewIdentifier n: Int64, arguments x: Any?) -> FlutterPlatformView {
    BarreSysteme(cadre, FlutterMethodChannel(name: "shhgone/barre/\(n)", binaryMessenger: prise), x)
  }
}

final class BarreSysteme: NSObject, FlutterPlatformView, UITabBarDelegate, UIGestureRecognizerDelegate {
  private let barre: UITabBar
  private let canal: FlutterMethodChannel
  private var hisse = false
  private var hissee = false

  init(_ cadre: CGRect, _ canal: FlutterMethodChannel, _ x: Any?) {
    (barre, self.canal) = (UITabBar(frame: cadre), canal)
    super.init()
    barre.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    barre.delegate = self
    let tient = UILongPressGestureRecognizer(target: self, action: #selector(tenue(_:)))
    let tire = UIPanGestureRecognizer(target: self, action: #selector(tiree(_:)))
    for g in [tient, tire] {
      g.delegate = self
      g.cancelsTouchesInView = false
      barre.addGestureRecognizer(g)
    }
    montre(x)
    canal.setMethodCallHandler { [weak self] appel, rend in
      self?.montre(appel.arguments)
      rend(nil)
    }
  }

  func view() -> UIView { barre }

  private func montre(_ x: Any?) {
    guard let x = x as? [String: Any], let l = x["onglets"] as? [[String: Any]] else { return }
    barre.overrideUserInterfaceStyle = x["nuit"] as? Bool == true ? .dark : .light
    barre.tintColor = couleur(x["teinte"])
    hisse = x["hisse"] as? Bool ?? false
    let noms = l.map { $0["nom"] as? String }
    if barre.items?.map(\.title) != noms {
      barre.items = l.enumerated().map { rang, o in
        UITabBarItem(title: noms[rang], image: image(o["image"]), selectedImage: image(o["plein"]))
      }
    }
    for (i, o) in zip(barre.items ?? [], l) {
      i.badgeValue = o["nombre"] as? String
      i.badgeColor = couleur(o["pastille"])
      i.setBadgeTextAttributes([.foregroundColor: couleur(o["encre"])], for: .normal)
      i.accessibilityLabel = o["dit"] as? String
    }
    let ici = x["ici"] as? Int ?? 0
    if let i = barre.items, i.indices.contains(ici), barre.selectedItem !== i[ici] { barre.selectedItem = i[ici] }
  }

  private func image(_ o: Any?) -> UIImage? {
    (o as? FlutterStandardTypedData).flatMap { UIImage(data: $0.data, scale: 3) }?.withRenderingMode(.alwaysTemplate)
  }

  private func couleur(_ o: Any?) -> UIColor {
    let n = o as? Int ?? 0
    func part(_ d: Int) -> CGFloat { CGFloat(n >> d & 255) / 255 }
    return UIColor(red: part(16), green: part(8), blue: part(0), alpha: part(24))
  }

  func tabBar(_: UITabBar, didSelect i: UITabBarItem) {
    if let rang = barre.items?.firstIndex(of: i) { canal.invokeMethod("va", arguments: rang) }
  }

  /// Les onglets se partagent la barre à parts égales.
  @objc private func tenue(_ g: UIGestureRecognizer) {
    guard g.state == .began, let n = barre.items?.count, n > 0 else { return }
    let rang = Int(g.location(in: barre).x / barre.bounds.width * CGFloat(n))
    canal.invokeMethod("tient", arguments: min(max(rang, 0), n - 1))
  }

  @objc private func tiree(_ g: UIPanGestureRecognizer) {
    if g.state == .began { hissee = false }
    guard !hissee, g.translation(in: barre).y < -70 else { return }
    hissee = true
    canal.invokeMethod("hisse", arguments: nil)
  }

  func gestureRecognizerShouldBegin(_ g: UIGestureRecognizer) -> Bool {
    guard let g = g as? UIPanGestureRecognizer else { return true }
    let v = g.velocity(in: barre)
    return hisse && v.y < 0 && abs(v.y) > abs(v.x)
  }

  func gestureRecognizer(_: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith _: UIGestureRecognizer) -> Bool { true }
}
