package com.shhgone.app

import android.app.Activity
import android.content.Context
import android.credentials.CreateCredentialException
import android.credentials.CreateCredentialRequest
import android.credentials.CreateCredentialResponse
import android.credentials.CredentialManager
import android.credentials.CredentialOption
import android.credentials.GetCredentialException
import android.credentials.GetCredentialRequest
import android.credentials.GetCredentialResponse
import android.os.Build
import android.os.Bundle
import android.os.CancellationSignal
import android.os.OutcomeReceiver
import android.provider.Settings
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import androidx.annotation.RequiresApi
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import java.io.File
import java.io.FileNotFoundException
import java.math.BigInteger
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.ProviderException
import java.security.Signature
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec
import java.util.concurrent.Executor
import java.util.concurrent.Executors
import javax.crypto.AEADBadTagException
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import org.json.JSONObject

/** Une clé qui ne se relira plus jamais. */
private class Perdue : Exception()

/** Sur [fil], jamais sur celui de l'affichage ; rien d'un échec n'en sort. */
internal fun Activity.hors(fil: Executor, rend: MethodChannel.Result, f: () -> Any?) = fil.execute {
    val r = runCatching(f)
    runOnUiThread {
        when {
            r.exceptionOrNull() is Perdue -> rend.error("perdu", null, null)
            r.isFailure -> rend.error("refus", null, null)
            r.getOrNull() == Unit -> rend.success(null)
            else -> rend.success(r.getOrNull())
        }
    }
}

/**
 * Ce que l'app demande au téléphone (`lib/hote/plateforme.dart`) : trousseau, puce, passkeys.
 * Un échec ne rend que son nom, jamais le texte du système.
 */
class Plateforme(private val activite: Activity) : MethodChannel.MethodCallHandler {
    private val fil = Executors.newSingleThreadExecutor()
    private val coffre by lazy { KeyStore.getInstance(COFFRE).apply { load(null) } }

    override fun onMethodCall(appel: MethodCall, rend: MethodChannel.Result) {
        when (appel.method) {
            "telephone" -> rend.success(telephone())
            "creePasskey" -> passkey(rend) { creer(appel.argument<String>("options")!!, it) }
            "utilisePasskey" -> passkey(rend) { utiliser(appel.argument<String>("options")!!, it) }
            "lis" -> activite.hors(fil, rend) { lire(appel.argument<String>("nom")!!) }
            "garde" -> activite.hors(fil, rend) { garder(appel.argument<String>("nom")!!, appel.argument<ByteArray>("cle")) }
            "puce" -> activite.hors(fil, rend) { puce() }
            "signe" -> activite.hors(fil, rend) { signer(appel.argument<ByteArray>("enonce")!!) }
            else -> rend.notImplemented()
        }
    }

    private fun telephone(): Map<String, String> {
        val app = activite.packageManager.getPackageInfo(activite.packageName, 0).versionName
        val demarrage = Settings.Global.getInt(activite.contentResolver, Settings.Global.BOOT_COUNT, -1)
        return buildMap {
            put("dossier", File(activite.noBackupFilesDir, "moteur").path)
            put("marque", Build.MANUFACTURER)
            put("modele", Build.MODEL)
            put("systeme", "Android ${Build.VERSION.RELEASE}")
            put("app", app ?: "")
            if (demarrage >= 0) put("demarrage", demarrage.toString())
        }
    }

    // --- trousseau : chaque clé est chiffrée par une clé du Keystore, qui ne sort pas de la puce.

    private fun fichier(nom: String): AtomicFile {
        require(nom == "veille" || nom == "contenu")
        return AtomicFile(File(activite.noBackupFilesDir, "cle-$nom"))
    }

    /** Créée au premier rangement seulement : une clé neuve ne relirait rien. */
    private fun emballage(): SecretKey {
        if (coffre.containsAlias(EMBALLAGE)) return coffre.getKey(EMBALLAGE, null) as SecretKey
        val spec = KeyGenParameterSpec.Builder(EMBALLAGE, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, COFFRE).run {
            init(spec)
            generateKey()
        }
    }

    private fun lire(nom: String): ByteArray? {
        val o = try {
            fichier(nom).readFully()
        } catch (_: FileNotFoundException) {
            return null
        }
        if (o.size <= NONCE || !coffre.containsAlias(EMBALLAGE)) throw Perdue()
        try {
            return Cipher.getInstance(AES).run {
                init(Cipher.DECRYPT_MODE, emballage(), GCMParameterSpec(128, o, 0, NONCE))
                updateAAD(nom.toByteArray())
                doFinal(o, NONCE, o.size - NONCE)
            }
        } catch (_: AEADBadTagException) {
            throw Perdue()
        } catch (_: KeyPermanentlyInvalidatedException) {
            throw Perdue()
        }
    }

