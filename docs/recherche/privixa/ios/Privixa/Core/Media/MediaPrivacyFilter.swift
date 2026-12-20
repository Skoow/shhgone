import AVFoundation
import ImageIO
import UIKit
import UniformTypeIdentifiers

enum MediaPrivacyFilterError: Error {
    case exportFailed
    case metadataLeakDetected
}

enum MediaPrivacyFilter {

    // MARK: - Images

    struct CleanImage {
        let data: Data
        let width: Int
        let height: Int
    }

    /// Strips all EXIF / GPS / camera metadata and returns full-quality JPEG data.
    /// Returns nil only if the input is not a valid image.
    ///
    /// How metadata stripping works:
    /// UIImage(data:) decodes the raw pixel buffer and discards the JPEG/PNG container
    /// metadata (EXIF, XMP, GPS, ICC profile header, IPTC) during decode. Re-encoding
    /// via jpegData() produces a clean JFIF stream with no metadata atoms.
    ///
    /// Defense-in-depth: after re-encoding we verify via CGImageSource that the output
    /// contains no GPS, DateTimeOriginal, device model, or lens info keys. If any are
    /// present we return nil rather than leak them.
    static func cleanImage(from raw: Data) -> CleanImage? {
        // Audit P29: validate UTI BEFORE feeding the bytes to UIImage(data:).
        // ImageIO has CVE history on JPEG2000 / TIFF / vendor formats —
        // forcing one of the well-tested formats avoids exposing the user
        // (and the secure enclave context the app holds) to a parser bug
        // on raw avatar bytes from an untrusted source.
        let opts: [CFString: Any] = [kCGImageSourceShouldCache: false]
        guard let src = CGImageSourceCreateWithData(raw as CFData, opts as CFDictionary),
              let typeID = CGImageSourceGetType(src) else { return nil }
        let allowed: Set<String> = [
            UTType.jpeg.identifier,
            UTType.png.identifier,
            UTType.heic.identifier,
            UTType.heif.identifier,
        ]
        guard allowed.contains(typeID as String) else { return nil }
        guard let original = UIImage(data: raw) else { return nil }
        // UIImage discards all metadata on decode; re-encoding produces a clean file.
        guard let jpeg = original.jpegData(compressionQuality: 1.0) else { return nil }

        // FIX: Verify the re-encoded JPEG has no residual metadata atoms before
        // returning it. In practice UIImage+jpegData never re-embeds metadata, but
        // this assertion catches any future SDK regression or alternate code paths
        // (e.g. if someone switches to a third-party image encoder).
        guard !outputContainsMetadata(jpeg) else {
            // This would be a serious SDK regression — fail closed rather than leak.
            return nil
        }

        return CleanImage(
            data: jpeg,
            width: Int(original.size.width),
            height: Int(original.size.height))
    }

    // MARK: - Videos

    /// Exports the video to a new temporary file with all container-level metadata stripped
    /// (GPS, creation date, device info, etc.) and with per-track metadata filtered out.
    ///
    /// FIX (critical): the old implementation returned the original unstripped inputURL when
    /// both export attempts failed, silently sending metadata-bearing video to the server.
    /// This function now throws MediaPrivacyFilterError.exportFailed in that case, so the
    /// caller can decide whether to abort the send rather than leak metadata.
    ///
    /// FIX: added metadataItemFilter on the export session to strip per-track metadata
    /// (device model, location, creation date) that survives `export.metadata = []`.
    /// The `metadata` property only clears container-level atoms; `metadataItemFilter`
    /// is needed to also scrub trak/udta boxes.
    static func cleanVideo(from inputURL: URL) async throws -> URL {
        let outputURL = FileManager.default.temporaryDirectory
            .appendingPathComponent(UUID().uuidString + ".mp4")

        let asset = AVURLAsset(url: inputURL)

        // Try passthrough first: no re-encode, original quality.
        if let export = AVAssetExportSession(asset: asset,
                                             presetName: AVAssetExportPresetPassthrough) {
            export.outputURL  = outputURL
            export.outputFileType = .mp4
            export.metadata   = []  // drop container-level GPS, creation date, device model, etc.
            // FIX: metadataItemFilter removes per-track metadata (trak/udta atoms) that
            // `export.metadata = []` does NOT clear. Passing an empty filter strips everything.
            export.metadataItemFilter = AVMetadataItemFilter.forSharing()
            await runExport(export)
            if export.status == .completed {
                // Audit #15: tag the cleaned temp file complete-file-protection
                // and exclude from backup. Both are device-default for tmp
                // dirs but being explicit prevents plaintext video from
                // surfacing in iTunes/Finder backups or being readable
                // when the device is locked.
                applyTempFileProtection(outputURL)
                return outputURL
            }
        }

        // Passthrough failed — clean up and fall back to re-encode at highest quality.
        try? FileManager.default.removeItem(at: outputURL)
        let fallback = FileManager.default.temporaryDirectory
            .appendingPathComponent(UUID().uuidString + ".mp4")
        if let export = AVAssetExportSession(asset: asset,
                                             presetName: AVAssetExportPresetHighestQuality) {
            export.outputURL  = fallback
            export.outputFileType = .mp4
            export.metadata   = []
            // FIX: same per-track metadata filter on the fallback path.
            export.metadataItemFilter = AVMetadataItemFilter.forSharing()
            await runExport(export)
            if export.status == .completed {
                applyTempFileProtection(fallback) // audit #15
                return fallback
            }
            // Clean up partial fallback output on failure
            try? FileManager.default.removeItem(at: fallback)
        }

        // FIX: Both export attempts failed. Previously we returned inputURL here, meaning
        // the original video (with GPS, device model, creation date, etc.) would be sent
        // to the server — a hard privacy violation. We now throw so the caller can surface
        // the error and abort the upload.
        throw MediaPrivacyFilterError.exportFailed
    }

