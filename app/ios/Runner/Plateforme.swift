import AuthenticationServices
import CryptoKit
import Flutter
import Security
import UIKit

struct Refus: Error {}

/// Une clé qui ne se relira plus jamais.
struct Perdue: Error {}

/// Sur `fil`, jamais sur celui de l'affichage ; rien d'un échec n'en sort.
func hors(_ fil: DispatchQueue, _ rend: @escaping FlutterResult, _ f: @escaping () throws -> Any?) {
  fil.async {
    let r = Result { try f() }
    DispatchQueue.main.async {
      switch r {
      case .success(let x): rend(x is Void ? nil : x)
      case .failure(let e): rend(FlutterError(code: e is Perdue ? "perdu" : "refus", message: nil, details: nil))
      }
    }
  }
}

/// Ce que l'app demande au téléphone (`lib/hote/plateforme.dart`) : trousseau, puce, passkeys.
/// Un échec ne rend que son nom, jamais le texte du système.
final class Plateforme: NSObject {
  private let fil = DispatchQueue(label: "shhgone.plateforme")
  private var enCours: FlutterResult?

  func traite(_ appel: FlutterMethodCall, _ rend: @escaping FlutterResult) {
    let a = appel.arguments as? [String: Any] ?? [:]
    let nom = a["nom"] as? String ?? ""
    // Une clé de puce par identité ajoutée ; sans nom, celle du téléphone.
    let etiquette = nom.isEmpty ? Self.puce : Self.puce + Data("/\(nom)".utf8)
    switch appel.method {
    case "telephone": hors(fil, rend) { try self.telephone() }
    case "lis": hors(fil, rend) { try self.lis(nom).map { FlutterStandardTypedData(bytes: $0) } }
    case "garde":
      let cle = (a["cle"] as? FlutterStandardTypedData)?.data
      hors(fil, rend) {
        try self.garde(nom, cle)
        return nil
      }
    case "puce": hors(fil, rend) { FlutterStandardTypedData(bytes: try self.publique(etiquette)) }
    case "signe":
      guard let o = (a["enonce"] as? FlutterStandardTypedData)?.data else { return rend(nil) }
      hors(fil, rend) { FlutterStandardTypedData(bytes: try self.signe(o, etiquette)) }
    case "oubliePuce":
      hors(fil, rend) {
        let e = SecItemDelete([kSecClass: kSecClassKey, kSecAttrApplicationTag: etiquette] as CFDictionary)
        guard e == errSecSuccess || e == errSecItemNotFound else { throw Refus() }
        return nil
      }
    case "creePasskey": passkey(a["options"] as? String, rend, creation: true)
    case "utilisePasskey": passkey(a["options"] as? String, rend, creation: false)
    default: rend(FlutterMethodNotImplemented)
    }
  }

  private func telephone() throws -> [String: String] {
    var d = try FileManager.default
      .url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
      .appendingPathComponent("moteur", isDirectory: true)
    // Le trousseau survit à l'app supprimée : sans dossier, rien de ce qu'il garde n'est à cette installation.
    if !FileManager.default.fileExists(atPath: d.path) {
      for quoi in [kSecClassGenericPassword, kSecClassKey] {
        let e = SecItemDelete([kSecClass: quoi] as CFDictionary)
        guard e == errSecSuccess || e == errSecItemNotFound else { throw Refus() }
      }
    }
    try FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
    var hors = URLResourceValues()
    hors.isExcludedFromBackup = true
    try d.setResourceValues(hors)
    var m = [
      "dossier": d.path, "marque": "Apple", "modele": systeme("hw.machine") ?? "iPhone",
      "systeme": "iOS \(ProcessInfo.processInfo.operatingSystemVersion.majorVersion)",
      "app": Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "",
    ]
    m["demarrage"] = systeme("kern.bootsessionuuid")
    return m
  }

  private func systeme(_ nom: String) -> String? {
    var n = 0
    guard sysctlbyname(nom, nil, &n, nil, 0) == 0, n > 1 else { return nil }
    var o = [CChar](repeating: 0, count: n)
    return sysctlbyname(nom, &o, &n, nil, 0) == 0 ? String(cString: o) : nil
  }

