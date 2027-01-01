import Flutter
import UIKit
import UniformTypeIdentifiers

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate {
  private let plateforme = Plateforme()
  private let medias = Medias()
  /// La clé ou un code est à l'écran.
  private var abri = false

  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  /// Un clavier venu d'ailleurs peut garder ce qui est tapé : jamais pour la clé ni les codes.
  override func application(
    _ application: UIApplication, shouldAllowExtensionPointIdentifier point: UIApplication.ExtensionPointIdentifier
  ) -> Bool {
    !(abri && point == .keyboard)
  }

  func didInitializeImplicitFlutterEngine(_ engineBridge: FlutterImplicitEngineBridge) {
    GeneratedPluginRegistrant.register(with: engineBridge.pluginRegistry)
    guard let prise = engineBridge.pluginRegistry.registrar(forPlugin: "shhgone/copie") else { return }
    FlutterMethodChannel(name: "shhgone/plateforme", binaryMessenger: prise.messenger())
      .setMethodCallHandler(plateforme.traite)
    FlutterMethodChannel(name: "shhgone/medias", binaryMessenger: prise.messenger())
      .setMethodCallHandler(medias.traite)
    FlutterMethodChannel(name: "shhgone/abri", binaryMessenger: prise.messenger()).setMethodCallHandler {
      [weak self] appel, rend in
      self?.abri = appel.arguments as? Bool ?? false
      rend(nil)
    }
    // « Réduire la transparence » : la glace devient pleine.
    let clarte = FlutterMethodChannel(name: "shhgone/clarte", binaryMessenger: prise.messenger())
    clarte.setMethodCallHandler { _, rend in rend(UIAccessibility.isReduceTransparencyEnabled) }
    NotificationCenter.default.addObserver(
      forName: UIAccessibility.reduceTransparencyStatusDidChangeNotification, object: nil, queue: .main
    ) { _ in
      clarte.invokeMethod("opaque", arguments: UIAccessibility.isReduceTransparencyEnabled)
    }
    // Un secret copié : jamais partagé avec un autre appareil.
    FlutterMethodChannel(name: "shhgone/copie", binaryMessenger: prise.messenger()).setMethodCallHandler { appel, rend in
      guard appel.method == "secret", let texte = appel.arguments as? String else {
        return rend(FlutterMethodNotImplemented)
      }
      UIPasteboard.general.setItems(
        [[UTType.utf8PlainText.identifier: texte]], options: [.localOnly: true])
      rend(nil)
    }
  }
}
