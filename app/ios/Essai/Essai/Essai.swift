import XCTest

/// Répond au système à la place de la personne pendant `outils/demarre.dart` : la photo d'essai, le micro, le dossier.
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
    _ = app.buttons["Créer un compte"].waitForExistence(timeout: 60)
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
