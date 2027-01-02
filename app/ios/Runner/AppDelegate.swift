import AVFoundation
import Flutter
import UIKit
import UniformTypeIdentifiers

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate {
  private let plateforme = Plateforme()
  private let medias = Medias()
  private var camera: Camera?
  private var lecteur: Lecteur?
  /// Gardé le temps de jouer.
  private var signal: AVAudioPlayer?
  /// La clé ou un code est à l'écran.
  private var abri = false
  private let couche = Abri()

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
    camera = Camera(
      medias, prise.textures(), FlutterMethodChannel(name: "shhgone/camera", binaryMessenger: prise.messenger()))
    let lecteur = Lecteur(prise.textures())
    self.lecteur = lecteur
    prise.register(FabriqueBarre(prise.messenger()), withId: "shhgone/barre")
    FlutterMethodChannel(name: "shhgone/lecteur", binaryMessenger: prise.messenger())
      .setMethodCallHandler(lecteur.traite)
    FlutterMethodChannel(name: "shhgone/abri", binaryMessenger: prise.messenger()).setMethodCallHandler {
      [weak self] appel, rend in
      let oui = appel.arguments as? Bool ?? false
      self?.abri = oui
      if let vue = Self.page?.view { oui ? self?.couche.ferme(vue) : self?.couche.ouvre(vue) }
      rend(nil)
    }
    FlutterMethodChannel(name: "shhgone/systeme", binaryMessenger: prise.messenger()).setMethodCallHandler {
      [weak self] appel, rend in
      switch appel.method {
      case "verre":
        if #available(iOS 26, *) { return rend(true) }
        return rend(false)
      case "partage": Self.partage(appel.arguments as? String ?? "")
      // Les permissions s'y redonnent.
      case "reglages": URL(string: UIApplication.openSettingsURLString).map { UIApplication.shared.open($0) }
      case "signal":
        // La session de son reste celle de l'appel.
        self?.signal = (appel.arguments as? FlutterStandardTypedData).flatMap { try? AVAudioPlayer(data: $0.data) }
        self?.signal?.play()
      default: return rend(FlutterMethodNotImplemented)
      }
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

  private static var page: UIViewController? {
    UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first?.rootViewController
  }

  private static func partage(_ texte: String) {
    guard let page else { return }
    let choix = UIActivityViewController(activityItems: [texte], applicationActivities: nil)
    choix.popoverPresentationController?.sourceView = page.view
    page.present(choix, animated: true)
  }
}
