import AVFoundation
import Flutter
import UIKit

/// Une vidéo lue depuis la mémoire, une seule à la fois (`lib/hote/lecteur.dart`).
final class Lecteur: NSObject {
  private let textures: FlutterTextureRegistry
  private let fil = DispatchQueue(label: "shhgone.lecteur")
  private var ici: Seance?

  init(_ textures: FlutterTextureRegistry) {
    self.textures = textures
    super.init()
    NotificationCenter.default.addObserver(
      forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main
    ) { [weak self] _ in self?.ici?.pause() }
  }

  func traite(_ appel: FlutterMethodCall, _ rend: @escaping FlutterResult) {
    let o = (appel.arguments as? FlutterStandardTypedData)?.data ?? Data()
    switch appel.method {
    case "apercu": hors(fil, rend) { FlutterStandardTypedData(bytes: try Self.apercu(o)) }
    case "ouvre":
      ferme()
      fil.async {
        let r = Result { try Seance(o, self.textures) }
        DispatchQueue.main.async {
          guard case .success(let s) = r else { return rend(FlutterError(code: "refus", message: nil, details: nil)) }
          self.ferme()
          self.ici = s
          rend(s.montre())
        }
      }
    case "joue":
      ici?.joue()
      rend(nil)
    case "pause":
      ici?.pause()
      rend(nil)
    // Négatif : finie.
    case "ou": rend(ici?.ou)
    case "ferme":
      ferme()
      rend(nil)
    default: rend(FlutterMethodNotImplemented)
    }
  }

  private func ferme() {
    ici?.ferme()
    ici = nil
  }

  /// La première image, en JPEG, droite.
  private static func apercu(_ o: Data) throws -> Data {
    let m = Memoire(o), g = AVAssetImageGenerator(asset: m.video)
    g.appliesPreferredTrackTransform = true
    g.maximumSize = CGSize(width: 1280, height: 1280)
    return try withExtendedLifetime(m) {
      try UIImage(cgImage: g.copyCGImage(at: .zero, actualTime: nil)).jpegData(compressionQuality: 0.8).exige()
    }
  }
}

/// Une vidéo sans fichier : le système demande les octets à l'app.
private final class Memoire: NSObject, AVAssetResourceLoaderDelegate {
  private let o: Data
  private let fil = DispatchQueue(label: "shhgone.memoire")
  let video = AVURLAsset(url: URL(string: "shhgone-memoire://video.mp4")!)

  init(_ o: Data) {
    self.o = o
    super.init()
    video.resourceLoader.setDelegate(self, queue: fil)
  }

  func resourceLoader(
    _: AVAssetResourceLoader, shouldWaitForLoadingOfRequestedResource r: AVAssetResourceLoadingRequest
  ) -> Bool {
    if let i = r.contentInformationRequest {
      i.contentType = AVFileType.mp4.rawValue
      i.contentLength = Int64(o.count)
      i.isByteRangeAccessSupported = true
    }
    if let d = r.dataRequest {
      let de = min(Int(d.requestedOffset), o.count)
      let a = d.requestsAllDataToEndOfResource ? o.count : min(de + d.requestedLength, o.count)
      d.respond(with: o.subdata(in: de..<a))
    }
    r.finishLoading()
    return true
  }
}

private final class Seance: NSObject, FlutterTexture {
  private let textures: FlutterTextureRegistry
  private let memoire: Memoire
  private let taille: CGSize
  private let tours: Int
  private let duree: Int
  private let lecteur: AVPlayer
  private let sortie = AVPlayerItemVideoOutput(pixelBufferAttributes: [
    kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA
  ])
  private var n: Int64 = 0
  private var horloge: CADisplayLink?
  private var fin: NSObjectProtocol?
  private var finie = false
  private let verrou = NSLock()
  private var image: CVPixelBuffer?

  init(_ o: Data, _ textures: FlutterTextureRegistry) throws {
    self.textures = textures
    memoire = Memoire(o)
    let piste = try memoire.video.tracks(withMediaType: .video).first.exige(), t = piste.preferredTransform
    taille = piste.naturalSize
    tours = (Int((atan2(t.b, t.a) * 2 / .pi).rounded()) + 4) % 4
    duree = Int(CMTimeGetSeconds(memoire.video.duration) * 1000)
    let i = AVPlayerItem(asset: memoire.video)
    i.add(sortie)
    lecteur = AVPlayer(playerItem: i)
    super.init()
    fin = NotificationCenter.default.addObserver(forName: .AVPlayerItemDidPlayToEndTime, object: i, queue: .main) {
      [weak self] _ in
      self?.finie = true
      self?.pause()
    }
  }

  func montre() -> [String: Any] {
    n = textures.register(self)
    let h = CADisplayLink(target: self, selector: #selector(avance))
    h.isPaused = true
    h.add(to: .main, forMode: .common)
    horloge = h
    return ["texture": n, "largeur": Int(taille.width), "hauteur": Int(taille.height), "tours": tours, "duree": duree]
  }

  @objc private func avance() {
    let t = sortie.itemTime(forHostTime: CACurrentMediaTime())
    guard sortie.hasNewPixelBuffer(forItemTime: t), let p = sortie.copyPixelBuffer(forItemTime: t, itemTimeForDisplay: nil)
    else { return }
    verrou.lock()
    image = p
    verrou.unlock()
    textures.textureFrameAvailable(n)
  }

  func copyPixelBuffer() -> Unmanaged<CVPixelBuffer>? {
    verrou.lock()
    defer { verrou.unlock() }
    return image.map { Unmanaged.passRetained($0) }
  }

  /// Finie, elle reprend au début.
  func joue() {
    if finie { lecteur.seek(to: .zero) }
    finie = false
    try? AVAudioSession.sharedInstance().setCategory(.playback)
    try? AVAudioSession.sharedInstance().setActive(true)
    horloge?.isPaused = false
    lecteur.play()
  }

  func pause() {
    horloge?.isPaused = true
    lecteur.pause()
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
  }

  var ou: Int { finie ? -1 : Int(CMTimeGetSeconds(lecteur.currentTime()) * 1000) }

  func ferme() {
    pause()
    horloge?.invalidate()
    if let fin { NotificationCenter.default.removeObserver(fin) }
    textures.unregisterTexture(n)
  }
}
