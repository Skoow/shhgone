import XCTest

/// Répond au système à la place de la personne pendant `outils/demarre.dart` : la photo d'essai, le micro, le dossier, la caméra.
final class Essai: XCTestCase {
  private let app = XCUIApplication(bundleIdentifier: "com.shhgone.app")

  func testRepond() {
    continueAfterFailure = false
    app.launch()
    touche(app.images.matching(NSPredicate(format: "label CONTAINS 'January 01'")).firstMatch, app)
    let systeme = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    touche(systeme.alerts.buttons["Allow"], systeme)
    // Hors du dossier de l'app, pour un vrai accès donné par la personne.
    touche(app.descendants(matching: .any).matching(NSPredicate(format: "label == 'On My iPhone'")).firstMatch, app)
    sleep(3)
    touche(app.buttons["Open"].firstMatch, app)
    sleep(5)
    if app.buttons["Open"].exists { XCTFail("dossier pas ouvert ;" + vu(app)) }
    // La caméra, demandée même là où il n'y en a pas.
    touche(systeme.alerts.buttons["Allow"], systeme)
    XCTAssert(app.buttons["Créer un compte"].waitForExistence(timeout: 60))
    abri()
    selecteur()
  }

  /// Là où la clé se tape, l'écran passe dans la toile protégée : il se touche encore, puis revient.
  private func abri() {
    touche(app.buttons["Se connecter"].firstMatch, app)
    touche(app.buttons["Clé de récupération"].firstMatch, app)
    sleep(2)
    print("ESSAI : capture interdite, \(couleurs(CGRect(x: 0, y: 0, width: 1, height: 1)))")
    let croix = app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Fermer'")).allElementsBoundByIndex
    guard let x = croix.first(where: { $0.frame.width < 80 }) else { return XCTFail("croix absente ;" + vu(app)) }
    touche(x, app)
    sleep(2)
    XCTAssertEqual(croix.filter(\.exists).count, 0, "feuille restée ouverte")
    let o = couleurs(CGRect(x: 0, y: 0, width: 1, height: 1))
    print("ESSAI : écran revenu, \(o)")
    XCTAssert(stride(from: 0, to: 36, by: 4).contains { o[$0..<$0 + 3].contains { $0 > 40 } }, "écran noir")
    touche(app.buttons["Clé de récupération"].firstMatch, app)
    sleep(1)
  }

  /// Neuf couleurs d'une [part] de l'écran tel qu'une capture le voit.
  private func couleurs(_ part: CGRect) -> [UInt8] {
    let i = XCUIScreen.main.screenshot().image.cgImage!
    let (l, h) = (Double(i.width), Double(i.height))
    var o = [UInt8](repeating: 0, count: 4 * 9)
    let z = CGContext(
      data: &o, width: 3, height: 3, bitsPerComponent: 8, bytesPerRow: 12, space: CGColorSpaceCreateDeviceRGB(),
      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    let c = CGRect(x: part.minX * l, y: part.minY * h, width: part.width * l, height: part.height * h)
    z.draw(i.cropping(to: c)!, in: CGRect(x: 0, y: 0, width: 3, height: 3))
    return o
  }

  /// Dans le sélecteur d'apps, l'app est notre logo sur fond noir : rien de son contenu.
  private func selecteur() {
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.999)).press(
      forDuration: 0.1, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)),
      withVelocity: .slow, thenHoldForDuration: 1)
    sleep(2)
    // Le bas de la carte, là où l'app a ses boutons.
    let o = couleurs(CGRect(x: 0.35, y: 0.58, width: 0.3, height: 0.1))
    print("ESSAI : sélecteur, \(o)")
    for p in stride(from: 0, to: 36, by: 4) {
      for (x, voulu) in zip(o[p..<p + 3], [0, 0, 0]) where abs(Int(x) - voulu) > 12 {
        return XCTFail("sélecteur : \(o)")
      }
    }
  }

  private func vu(_ ou: XCUIApplication) -> String {
    let l = ou.debugDescription.split(separator: "\n").map { $0.trimmingCharacters(in: .whitespaces) }
    return " à l'écran :\n" + l.filter { !$0.hasPrefix("Other") || $0.contains("label:") }.joined(separator: "\n")
  }

  private func touche(_ e: XCUIElement, _ ou: XCUIApplication) {
    guard e.waitForExistence(timeout: 60) else { return XCTFail("absent ;" + vu(ou)) }
    // Les images du sélecteur, dessinées par un autre programme, ne se disent pas touchables.
    e.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
  }
}
