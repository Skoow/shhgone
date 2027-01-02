import AVFoundation
import Flutter
import ImageIO
import PhotosUI
import UIKit
import UniformTypeIdentifiers

/// Photos, vocaux et documents (`lib/hote/medias.dart`). Un échec ne rend que « refus ».
final class Medias: NSObject {
  private let fil = DispatchQueue(label: "shhgone.medias")
  /// À part : un fichier resté dans iCloud peut faire attendre.
  private let lecture = DispatchQueue(label: "shhgone.lecture")
  /// Ce qui attend la réponse de la personne.
  private var photo: FlutterResult?
  private var dossier: ((URL?) -> Void)?
  private var document: FlutterResult?

  func traite(_ appel: FlutterMethodCall, _ rend: @escaping FlutterResult) {
    let a = appel.arguments as? [String: Any] ?? [:]
    switch appel.method {
    case "photo": choisis(rend)
    case "redessine":
      guard let o = (a["o"] as? FlutterStandardTypedData)?.data, let cote = a["cote"] as? Int else { return rend(nil) }
      hors(fil, rend) { FlutterStandardTypedData(bytes: try self.redessine(o, cote)) }
    case "document": choisisDocument(rend)
    case "lis":
      guard let ref = a["ref"] as? String, let de = a["de"] as? Int, let n = a["n"] as? Int else { return rend(nil) }
      hors(lecture, rend) { try self.lis(ref, UInt64(de), n) }
    case "oublie": rend(nil)
    case "accorde":
      let m: AVMediaType = a["quoi"] as? String == "camera" ? .video : .audio
      let etat = AVCaptureDevice.authorizationStatus(for: m)
      guard etat == .notDetermined, a["demande"] as? Bool == true else {
        return rend(etat == .authorized ? "oui" : etat == .notDetermined ? "encore" : "reglages")
      }
      AVCaptureDevice.requestAccess(for: m) { oui in DispatchQueue.main.async { rend(oui ? "oui" : "reglages") } }
    case "enregistre":
      AVAudioSession.sharedInstance().requestRecordPermission { oui in
        oui ? hors(self.fil, rend) { try self.enregistre() } : DispatchQueue.main.async { rend(false) }
      }
    case "niveau": hors(fil, rend) { self.niveau() }
    case "finis": hors(fil, rend) { FlutterStandardTypedData(bytes: try self.finis()) }
    case "joue":
      guard let o = (a["son"] as? FlutterStandardTypedData)?.data, let de = a["de"] as? Int,
        let vitesse = a["vitesse"] as? Double
      else { return rend(nil) }
      hors(fil, rend) { try self.joue(o, Double(de) / 1000, Float(vitesse)) }
    case "tais": hors(fil, rend) { self.tais() }
    case "ouvre": ouvre(a["cle"] as? String ?? "", a["nom"] as? String ?? "", rend)
    case "ajoute":
      let o = (a["o"] as? FlutterStandardTypedData)?.data ?? Data(), cle = a["cle"] as? String ?? ""
      hors(fil, rend) { try self.enCours[cle].exige().sortie.write(contentsOf: o) }
    case "ferme":
      let garde = a["garde"] as? Bool ?? false, cle = a["cle"] as? String ?? ""
      hors(fil, rend) { try self.ferme(cle, garde: garde) }
    default: rend(FlutterMethodNotImplemented)
    }
  }

  private func montre(_ v: UIViewController) -> Bool {
    let f = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first
    guard let bas = f?.rootViewController, bas.presentedViewController == nil else { return false }
    bas.present(v, animated: true)
    return true
  }

  // MARK: photo : le sélecteur du système ne donne que celle qui est choisie, sans permission

  private func choisis(_ rend: @escaping FlutterResult) {
    var c = PHPickerConfiguration()
    c.filter = .images
    c.preferredAssetRepresentationMode = .current
    let v = PHPickerViewController(configuration: c)
    v.delegate = self
    guard photo == nil, montre(v) else { return rend(nil) }
    v.presentationController?.delegate = self
    photo = rend
  }

