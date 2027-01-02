import AVFoundation
import Flutter
import UIKit

/// L'appareil photo (`lib/hote/camera.dart`). Ce qu'il voit ne touche ni le disque ni la galerie.
final class Camera: NSObject {
  private let medias: Medias
  private let textures: FlutterTextureRegistry
  private let canal: FlutterMethodChannel
  private let fil = DispatchQueue(label: "shhgone.camera")
  /// Où arrivent les images et le son.
  private let flux = DispatchQueue(label: "shhgone.flux")

  private var ecran: Ecran?
  private var session: AVCaptureSession?
  private var appareil: AVCaptureDevice?
  private var cliche = AVCapturePhotoOutput()
  private var image = AVCaptureVideoDataOutput()
  private var micro: (AVCaptureInput, AVCaptureOutput)?
  private var film: Film?
  private var photo: FlutterResult?
  private var devant = false
  private var lampe = false
  /// Endormie, elle ne se rallume que demandée : ni une photo ni un film en retard ne la rouvrent.
  private var dort = false

  init(_ medias: Medias, _ textures: FlutterTextureRegistry, _ canal: FlutterMethodChannel) {
    (self.medias, self.textures, self.canal) = (medias, textures, canal)
    super.init()
    canal.setMethodCallHandler { [weak self] appel, rend in self?.traite(appel, rend) }
    // L'app n'est plus à l'écran : caméra et micro coupés, même si le moteur de l'écran ne répond plus.
    NotificationCenter.default.addObserver(
      forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main
    ) { [weak self] _ in self?.fil.async { self?.endors() } }
  }

  private func traite(_ appel: FlutterMethodCall, _ rend: @escaping FlutterResult) {
    switch appel.method {
    case "permet": AVCaptureDevice.requestAccess(for: .video) { oui in DispatchQueue.main.async { rend(oui) } }
    case "ouvre":
      ferme()
      let e = Ecran()
      e.n = textures.register(e)
      (ecran, devant, lampe) = (e, false, false)
      UIDevice.current.beginGeneratingDeviceOrientationNotifications()
      hors(fil, rend) { try self.reveille() }
    case "retourne":
      hors(fil, rend) {
        self.devant.toggle()
        return try self.allume()
      }
    case "eclaire":
      let oui = appel.arguments as? Bool ?? false
      hors(fil, rend) {
        self.lampe = oui
        return try self.eclaire()
      }
    case "photo":
      fil.async {
        do { try self.prends(rend) } catch { hors(self.fil, rend) { throw error } }
      }
    case "filme":
      let debit = appel.arguments as? Int ?? 0
      AVCaptureDevice.requestAccess(for: .audio) { son in hors(self.fil, rend) { try self.filme(debit, son) } }
    case "arrete": hors(fil, rend) { self.arrete() }
    case "dors": hors(fil, rend) { self.endors() }
    case "reveille": hors(fil, rend) { try self.reveille() }
    case "ferme":
      ferme()
      rend(nil)
    default: rend(FlutterMethodNotImplemented)
    }
  }

  private func ferme() {
    guard let e = ecran else { return }
    ecran = nil
    UIDevice.current.endGeneratingDeviceOrientationNotifications()
    fil.async {
      self.eteins()
      DispatchQueue.main.async { self.textures.unregisterTexture(e.n) }
    }
  }

  private func endors() {
    dort = true
    eteins()
  }

  private func reveille() throws {
    dort = false
    try allume()
  }