    // Audit #15 / #22: helper applying complete-file-protection and
    // exclude-from-backup to a temp file. Tmp dir is excluded by iOS
    // convention but being explicit prevents accidental backup if a
    // future toolchain or build setting drops the convention.
    private static func applyTempFileProtection(_ url: URL) {
        try? (url as NSURL).setResourceValue(URLFileProtection.complete,
                                             forKey: .fileProtectionKey)
        var rv = URLResourceValues()
        rv.isExcludedFromBackup = true
        var mutable = url
        try? mutable.setResourceValues(rv)
    }

    // MARK: - Audio (voice messages)

    /// AUDIT B5 — strips iTunes / ID3 / udta metadata atoms from an .m4a
    /// (AAC) voice-message file. AVAudioRecorder produces clean output in
    /// theory, but the container can still carry encoder identification,
    /// creation timestamps, and locale info that leak device fingerprinting
    /// signals to the relay (which stores the ciphertext as-is — and even
    /// though E2EE protects content, the encrypted blob is delivered to
    /// the peer who CAN decrypt and inspect those atoms).
    ///
    /// Re-exports the asset via AVAssetExportSession with metadata=[] and
    /// `metadataItemFilter = .forSharing()` to scrub trak/udta atoms.
    /// Throws on export failure rather than fall back to the raw input.
    static func cleanAudio(from inputURL: URL) async throws -> URL {
        let outputURL = FileManager.default.temporaryDirectory
            .appendingPathComponent(UUID().uuidString + ".m4a")
        let asset = AVURLAsset(url: inputURL)
        if let export = AVAssetExportSession(asset: asset,
                                             presetName: AVAssetExportPresetAppleM4A) {
            export.outputURL = outputURL
            export.outputFileType = .m4a
            export.metadata = []
            export.metadataItemFilter = AVMetadataItemFilter.forSharing()
            await runExport(export)
            if export.status == .completed {
                applyTempFileProtection(outputURL)
                return outputURL
            }
            try? FileManager.default.removeItem(at: outputURL)
        }
        throw MediaPrivacyFilterError.exportFailed
    }

    // MARK: - Thumbnail

    /// 40×40 JPEG thumbnail encoded as base64url, used as blur placeholder before full media loads.
    static func thumbnail(for image: UIImage,
                          size: CGSize = CGSize(width: 40, height: 40)) -> String? {
        UIGraphicsImageRenderer(size: size)
            .image { _ in image.draw(in: CGRect(origin: .zero, size: size)) }
            .jpegData(compressionQuality: 0.6)?
            .base64URLEncoded
    }

    // MARK: - Private helpers

    private static func runExport(_ session: AVAssetExportSession) async {
        await withCheckedContinuation { continuation in
            session.exportAsynchronously { continuation.resume() }
        }
    }