  // MARK: trousseau : cet appareil seulement, ni sauvegardé ni partagé par iCloud

  private func entree(_ nom: String) -> [CFString: Any] {
    [
      kSecClass: kSecClassGenericPassword, kSecAttrService: "shhgone", kSecAttrAccount: nom,
      kSecAttrSynchronizable: false,
    ]
  }

  private func lis(_ nom: String) throws -> Data? {
    var q = entree(nom), r: CFTypeRef?
    q[kSecReturnData] = true
    switch SecItemCopyMatching(q as CFDictionary, &r) {
    case errSecSuccess: return r as? Data
    case errSecItemNotFound: return nil
    case errSecDecode: throw Perdue()
    default: throw Refus()
    }
  }

  private func garde(_ nom: String, _ cle: Data?) throws {
    guard nom == "veille" || nom == "contenu" else { throw Refus() }
    guard let cle else {
      let e = SecItemDelete(entree(nom) as CFDictionary)
      guard e == errSecSuccess || e == errSecItemNotFound else { throw Refus() }
      return
    }
    let v: [CFString: Any] = [
      kSecValueData: cle, kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
    ]
    var e = SecItemUpdate(entree(nom) as CFDictionary, v as CFDictionary)
    if e == errSecItemNotFound { e = SecItemAdd(entree(nom).merging(v) { $1 } as CFDictionary, nil) }
    guard e == errSecSuccess else { throw Refus() }
  }

  // MARK: puce

  private static let puce = Data("com.shhgone.app.puce".utf8)

  private func privee(_ etiquette: Data) throws -> SecKey {
    let q: [CFString: Any] = [
      kSecClass: kSecClassKey, kSecAttrApplicationTag: etiquette, kSecAttrKeyType: kSecAttrKeyTypeECSECPrimeRandom,
      kSecReturnRef: true,
    ]
    var r: CFTypeRef?
    switch SecItemCopyMatching(q as CFDictionary, &r) {
    case errSecSuccess: return r as! SecKey
    case errSecItemNotFound: break
    default: throw Refus()
    }
    let droits = SecAccessControlCreateWithFlags(
      nil, kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly, .privateKeyUsage, nil)
    guard let droits else { throw Refus() }
    let a: [CFString: Any] = [
      kSecAttrKeyType: kSecAttrKeyTypeECSECPrimeRandom, kSecAttrKeySizeInBits: 256,
      kSecAttrTokenID: kSecAttrTokenIDSecureEnclave,
      kSecPrivateKeyAttrs: [
        kSecAttrIsPermanent: true, kSecAttrApplicationTag: etiquette, kSecAttrAccessControl: droits,
      ] as [CFString: Any],
    ]
    guard let k = SecKeyCreateRandomKey(a as CFDictionary, nil) else { throw Refus() }
    return k
  }

  private func publique(_ etiquette: Data) throws -> Data {
    guard let p = SecKeyCopyPublicKey(try privee(etiquette)), let o = SecKeyCopyExternalRepresentation(p, nil)
    else { throw Refus() }
    return o as Data
  }

  private func signe(_ o: Data, _ etiquette: Data) throws -> Data {
    let s = SecKeyCreateSignature(try privee(etiquette), .ecdsaSignatureMessageX962SHA256, o as CFData, nil)
    guard let s else { throw Refus() }
    return s as Data
  }

  // MARK: passkeys ; la sortie PRF demande iOS 18

  private func passkey(_ options: String?, _ rend: @escaping FlutterResult, creation: Bool) {
    guard #available(iOS 18.0, *), enCours == nil, let options,
      let q = creation ? creer(options) : utiliser(options)
    else { return rend(nil) }
    enCours = rend
    let c = ASAuthorizationController(authorizationRequests: [q])
    c.delegate = self
    c.presentationContextProvider = self
    c.performRequests()
  }

  private func lisOptions(_ s: String) -> [String: Any]? {
    try? JSONSerialization.jsonObject(with: Data(s.utf8)) as? [String: Any]
  }

