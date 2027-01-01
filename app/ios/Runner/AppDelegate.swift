import Flutter
import UIKit
import UniformTypeIdentifiers

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate {
  private let plateforme = Plateforme()
  private let medias = Medias()

  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  func didInitializeImplicitFlutterEngine(_ engineBridge: FlutterImplicitEngineBridge) {
    GeneratedPluginRegistrant.register(with: engineBridge.pluginRegistry)
    guard let prise = engineBridge.pluginRegistry.registrar(forPlugin: "shhgone/copie") else { return }
    FlutterMethodChannel(name: "shhgone/plateforme", binaryMessenger: prise.messenger())
      .setMethodCallHandler(plateforme.traite)
    FlutterMethodChannel(name: "shhgone/medias", binaryMessenger: prise.messenger())
      .setMethodCallHandler(medias.traite)
    // Un secret copié : jamais partagé avec un autre appareil, effacé par le système après une minute.
    FlutterMethodChannel(name: "shhgone/copie", binaryMessenger: prise.messenger()).setMethodCallHandler { appel, rend in
      guard appel.method == "secret", let texte = appel.arguments as? String else {
        return rend(FlutterMethodNotImplemented)
      }
      UIPasteboard.general.setItems(
        [[UTType.utf8PlainText.identifier: texte]],
        options: [.localOnly: true, .expirationDate: Date().addingTimeInterval(60)])
      rend(nil)
    }
  }
}