  private func rendsPhoto(_ p: NSItemProvider?) {
    guard let rend = photo else { return }
    photo = nil
    guard let p else { return rend(nil) }
    _ = p.loadDataRepresentation(forTypeIdentifier: UTType.image.identifier) { o, _ in
      hors(self.fil, rend) { FlutterStandardTypedData(bytes: try self.redessine(o.exige(), 2048)) }
    }
  }

  /// En JPEG, [cote] points au plus : ni lieu, ni date, ni appareil.
  func redessine(_ o: Data, _ cote: Int) throws -> Data {
    let options: [CFString: Any] = [
      kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceThumbnailMaxPixelSize: cote,
    ]
    let s = try CGImageSourceCreateWithData(o as CFData, nil).exige()
    let i = UIImage(cgImage: try CGImageSourceCreateThumbnailAtIndex(s, 0, options as CFDictionary).exige())
    let f = UIGraphicsImageRendererFormat()
    f.scale = 1
    f.opaque = true
    f.preferredRange = .standard
    return UIGraphicsImageRenderer(size: i.size, format: f).jpegData(withCompressionQuality: 0.85) { c in
      UIColor.white.setFill()
      c.fill(CGRect(origin: .zero, size: i.size))
      i.draw(at: .zero)
    }
  }

  // MARK: fichier à envoyer : le sélecteur du système ne donne que celui qui est choisi ; lu où il est

  private func choisisDocument(_ rend: @escaping FlutterResult) {
    let v = UIDocumentPickerViewController(forOpeningContentTypes: [.item])
    v.delegate = self
    guard dossier == nil, document == nil, montre(v) else { return rend(nil) }
    document = rend
  }

  private func decris(_ u: URL) throws -> [String: Any] {
    let acces = u.startAccessingSecurityScopedResource()
    defer { if acces { u.stopAccessingSecurityScopedResource() } }
    let (_, taille, _) = try lisURL(u, 0, 0)
    // Le signet rouvre le fichier au fil de l'envoi, même app relancée.
    return ["ref": try u.bookmarkData().base64EncodedString(), "nom": u.lastPathComponent, "taille": taille]
  }

  private func lis(_ ref: String, _ de: UInt64, _ n: Int) throws -> [String: Any] {
    var vieux = false
    let u = try URL(resolvingBookmarkData: Data(base64Encoded: ref).exige(), bookmarkDataIsStale: &vieux)
    let acces = u.startAccessingSecurityScopedResource()
    defer { if acces { u.stopAccessingSecurityScopedResource() } }
    let (o, taille, date) = try lisURL(u, de, n)
    return ["o": FlutterStandardTypedData(bytes: o), "taille": taille, "date": date]
  }

  /// Octets, puis taille et date une fois lus. Coordonné : un fichier resté dans iCloud se télécharge d'abord.
  private func lisURL(_ u: URL, _ de: UInt64, _ n: Int) throws -> (Data, Int, Int) {
    var refus: NSError?
    var lu: Result<(Data, Int, Int), Error> = .failure(Refus())
    NSFileCoordinator().coordinate(readingItemAt: u, options: .withoutChanges, error: &refus) { u in
      lu = Result {
        let f = try FileHandle(forReadingFrom: u)
        defer { try? f.close() }
        try f.seek(toOffset: de)
        let o = n == 0 ? Data() : try f.read(upToCount: n) ?? Data()
        let a = try FileManager.default.attributesOfItem(atPath: u.path)
        guard a[.type] as? FileAttributeType == .typeRegular else { throw Refus() }
        let date = (a[.modificationDate] as? Date)?.timeIntervalSince1970 ?? 0
        return (o, try (a[.size] as? Int).exige(), max(0, Int(date * 1000)))
      }
    }
    if let refus { throw refus }
    return try lu.get()
  }

  // MARK: vocal

  private var micro: (AVAudioRecorder, FileHandle)?
  private var lecteur: AVAudioPlayer?
  private var son: AVAudioSession { .sharedInstance() }