    private fun garder(nom: String, cle: ByteArray?): ByteArray? {
        val f = fichier(nom)
        if (cle == null) {
            f.delete()
            return null
        }
        val c = Cipher.getInstance(AES).apply {
            init(Cipher.ENCRYPT_MODE, emballage())
            updateAAD(nom.toByteArray())
        }
        val o = c.iv + c.doFinal(cle)
        cle.fill(0)
        val s = f.startWrite()
        try {
            s.write(o)
            f.finishWrite(s)
        } catch (e: Exception) {
            f.failWrite(s)
            throw e
        }
        return null
    }

    // --- puce

    private fun paire(solide: Boolean) {
        val spec = KeyGenParameterSpec.Builder(PUCE, KeyProperties.PURPOSE_SIGN)
            .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
            .setDigests(KeyProperties.DIGEST_SHA256)
            .apply { if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) setIsStrongBoxBacked(solide) }
            .build()
        KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, COFFRE).run {
            initialize(spec)
            generateKeyPair()
        }
    }

    private fun puce(): ByteArray {
        if (!coffre.containsAlias(PUCE)) {
            // Sans puce à part (StrongBox), celle du processeur.
            try {
                paire(solide = true)
            } catch (_: ProviderException) {
                paire(solide = false)
            }
        }
        val p = (coffre.getCertificate(PUCE).publicKey as ECPublicKey).w
        return byteArrayOf(4) + sur32(p.affineX) + sur32(p.affineY)
    }

    private fun sur32(x: BigInteger): ByteArray {
        val o = x.toByteArray().dropWhile { it == 0.toByte() }.toByteArray()
        return ByteArray(32 - o.size) + o
    }

    private fun signer(enonce: ByteArray): ByteArray = Signature.getInstance("SHA256withECDSA").run {
        initSign(coffre.getKey(PUCE, null) as PrivateKey)
        update(enonce)
        sign()
    }

    // --- passkeys : le gestionnaire du système, sans bibliothèque ; Android 14 au moins.

    private fun passkey(rend: MethodChannel.Result, f: (MethodChannel.Result) -> Unit) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) return rend.success(null)
        try {
            f(rend)
        } catch (_: RuntimeException) {
            rend.success(null)
        }
    }

    private fun demande(options: String, sorte: String) = Bundle().apply {
        putString("$CLE.BUNDLE_KEY_SUBTYPE", "$CLE.$sorte")
        putString("$CLE.BUNDLE_KEY_REQUEST_JSON", options)
    }

    @RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
    private fun gestionnaire() = activite.getSystemService(CredentialManager::class.java)!!

    @RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
    private fun creer(options: String, rend: MethodChannel.Result) {
        val d = demande(options, "BUNDLE_VALUE_SUBTYPE_CREATE_PUBLIC_KEY_CREDENTIAL_REQUEST")
        // Le nom du compte, que la fenêtre du système montre.
        val nom = JSONObject(options).getJSONObject("user").getString("name")
        val montre = Bundle(d).apply {
            putBundle("$CLE.BUNDLE_KEY_REQUEST_DISPLAY_INFO",
                Bundle().apply { putCharSequence("$CLE.BUNDLE_KEY_USER_ID", nom) })
        }
        val q = CreateCredentialRequest.Builder(SORTE, montre, d)
            .setIsSystemProviderRequired(false)
            .setAlwaysSendAppInfoToProvider(true)
            .build()
        gestionnaire().createCredential(activite, q, CancellationSignal(), activite.mainExecutor,
            object : OutcomeReceiver<CreateCredentialResponse, CreateCredentialException> {
                override fun onResult(r: CreateCredentialResponse) =
                    rend.success(r.data.getString("$CLE.BUNDLE_KEY_REGISTRATION_RESPONSE_JSON")?.toByteArray())
                override fun onError(e: CreateCredentialException) = rend.success(null)
            })
    }

    @RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
    private fun utiliser(options: String, rend: MethodChannel.Result) {
        val d = demande(options, "BUNDLE_VALUE_SUBTYPE_GET_PUBLIC_KEY_CREDENTIAL_OPTION")
        val q = GetCredentialRequest.Builder(Bundle())
            .addCredentialOption(CredentialOption.Builder(SORTE, d, d).build())
            .build()
        gestionnaire().getCredential(activite, q, CancellationSignal(), activite.mainExecutor,
            object : OutcomeReceiver<GetCredentialResponse, GetCredentialException> {
                override fun onResult(r: GetCredentialResponse) = rend.success(
                    r.credential.data.getString("$CLE.BUNDLE_KEY_AUTHENTICATION_RESPONSE_JSON")?.toByteArray())
                override fun onError(e: GetCredentialException) = rend.success(null)
            })
    }

    private companion object {
        const val COFFRE = "AndroidKeyStore"
        const val PUCE = "puce"
        const val EMBALLAGE = "emballage"
        const val AES = "AES/GCM/NoPadding"
        const val NONCE = 12

        /** Noms que les gestionnaires de passkeys attendent (ceux d'androidx.credentials, sans elle). */
        const val CLE = "androidx.credentials"
        const val SORTE = "$CLE.TYPE_PUBLIC_KEY_CREDENTIAL"
    }
}