  @available(iOS 18.0, *)
  private func creer(_ options: String) -> ASAuthorizationRequest? {
    guard let o = lisOptions(options), let rp = (o["rp"] as? [String: Any])?["id"] as? String,
      let u = o["user"] as? [String: Any], let nom = u["name"] as? String, let id = Data(b64u: u["id"]),
      let defi = Data(b64u: o["challenge"])
    else { return nil }
    let f = ASAuthorizationPlatformPublicKeyCredentialProvider(relyingPartyIdentifier: rp)
    let q = f.createCredentialRegistrationRequest(challenge: defi, name: nom, userID: id)
    q.userVerificationPreference = .required
    // La sortie vient ensuite, avec un geste : le moteur le demande de lui-même.
    q.prf = .checkForSupport
    return q
  }

  @available(iOS 18.0, *)
  private func utiliser(_ options: String) -> ASAuthorizationRequest? {
    guard let o = lisOptions(options), let rp = o["rpId"] as? String, let defi = Data(b64u: o["challenge"]),
      let prf = (o["extensions"] as? [String: Any])?["prf"] as? [String: Any],
      let sel = Data(b64u: (prf["eval"] as? [String: Any])?["first"])
    else { return nil }
    let f = ASAuthorizationPlatformPublicKeyCredentialProvider(relyingPartyIdentifier: rp)
    let q = f.createCredentialAssertionRequest(challenge: defi)
    q.userVerificationPreference = .required
    q.allowedCredentials = (o["allowCredentials"] as? [[String: Any]] ?? []).compactMap {
      Data(b64u: $0["id"]).map(ASAuthorizationPlatformPublicKeyCredentialDescriptor.init(credentialID:))
    }
    q.prf = .inputValues(.saltInput1(sel))
    return q
  }

  private func rends(_ v: [String: Any]?) {
    let o = v.flatMap { try? JSONSerialization.data(withJSONObject: $0) }
    enCours?(o.map { FlutterStandardTypedData(bytes: $0) })
    enCours = nil
  }

  private func reponse(_ id: Data, _ r: [String: Any], _ prf: [String: Any]) -> [String: Any] {
    [
      "id": id.b64u, "rawId": id.b64u, "type": "public-key", "authenticatorAttachment": "platform", "response": r,
      "clientExtensionResults": ["prf": prf],
    ]
  }
}

extension Plateforme: ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
  func presentationAnchor(for _: ASAuthorizationController) -> ASPresentationAnchor {
    let l = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }
    return l.first ?? ASPresentationAnchor()
  }

  func authorizationController(controller _: ASAuthorizationController, didCompleteWithError _: Error) { rends(nil) }

  func authorizationController(
    controller _: ASAuthorizationController, didCompleteWithAuthorization a: ASAuthorization
  ) {
    guard #available(iOS 18.0, *) else { return rends(nil) }
    switch a.credential {
    case let c as ASAuthorizationPlatformPublicKeyCredentialRegistration:
      guard let att = c.rawAttestationObject else { return rends(nil) }
      rends(
        reponse(
          c.credentialID,
          [
            "clientDataJSON": c.rawClientDataJSON.b64u, "attestationObject": att.b64u,
            "transports": ["internal", "hybrid"],
          ], ["enabled": c.prf?.isSupported ?? false]))
    case let c as ASAuthorizationPlatformPublicKeyCredentialAssertion:
      let prf = c.prf.map { ["results": ["first": $0.first.withUnsafeBytes { Data($0) }.b64u]] }
      rends(
        reponse(
          c.credentialID,
          [
            "clientDataJSON": c.rawClientDataJSON.b64u, "authenticatorData": c.rawAuthenticatorData.b64u,
            "signature": c.signature.b64u, "userHandle": c.userID.b64u,
          ], prf ?? [:]))
    default: rends(nil)
    }
  }
}

extension Data {
  fileprivate init?(b64u x: Any?) {
    guard let s = x as? String else { return nil }
    let t = s.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
    self.init(base64Encoded: t.padding(toLength: (t.count + 3) / 4 * 4, withPad: "=", startingAt: 0))
  }

  fileprivate var b64u: String {
    base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_")
      .replacingOccurrences(of: "=", with: "")
  }
}
