import AVFoundation
import Flutter
import VideoToolbox

/// Une vidéo qui se filme : H.264 et AAC, donnés à l'app morceau par morceau (`lib/hote/mp4.dart`), sans fichier.
final class Film {
  private let debit: Int
  private let droit: Int
  private let dire: (String, [String: Any]) -> Void
  private var images: VTCompressionSession?
  private var dite = false
  private var son: AVAudioConverter?
  private var debut: Int64 = 0
  private var paquets: Int64 = 0

  init(debit: Int, droit: Int, dire: @escaping (String, [String: Any]) -> Void) {
    (self.debit, self.droit, self.dire) = (debit, droit, dire)
  }

  private func temps(_ b: CMSampleBuffer) -> Int64 {
    CMTimeConvertScale(CMSampleBufferGetPresentationTimeStamp(b), timescale: 1_000_000, method: .default).value
  }

  private func donne(_ o: Data, _ t: Int64, son: Bool, cle: Bool) {
    dire("bout", ["son": son, "o": FlutterStandardTypedData(bytes: o), "t": t, "cle": cle])
  }

  // MARK: image

  func vois(_ b: CMSampleBuffer) {
    guard let p = CMSampleBufferGetImageBuffer(b) else { return }
    let (l, h) = (CVPixelBufferGetWidth(p), CVPixelBufferGetHeight(p))
    // Les dernières images en grand arrivent encore juste après le changement de taille.
    guard max(l, h) <= 1280 else { return }
    if images == nil {
      VTCompressionSessionCreate(
        allocator: nil, width: Int32(l), height: Int32(h), codecType: kCMVideoCodecType_H264, encoderSpecification: nil,
        imageBufferAttributes: nil, compressedDataAllocator: nil, outputCallback: nil, refcon: nil,
        compressionSessionOut: &images)
      guard let s = images else { return }
      for (cle, x) in [
        (kVTCompressionPropertyKey_RealTime, true), (kVTCompressionPropertyKey_AllowFrameReordering, false),
        (kVTCompressionPropertyKey_AverageBitRate, debit), (kVTCompressionPropertyKey_MaxKeyFrameIntervalDuration, 2),
        (kVTCompressionPropertyKey_ProfileLevel, kVTProfileLevel_H264_High_AutoLevel),
      ] as [(CFString, Any)] {
        VTSessionSetProperty(s, key: cle, value: x as CFTypeRef)
      }
    }
    guard let s = images else { return }
    VTCompressionSessionEncodeFrame(
      s, imageBuffer: p, presentationTimeStamp: CMSampleBufferGetPresentationTimeStamp(b), duration: .invalid,
      frameProperties: nil, infoFlagsOut: nil
    ) { [weak self] _, _, b in
      if let b { self?.comprime(b) }
    }
  }

  private func comprime(_ b: CMSampleBuffer) {
    guard let f = CMSampleBufferGetFormatDescription(b), let o = try? CMSampleBufferGetDataBuffer(b)?.dataBytes() else { return }
    if !dite {
      let boites = CMFormatDescriptionGetExtension(f, extensionKey: kCMFormatDescriptionExtension_SampleDescriptionExtensionAtoms)
      guard let reglage = (boites as? [String: Any])?["avcC"] as? Data else { return }
      let d = CMVideoFormatDescriptionGetDimensions(f)
      dite = true
      dire("piste", [
        "son": false, "reglage": FlutterStandardTypedData(bytes: reglage), "largeur": Int(d.width), "hauteur": Int(d.height),
        "droit": droit,
      ])
    }
    let x = CMSampleBufferGetSampleAttachmentsArray(b, createIfNecessary: false) as? [[CFString: Any]]
    donne(o, temps(b), son: false, cle: x?.first?[kCMSampleAttachmentKey_NotSync] as? Bool != true)
  }

  // MARK: son

  func entends(_ b: CMSampleBuffer) {
    guard let f = CMSampleBufferGetFormatDescription(b) else { return }
    let de = AVAudioFormat(cmAudioFormatDescription: f), n = CMSampleBufferGetNumSamples(b)
    guard let brut = AVAudioPCMBuffer(pcmFormat: de, frameCapacity: AVAudioFrameCount(n)) else { return }
    brut.frameLength = AVAudioFrameCount(n)
    CMSampleBufferCopyPCMDataIntoAudioBufferList(b, at: 0, frameCount: Int32(n), into: brut.mutableAudioBufferList)
    if son == nil { commence(de, temps(b)) }
    guard let c = son else { return }
    let o = AVAudioCompressedBuffer(format: c.outputFormat, packetCapacity: 16, maximumPacketSize: c.maximumOutputPacketSize)
    var pris = false
    c.convert(to: o, error: nil) { _, etat in
      etat.pointee = pris ? .noDataNow : .haveData
      defer { pris = true }
      return pris ? nil : brut
    }
    guard let l = o.packetDescriptions else { return }
    for i in 0..<Int(o.packetCount) {
      let t = debut + paquets * 1024 * 1_000_000 / Int64(de.sampleRate)
      donne(Data(bytes: o.data + Int(l[i].mStartOffset), count: Int(l[i].mDataByteSize)), t, son: true, cle: false)
      paquets += 1
    }
  }

  private func commence(_ de: AVAudioFormat, _ t: Int64) {
    let hz = Int(de.sampleRate), rangs = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000]
    guard let rang = rangs.firstIndex(of: hz),
      let vers = AVAudioFormat(settings: [
        AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: de.sampleRate, AVNumberOfChannelsKey: 1,
      ]), let c = AVAudioConverter(from: de, to: vers)
    else { return }
    c.bitRate = 64_000
    (son, debut) = (c, t)
    // AAC LC, une voie.
    let reglage = UInt16(2 << 11 | rang << 7 | 1 << 3)
    dire("piste", [
      "son": true, "reglage": FlutterStandardTypedData(bytes: Data([UInt8(reglage >> 8), UInt8(reglage & 255)])), "hz": hz,
    ])
  }

  /// Les derniers morceaux sont donnés avant le retour.
  func finis() {
    guard let s = images else { return }
    VTCompressionSessionCompleteFrames(s, untilPresentationTimeStamp: .invalid)
    VTCompressionSessionInvalidate(s)
    images = nil
  }
}
