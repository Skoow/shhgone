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
    touche(app.buttons["Open"].firstMatch, app)
    _ = app.buttons["Créer un compte"].waitForExistence(timeout: 60)
  }

  private func touche(_ e: XCUIElement, _ ou: XCUIApplication) {
    guard e.waitForExistence(timeout: 60) else { return XCTFail("absent ; à l'écran :\n\(ou.debugDescription)") }
    // Les images du sélecteur, dessinées par un autre programme, ne se disent pas touchables.
    e.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
  }
}