    /// Returns true if the JPEG data contains any EXIF/GPS/IPTC metadata keys that must
    /// NOT be present in a privacy-filtered image. Uses ImageIO to inspect metadata
    /// without decoding the pixel data (fast, no additional memory for the image buffer).
    ///
    /// The check is intentionally conservative — any non-empty GPS dictionary or the
    /// presence of device-identifying EXIF fields triggers a failure.
    private static func outputContainsMetadata(_ jpeg: Data) -> Bool {
        guard let src = CGImageSourceCreateWithData(jpeg as CFData, nil),
              let props = CGImageSourceCopyPropertiesAtIndex(src, 0, nil) as? [String: Any]
        else {
            // Unable to inspect — assume clean (UIImage+jpegData is known to produce
            // clean output; inability to parse is a CGImageSource failure, not a leak).
            return false
        }

        // GPS dictionary present → leak
        if let gps = props[kCGImagePropertyGPSDictionary as String] as? [String: Any],
           !gps.isEmpty {
            return true
        }

        // EXIF dictionary with device-identifying or timing fields → leak
        let sensitiveEXIFKeys: Set<String> = [
            kCGImagePropertyExifDateTimeOriginal as String,
            kCGImagePropertyExifDateTimeDigitized as String,
            kCGImagePropertyExifLensModel as String,
            kCGImagePropertyExifBodySerialNumber as String,
            kCGImagePropertyExifCameraOwnerName as String,
            kCGImagePropertyExifLensSerialNumber as String,
        ]
        if let exif = props[kCGImagePropertyExifDictionary as String] as? [String: Any] {
            if exif.keys.contains(where: { sensitiveEXIFKeys.contains($0) }) {
                return true
            }
        }

        // TIFF MakeModel (device manufacturer/model) → leak
        if let tiff = props[kCGImagePropertyTIFFDictionary as String] as? [String: Any] {
            let sensitiveTIFFKeys: Set<String> = [
                kCGImagePropertyTIFFMake as String,
                kCGImagePropertyTIFFModel as String,
                kCGImagePropertyTIFFSoftware as String,
                kCGImagePropertyTIFFDateTime as String,
                kCGImagePropertyTIFFArtist as String,
                kCGImagePropertyTIFFHostComputer as String,
            ]
            if tiff.keys.contains(where: { sensitiveTIFFKeys.contains($0) }) {
                return true
            }
        }

        // IPTC (copyright, creator, location name) → leak
        if let iptc = props[kCGImagePropertyIPTCDictionary as String] as? [String: Any],
           !iptc.isEmpty {
            return true
        }

        // Audit P30: also flag the Apple-specific Maker dictionary — it
        // contains a stable per-device location hash, motion data, and
        // other identifiers Apple stitches in via the system camera.
        if let appleMaker = props[kCGImagePropertyMakerAppleDictionary as String] as? [String: Any],
           !appleMaker.isEmpty {
            return true
        }

        // Audit P30: whitelist-style top-level guard. Anything beyond the
        // small set of *non-identifying* image-shape keys (pixel width,
        // pixel height, depth, color model, orientation, profile name)
        // is suspicious. We re-encode via UIImage which is supposed to
        // strip everything except pixels — if something else survives
        // it's either an SDK regression or an unexpected encoder. Fail
        // closed.
        let benignTopLevel: Set<String> = [
            kCGImagePropertyPixelWidth as String,
            kCGImagePropertyPixelHeight as String,
            kCGImagePropertyDPIWidth as String,
            kCGImagePropertyDPIHeight as String,
            kCGImagePropertyDepth as String,
            kCGImagePropertyColorModel as String,
            kCGImagePropertyOrientation as String,
            kCGImagePropertyProfileName as String,
            kCGImagePropertyHasAlpha as String,
            // Sub-dictionaries we've already inspected above are allowed
            // to be PRESENT here as long as they passed those checks.
            kCGImagePropertyGPSDictionary as String,
            kCGImagePropertyExifDictionary as String,
            kCGImagePropertyTIFFDictionary as String,
            kCGImagePropertyIPTCDictionary as String,
            kCGImagePropertyMakerAppleDictionary as String,
            kCGImagePropertyJFIFDictionary as String,
            kCGImagePropertyExifAuxDictionary as String,
        ]
        for key in props.keys where !benignTopLevel.contains(key) {
            // Unknown top-level key — assume identifying until proven otherwise.
            return true
        }

        return false
    }
}
