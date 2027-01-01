import Flutter
import UIKit

/// L'app quittée des yeux est couverte avant que le système en prenne l'image, pour le sélecteur d'apps.
class SceneDelegate: FlutterSceneDelegate {
  private lazy var cache: UIView = {
    let v = UIView()
    v.backgroundColor = UIColor(red: 15 / 255, green: 28 / 255, blue: 68 / 255, alpha: 1)
    v.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    return v
  }()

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