  private func allume() throws {
    eteins()
    guard !dort else { throw Refus() }
    guard let e = DispatchQueue.main.sync(execute: { self.ecran }) else { throw Refus() }
    let s = AVCaptureSession()
    let a = try AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: devant ? .front : .back).exige()
    let entree = try AVCaptureDeviceInput(device: a)
    (image, cliche) = (AVCaptureVideoDataOutput(), AVCapturePhotoOutput())
    image.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA]
    image.setSampleBufferDelegate(self, queue: flux)
    s.beginConfiguration()
    guard s.canAddInput(entree), s.canAddOutput(image), s.canAddOutput(cliche) else { throw Refus() }
    s.addInput(entree)
    s.addOutput(image)
    s.addOutput(cliche)
    regle(s, .hd1920x1080)
    s.commitConfiguration()
    s.startRunning()
    (session, appareil) = (s, a)
    flux.sync { self.vue = e }
    try eclaire()
    dire("vue", [
      "texture": e.n, "largeur": 1080, "hauteur": 1920, "tours": 0, "miroir": devant, "lampe": a.hasTorch,
    ])
  }

  /// Les images arrivent droites pour un téléphone debout.
  private func regle(_ s: AVCaptureSession, _ taille: AVCaptureSession.Preset) {
    if s.canSetSessionPreset(taille) { s.sessionPreset = taille }
    image.connection(with: .video)?.videoOrientation = .portrait
  }

  private func eteins() {
    guard let s = session else { return }
    arrete()
    s.stopRunning()
    (session, appareil) = (nil, nil)
  }

  private func eclaire() throws {
    guard let a = appareil, a.hasTorch else { return }
    try a.lockForConfiguration()
    a.torchMode = lampe ? .on : .off
    a.unlockForConfiguration()
  }

  private func dire(_ quoi: String, _ x: [String: Any]) {
    DispatchQueue.main.async { self.canal.invokeMethod(quoi, arguments: x) }
  }

  /// Comment le téléphone est tenu ; à plat : debout.
  private var tenue: UIDeviceOrientation { DispatchQueue.main.sync { UIDevice.current.orientation } }

  private func prends(_ rend: @escaping FlutterResult) throws {
    guard photo == nil else { throw Refus() }
    if session == nil { try allume() }
    let c = try cliche.connection(with: .video).exige()
    switch tenue {
    case .landscapeLeft: c.videoOrientation = .landscapeRight
    case .landscapeRight: c.videoOrientation = .landscapeLeft
    case .portraitUpsideDown: c.videoOrientation = .portraitUpsideDown
    default: c.videoOrientation = .portrait
    }
    photo = rend
    cliche.capturePhoto(with: AVCapturePhotoSettings(format: [AVVideoCodecKey: AVVideoCodecType.jpeg]), delegate: self)
  }

  private func filme(_ debit: Int, _ son: Bool) throws {
    if session == nil { try allume() }
    let s = try session.exige()
    s.beginConfiguration()
    regle(s, .hd1280x720)
    // Le micro pris par une autre app : la vidéo est muette.
    if son, let a = AVCaptureDevice.default(for: .audio), let e = try? AVCaptureDeviceInput(device: a), s.canAddInput(e) {
      let o = AVCaptureAudioDataOutput()
      o.setSampleBufferDelegate(self, queue: flux)
      s.addInput(e)
      if s.canAddOutput(o) { s.addOutput(o) }
      micro = (e, o)
    }
    s.commitConfiguration()
    try eclaire()
    let droit: Int
    switch tenue {
    case .landscapeLeft: droit = devant ? 90 : 270
    case .landscapeRight: droit = devant ? 270 : 90
    case .portraitUpsideDown: droit = 180
    default: droit = 0
    }
    let f = Film(debit: debit, droit: droit) { [weak self] in self?.dire($0, $1) }
    flux.sync { self.film = f }
  }

  private func arrete() {
    let f: Film? = flux.sync {
      defer { self.film = nil }
      return self.film
    }
    guard let f, let s = session else { return }
    f.finis()
    s.beginConfiguration()
    if let (e, o) = micro {
      s.removeInput(e)
      s.removeOutput(o)
    }
    micro = nil
    regle(s, .hd1920x1080)
    s.commitConfiguration()
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    try? eclaire()
  }

  /// Lu et changé sur `flux`.
  private var vue: Ecran?
}

extension Camera: AVCaptureVideoDataOutputSampleBufferDelegate, AVCaptureAudioDataOutputSampleBufferDelegate {
  func captureOutput(_ o: AVCaptureOutput, didOutput b: CMSampleBuffer, from _: AVCaptureConnection) {
    guard o === image else { return film?.entends(b) ?? () }
    film?.vois(b)
    guard let p = CMSampleBufferGetImageBuffer(b), let v = vue else { return }
    v.pose(p)
    textures.textureFrameAvailable(v.n)
  }
}

extension Camera: AVCapturePhotoCaptureDelegate {
  func photoOutput(_: AVCapturePhotoOutput, didFinishProcessingPhoto p: AVCapturePhoto, error: Error?) {
    let o = error == nil ? p.fileDataRepresentation() : nil
    fil.async {
      guard let rend = self.photo else { return }
      self.photo = nil
      hors(self.fil, rend) { FlutterStandardTypedData(bytes: try self.medias.redessine(o.exige(), 2048)) }
    }
  }
}

/// La dernière image, pour l'écran.
final class Ecran: NSObject, FlutterTexture {
  var n: Int64 = 0
  private let verrou = NSLock()
  private var image: CVPixelBuffer?

  func pose(_ p: CVPixelBuffer) {
    verrou.lock()
    image = p
    verrou.unlock()
  }

  func copyPixelBuffer() -> Unmanaged<CVPixelBuffer>? {
    verrou.lock()
    defer { verrou.unlock() }
    return image.map { Unmanaged.passRetained($0) }
  }
}
