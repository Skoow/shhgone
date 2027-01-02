import Flutter
import UIKit

/// L'app quittée des yeux est couverte avant que le système en prenne l'image, pour le sélecteur d'apps.
class SceneDelegate: FlutterSceneDelegate {
  private let cache = Masque()

  override func sceneWillResignActive(_ scene: UIScene) {
    if let window {
      cache.frame = window.bounds
      window.addSubview(cache)
    }
    super.sceneWillResignActive(scene)
  }

  override func sceneDidBecomeActive(_ scene: UIScene) {
    super.sceneDidBecomeActive(scene)
    cache.removeFromSuperview()
  }
}
