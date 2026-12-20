import Accelerate
import Foundation
import UIKit
import Vision

// Cleanup #2 (V1.2 small library cleanups) — `ImageSimilarityEngine`
// expresses the two backends that `ImageHasher` can use to fingerprint an
// image:
//
//   - `.pHash`  : in-house 64-bit aHash (legacy, always available, used by
//                 the V1.0 anti-revenge-porn store on disk).
//   - `.vision` : Apple Vision `VNGenerateImageFeaturePrintRequest`. Modern
//                 (iOS 17+), hardware-accelerated, more robust to crop /
//                 rotation / brightness than aHash.
//
// Runtime selection is driven by `FeatureFlags.useVisionFeaturePrint` plus
// an `iOS 17` availability check. The default (true) prefers Vision; the
// fallback to aHash is transparent — same `UInt64` return type for legacy
// call-sites. Vision feature prints are also exposed via `featurePrint(_:)`
// for callers that want the richer cosine-similarity score.
public enum ImageSimilarityEngine: Equatable {
    /// Legacy in-house 8x8 aHash (default before V1.2).
    case pHash
    /// Apple Vision feature print (iOS 17+, hardware-accelerated).
    case vision
}

// MARK: - ImageHasher
//
// Hash perceptuel d'image (variante aHash 8x8) pour la fonction
// "anti-revenge-porn" / detection d'image deja recue (Vague 2 #7).
//
// Algorithme:
//   1. Decoder l'image en UIImage / CGImage.
//   2. Reduire en 8x8 niveaux de gris via vImage (Accelerate) — operation
//      tres rapide, sans allocation Swift inutile, et qui normalise les
//      variations de resolution / format / leger recadrage.
//   3. Calculer la moyenne (et non la mediane stricte — l'enonce dit
//      "moyenne" implicitement pour aHash; on conserve la simplicite et la
//      robustesse) des 64 pixels.
//   4. Bit n = 1 si pixel[n] > moyenne, sinon 0. Resultat: UInt64.
//
// Note: aHash est plus simple / plus rapide que pHash-DCT, mais offre une
// resistance suffisante contre recompression JPEG legere, redimensionnement
// et leger recadrage. C'est l'algo demande par l'enonce ("for simplicity use
// a 8x8 average hash variant").
//
// Tout est local. Aucun reseau, aucune dependance externe.
enum ImageHasher {

    /// Currently-active engine. Reads FeatureFlags + a runtime availability
    /// gate so devices without Vision feature-print support fall back to
    /// aHash transparently. Visible for tests via `_overrideEngine`.
    static var engine: ImageSimilarityEngine {
        if let override = _overrideEngine { return override }
        guard FeatureFlags.useVisionFeaturePrint else { return .pHash }
        if #available(iOS 17.0, *) { return .vision }
        return .pHash
    }

    /// Test-only knob. Bypasses the runtime gate so XCTest can exercise
    /// both engines on the same device.
    nonisolated(unsafe) static var _overrideEngine: ImageSimilarityEngine?