  private func enregistre() throws -> Bool {
    tais()
    _ = try? finis()
    try son.setCategory(.playAndRecord, options: .defaultToSpeaker)
    try son.setActive(true)
    // Des trames sans en-tête de fichier : ni date, ni appareil.
    let m = try AVAudioRecorder(
      url: FileManager.default.temporaryDirectory.appendingPathComponent("vocal.aac"),
      settings: [
        AVAudioFileTypeKey: kAudioFileAAC_ADTSType, AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 24000,
        AVNumberOfChannelsKey: 1, AVEncoderBitRateKey: 32000,
      ])
    m.isMeteringEnabled = true
    defer { try? FileManager.default.removeItem(at: m.url) }
    guard m.prepareToRecord() else { throw Refus() }
    try FileManager.default.setAttributes([.protectionKey: FileProtectionType.complete], ofItemAtPath: m.url.path)
    // Effacé du disque avant le premier son : seul ce descripteur y mène encore.
    micro = (m, try FileHandle(forReadingFrom: m.url))
    guard m.record() else { throw Refus() }
    return true
  }

  private func niveau() -> Double? {
    guard let (m, _) = micro, m.isRecording else { return nil }
    m.updateMeters()
    return pow(10, Double(m.peakPower(forChannel: 0)) / 20)
  }

  private func finis() throws -> Data {
    guard let (m, f) = micro else { return Data() }
    micro = nil
    m.stop()
    defer {
      try? f.close()
      try? son.setActive(false, options: .notifyOthersOnDeactivation)
    }
    return try f.readToEnd() ?? Data()
  }

  private func joue(_ o: Data, _ de: TimeInterval, _ vitesse: Float) throws {
    tais()
    try son.setCategory(.playback)
    try son.setActive(true)
    let l = try AVAudioPlayer(data: o)
    l.enableRate = true
    l.rate = vitesse
    l.currentTime = de
    guard l.play() else { throw Refus() }
    lecteur = l
  }

  private func tais() {
    guard let l = lecteur else { return }
    lecteur = nil
    l.stop()
    try? son.setActive(false, options: .notifyOthersOnDeactivation)
  }

  // MARK: document : dans le dossier que la personne a choisi une fois, sinon dans celui de l'app

  /// Fichiers en cours : où, leur nom une fois entiers, et leur dossier.
  private var enCours: [String: (part: URL, nom: String, dossier: URL, sortie: FileHandle)] = [:]

  /// L'accès au dossier choisi, que le système a donné à cette app seule ; vide : refusé.
  private var garde: URL {
    get throws {
      try FileManager.default
        .url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        .appendingPathComponent("telechargements")
    }
  }

  private func ouvre(_ cle: String, _ nom: String, _ rend: @escaping FlutterResult) {
    fil.async {
      guard let o = try? Data(contentsOf: self.garde) else {
        return DispatchQueue.main.async { self.demandeDossier(cle, nom, rend) }
      }
      if o.isEmpty { return hors(self.fil, rend) { try self.commence(cle, nom, dans: nil) } }
      var vieux = false
      guard let d = try? URL(resolvingBookmarkData: o, bookmarkDataIsStale: &vieux), !vieux,
        d.startAccessingSecurityScopedResource()
      else { return DispatchQueue.main.async { self.demandeDossier(cle, nom, rend) } }
      hors(self.fil, rend) { try self.commence(cle, nom, dans: d) }
    }
  }

  private func demandeDossier(_ cle: String, _ nom: String, _ rend: @escaping FlutterResult) {
    let v = UIDocumentPickerViewController(forOpeningContentTypes: [.folder])
    v.delegate = self
    // Ouvert sur « Récents », rien ne s'y choisit ; d'ici, Téléchargements est à un pas.
    v.directoryURL = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first
    guard dossier == nil, document == nil, montre(v) else { return rend(FlutterError(code: "refus", message: nil, details: nil)) }
    dossier = { d in
      hors(self.fil, rend) {
        let acces = d?.startAccessingSecurityScopedResource() ?? false
        let u = try self.garde
        try (acces ? d?.bookmarkData() ?? Data() : Data()).write(to: u)
        try horsSauvegarde(u)
        return try self.commence(cle, nom, dans: acces ? d : nil)
      }
    }
  }

  /// L'app a pu être tuée au milieu d'une écriture. Le dossier est à tout le monde : seuls les noms d'ici partent.
  private static func balaie(_ d: URL, sauf enCours: Set<String> = []) {
    let l = try? FileManager.default.contentsOfDirectory(at: d, includingPropertiesForKeys: nil)
    for u in l ?? [] where u.pathExtension == "part" && UUID(uuidString: u.deletingPathExtension().lastPathComponent) != nil
      && !enCours.contains(u.lastPathComponent)
    {
      try? FileManager.default.removeItem(at: u)
    }
  }

  override init() {
    super.init()
    fil.async {
      if let d = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first { Self.balaie(d) }
      var vieux = false
      guard let o = try? Data(contentsOf: self.garde), !o.isEmpty,
        let d = try? URL(resolvingBookmarkData: o, bookmarkDataIsStale: &vieux), d.startAccessingSecurityScopedResource()
      else { return }
      Self.balaie(d)
      d.stopAccessingSecurityScopedResource()
    }
  }

  private func commence(_ cle: String, _ nom: String, dans choisi: URL?) throws -> String {
    try ferme(cle, garde: false)
    let d = try choisi ?? FileManager.default.url(for: .documentDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
    let part = d.appendingPathComponent(UUID().uuidString + ".part")
    Self.balaie(d, sauf: Set(enCours.values.map(\.part.lastPathComponent)))
    do {
      guard FileManager.default.createFile(atPath: part.path, contents: nil) else { throw Refus() }
      if choisi == nil { try horsSauvegarde(part) }
      enCours[cle] = (part, nom, d, try FileHandle(forWritingTo: part))
    } catch {
      try? FileManager.default.removeItem(at: part)
      d.stopAccessingSecurityScopedResource()
      throw error
    }
    guard let choisi else { return "Shhgone" }
    return try choisi.resourceValues(forKeys: [.localizedNameKey]).localizedName ?? choisi.lastPathComponent
  }

  private func ferme(_ cle: String, garde: Bool) throws {
    guard let (part, nom, d, s) = enCours.removeValue(forKey: cle) else {
      if garde { throw Refus() }
      return
    }
    defer {
      // Renommé, il n'est plus là ; sinon il ne reste rien de lui.
      try? FileManager.default.removeItem(at: part)
      d.stopAccessingSecurityScopedResource()
    }
    if garde { try s.synchronize() }
    try s.close()
    guard garde else { return }
    let n = nom as NSString
    for i in 1... {
      let suite = n.pathExtension.isEmpty ? "" : "." + n.pathExtension
      let u = d.appendingPathComponent(i == 1 ? nom : "\(n.deletingPathExtension) \(i)\(suite)")
      if FileManager.default.fileExists(atPath: u.path) { continue }
      return try FileManager.default.moveItem(at: part, to: u)
    }
  }
}

extension Medias: PHPickerViewControllerDelegate, UIAdaptivePresentationControllerDelegate, UIDocumentPickerDelegate {
  func picker(_ v: PHPickerViewController, didFinishPicking l: [PHPickerResult]) {
    v.dismiss(animated: true)
    rendsPhoto(l.first?.itemProvider)
  }

  func presentationControllerDidDismiss(_: UIPresentationController) { rendsPhoto(nil) }

  private func rendsDossier(_ d: URL?) {
    if let rend = document {
      document = nil
      guard let d else { return rend(nil) }
      return hors(lecture, rend) { try self.decris(d) }
    }
    let f = dossier
    dossier = nil
    f?(d)
  }

  func documentPicker(_: UIDocumentPickerViewController, didPickDocumentsAt l: [URL]) { rendsDossier(l.first) }
  func documentPickerWasCancelled(_: UIDocumentPickerViewController) { rendsDossier(nil) }
}

private func horsSauvegarde(_ u: URL) throws {
  var u = u, v = URLResourceValues()
  v.isExcludedFromBackup = true
  try u.setResourceValues(v)
}

extension Optional {
  func exige() throws -> Wrapped {
    guard let self else { throw Refus() }
    return self
  }
}