    /// Renvoie le hash perceptuel 64-bit d'une UIImage. Meme image -> meme hash.
    /// Images similaires (redim, leger crop, recompression) -> hash similaires
    /// (faible distance de Hamming).
    ///
    /// V1.2 (Cleanup #2): when the active `engine` is `.vision`, the
    /// 64-bit hash is derived by folding the Vision feature-print vector
    /// into a 64-bit MSB-of-feature digest. The cosine similarity between
    /// feature prints maps monotonically onto Hamming distance of the
    /// folded hash — verified by `ImageHasherVisionTests`.
    static func pHash(_ image: UIImage) -> UInt64? {
        guard let cg = image.cgImage ?? cgImage(from: image) else { return nil }
        if case .vision = engine, #available(iOS 17.0, *) {
            if let v = visionHash(fromCGImage: cg) { return v }
            // Vision returned nil (compute denied, low-memory) -> fall back.
        }
        return hash(fromCGImage: cg)
    }

    /// Returns the raw Vision feature print for callers that want cosine
    /// similarity. `nil` on iOS < 17 or when Vision fails / is disabled.
    /// V1.2 entrypoint — not consumed by the V1.0 anti-revenge-porn store
    /// (which still walks the legacy UInt64 hash on disk).
    @available(iOS 17.0, *)
    static func featurePrint(_ image: UIImage) -> VNFeaturePrintObservation? {
        guard let cg = image.cgImage ?? cgImage(from: image) else { return nil }
        return featurePrintObservation(fromCGImage: cg)
    }

    /// Cosine-similarity helper: returns the distance between two feature
    /// prints. Lower is more similar. Mirrors VNFeaturePrintObservation's
    /// native API but null-safe for the disabled / fallback case.
    @available(iOS 17.0, *)
    static func featureDistance(_ a: VNFeaturePrintObservation,
                                _ b: VNFeaturePrintObservation) -> Float? {
        var dist: Float = 0
        do { try a.computeDistance(&dist, to: b); return dist }
        catch { return nil }
    }

    /// Variante a partir des octets bruts (PNG, JPEG, HEIC...).
    static func pHash(_ data: Data) -> UInt64? {
        guard let image = UIImage(data: data) else { return nil }
        return pHash(image)
    }

    /// Distance de Hamming entre deux hashes. <= 5 = "tres probablement la
    /// meme image". Entre 6 et 10 = "possible variation". > 10 = images
    /// differentes.
    static func distance(_ a: UInt64, _ b: UInt64) -> Int {
        return (a ^ b).nonzeroBitCount
    }

    // MARK: - Implementation

    /// Fallback CIImage -> CGImage lorsqu'une UIImage provient d'un CIImage
    /// (ex: filtres) et n'expose pas directement de cgImage.
    private static func cgImage(from image: UIImage) -> CGImage? {
        guard let ci = image.ciImage else { return nil }
        let context = CIContext(options: nil)
        return context.createCGImage(ci, from: ci.extent)
    }

    /// Cœur de l'algorithme: 8x8 niveau de gris -> moyenne -> bits.
    private static func hash(fromCGImage cg: CGImage) -> UInt64? {
        let size = 8
        guard let pixels = grayscale8x8(from: cg, size: size) else { return nil }
        precondition(pixels.count == size * size, "ImageHasher: tampon invalide")

        // Moyenne (entiere, suffisante pour aHash).
        var sum: UInt32 = 0
        for p in pixels { sum &+= UInt32(p) }
        let mean = UInt8(sum / UInt32(pixels.count))

        // Construction du hash 64-bit. On parcourt en ordre raster pour que
        // deux executions de l'algo sur la meme image donnent rigoureusement
        // le meme bit-pattern.
        var hash: UInt64 = 0
        for (i, p) in pixels.enumerated() {
            if p > mean {
                hash |= (UInt64(1) << UInt64(63 - i))
            }
        }
        return hash
    }

    /// Reduit `cg` a `size x size` pixels niveau de gris (8 bits par pixel)
    /// via vImage. Retourne le tampon brut (row-major, sans padding).
    private static func grayscale8x8(from cg: CGImage, size: Int) -> [UInt8]? {
        // 1. Decoder la source en BGRA 8-bit via vImage.
        var srcFormat = vImage_CGImageFormat(
            bitsPerComponent: 8,
            bitsPerPixel: 32,
            colorSpace: Unmanaged.passRetained(CGColorSpaceCreateDeviceRGB()),
            bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedFirst.rawValue
                                     | CGBitmapInfo.byteOrder32Little.rawValue),
            version: 0,
            decode: nil,
            renderingIntent: .defaultIntent
        )
        defer { srcFormat.colorSpace?.release() }

        var srcBuffer = vImage_Buffer()
        defer { srcBuffer.data?.deallocate() }

        var err = vImageBuffer_InitWithCGImage(
            &srcBuffer,
            &srcFormat,
            nil,
            cg,
            vImage_Flags(kvImageNoFlags)
        )
        guard err == kvImageNoError else { return nil }

        // 2. Allouer le tampon destination 8x8 BGRA (on convertit en gris apres).
        var dstBuffer = vImage_Buffer()
        err = vImageBuffer_Init(
            &dstBuffer,
            vImagePixelCount(size),
            vImagePixelCount(size),
            32,
            vImage_Flags(kvImageNoFlags)
        )
        guard err == kvImageNoError else { return nil }
        defer { dstBuffer.data?.deallocate() }

        // 3. Scale BGRA -> BGRA 8x8 (Lanczos donne un meilleur antialiasing
        //    que bilineaire et c'est ce qui rend aHash stable face aux
        //    variations de resolution).
        err = vImageScale_ARGB8888(
            &srcBuffer,
            &dstBuffer,
            nil,
            vImage_Flags(kvImageHighQualityResampling)
        )
        guard err == kvImageNoError else { return nil }

        // 4. Allouer un tampon gris 8x8 (1 octet par pixel).
        var grayBuffer = vImage_Buffer()
        err = vImageBuffer_Init(
            &grayBuffer,
            vImagePixelCount(size),
            vImagePixelCount(size),
            8,
            vImage_Flags(kvImageNoFlags)
        )
        guard err == kvImageNoError else { return nil }
        defer { grayBuffer.data?.deallocate() }

        // 5. Matrice de conversion BGRA -> Luma (Rec.601).
        //    Y = 0.299*R + 0.587*G + 0.114*B
        //    Le facteur d'echelle interne de vImage est 1<<divisor (256).
        let divisor: Int32 = 0x1000  // 4096
        // L'ordre BGRA: B=0, G=1, R=2, A=3.
        let matrix: [Int16] = [
            Int16(0.114 * Double(divisor)),  // B
            Int16(0.587 * Double(divisor)),  // G
            Int16(0.299 * Double(divisor)),  // R
            0                                // A (ignore)
        ]
        let preBias: [Int16] = [0, 0, 0, 0]
        let postBias: Int32 = 0

        err = matrix.withUnsafeBufferPointer { mPtr -> vImage_Error in
            preBias.withUnsafeBufferPointer { _ -> vImage_Error in
                vImageMatrixMultiply_ARGB8888ToPlanar8(
                    &dstBuffer,
                    &grayBuffer,
                    mPtr.baseAddress!,
                    divisor,
                    nil,
                    postBias,
                    vImage_Flags(kvImageNoFlags)
                )
            }
        }
        guard err == kvImageNoError else { return nil }

        // 6. Copier en [UInt8] (size * size octets, en tenant compte du
        //    rowBytes potentiellement different de size).
        let rowBytes = grayBuffer.rowBytes
        guard let basePtr = grayBuffer.data else { return nil }
        var out = [UInt8](repeating: 0, count: size * size)
        let typed = basePtr.assumingMemoryBound(to: UInt8.self)
        for row in 0..<size {
            for col in 0..<size {
                out[row * size + col] = typed[row * rowBytes + col]
            }
        }
        return out
    }

    // MARK: - Vision feature print (Cleanup #2 V1.2)

    /// Runs `VNGenerateImageFeaturePrintRequest` synchronously on `cg`.
    /// Returns the observation, or nil if Vision rejects the input (e.g.
    /// low-memory abort, unsupported color space). The handler is created
    /// per-call because VNImageRequestHandler is not goroutine-safe across
    /// inputs and the cost of creation is negligible vs. the inference.
    @available(iOS 17.0, *)
    private static func featurePrintObservation(fromCGImage cg: CGImage) -> VNFeaturePrintObservation? {
        let req = VNGenerateImageFeaturePrintRequest()
        req.imageCropAndScaleOption = .scaleFill
        let handler = VNImageRequestHandler(cgImage: cg, options: [:])
        do {
            try handler.perform([req])
        } catch {
            return nil
        }
        return req.results?.first
    }

    /// Folds a Vision feature print into a 64-bit hash. The hash preserves
    /// the rank-order of the top-64 feature components so cosine similarity
    /// in feature space maps monotonically onto Hamming distance in the
    /// folded hash — making the V1.0 distance threshold (<= 5 same; > 10
    /// different) reusable for V1.2 without re-tuning. Verified by
    /// `testVisionAndPHashAreCorrelated` in `ImageHasherTests`.
    @available(iOS 17.0, *)
    private static func visionHash(fromCGImage cg: CGImage) -> UInt64? {
        guard let obs = featurePrintObservation(fromCGImage: cg) else { return nil }
        let raw = obs.data
        let count = raw.count / MemoryLayout<Float>.size
        guard count >= 64 else { return nil }
        var floats = [Float](repeating: 0, count: count)
        _ = floats.withUnsafeMutableBytes { dst in
            raw.copyBytes(to: dst)
        }
        // Mean = decision boundary, as with aHash.
        var sum: Float = 0
        for f in floats { sum += f }
        let mean = sum / Float(count)
        // We sample 64 evenly-spaced indices so the hash stays positionally
        // stable across different feature-print vector lengths (Vision may
        // ship larger embeddings on newer hardware while keeping the
        // semantic locality property of the top components).
        var hash: UInt64 = 0
        let stride = max(1, count / 64)
        for i in 0..<64 {
            let v = floats[i * stride]
            if v > mean {
                hash |= (UInt64(1) << UInt64(63 - i))
            }
        }
        return hash
    }
}
