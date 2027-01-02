package com.shhgone.app

import android.app.Activity
import android.content.Context
import android.os.Build
import android.os.CancellationSignal
import android.provider.Settings
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import androidx.credentials.CreateCredentialResponse
import androidx.credentials.CreatePublicKeyCredentialRequest
import androidx.credentials.CreatePublicKeyCredentialResponse
import androidx.credentials.CredentialManager
import androidx.credentials.CredentialManagerCallback
import androidx.credentials.GetCredentialRequest
import androidx.credentials.GetCredentialResponse
import androidx.credentials.GetPublicKeyCredentialOption
import androidx.credentials.PublicKeyCredential
import androidx.credentials.exceptions.CreateCredentialException
import androidx.credentials.exceptions.GetCredentialException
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
            "creePasskey" -> creer(appel.argument<String>("options")!!, rend)
            "utilisePasskey" -> utiliser(appel.argument<String>("options")!!, rend)
            "lis" -> activite.hors(fil, rend) { lire(appel.argument<String>("nom")!!) }
            "garde" -> activite.hors(fil, rend) { garder(appel.argument<String>("nom")!!, appel.argument<ByteArray>("cle")) }
            "puce" -> activite.hors(fil, rend) { puce(alias(appel)) }
            "signe" -> activite.hors(fil, rend) { signer(alias(appel), appel.argument<ByteArray>("enonce")!!) }
            "oubliePuce" -> activite.hors(fil, rend) {
                coffre.deleteEntry(alias(appel))
                null
            }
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

    /** Une clé par identité ajoutée ; sans nom, celle du téléphone. */
    private fun alias(appel: MethodCall) = appel.argument<String>("nom")?.let { "$PUCE/$it" } ?: PUCE

    private fun paire(alias: String, solide: Boolean) {
        val spec = KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_SIGN)
            .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
            .setDigests(KeyProperties.DIGEST_SHA256)
            .apply { if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) setIsStrongBoxBacked(solide) }
            .build()
        KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, COFFRE).run {
            initialize(spec)
            generateKeyPair()
        }
    }

    private fun puce(alias: String): ByteArray {
        if (!coffre.containsAlias(alias)) {
            // Sans puce à part (StrongBox), celle du processeur.
            try {
                paire(alias, solide = true)
            } catch (_: ProviderException) {
                paire(alias, solide = false)
            }
        }
        val p = (coffre.getCertificate(alias).publicKey as ECPublicKey).w
        return byteArrayOf(4) + sur32(p.affineX) + sur32(p.affineY)
    }

    private fun sur32(x: BigInteger): ByteArray {
        val o = x.toByteArray().dropWhile { it == 0.toByte() }.toByteArray()
        return ByteArray(32 - o.size) + o
    }

    private fun signer(alias: String, enonce: ByteArray): ByteArray = Signature.getInstance("SHA256withECDSA").run {
        initSign(coffre.getKey(alias, null) as PrivateKey)
        update(enonce)
        sign()
    }

    // --- passkeys : le gestionnaire du système depuis Android 14, celui de Google avant (androidx.credentials).

    private val gestionnaire by lazy { CredentialManager.create(activite) }

    /** Rien : abandon, ou aucun gestionnaire sur ce téléphone. */
    private fun <R, E : Exception> passkey(
        rend: MethodChannel.Result,
        json: (R) -> String?,
        f: (CancellationSignal, Executor, CredentialManagerCallback<R, E>) -> Unit,
    ) {
        val suite = object : CredentialManagerCallback<R, E> {
            override fun onResult(result: R) = rend.success(json(result)?.toByteArray())
            override fun onError(e: E) = rend.success(null)
        }
        try {
            f(CancellationSignal(), activite::runOnUiThread, suite)
        } catch (_: RuntimeException) {
            rend.success(null)
        }
    }

    private fun creer(options: String, rend: MethodChannel.Result) =
        passkey<CreateCredentialResponse, CreateCredentialException>(
            rend,
            { (it as? CreatePublicKeyCredentialResponse)?.registrationResponseJson },
        ) { arret, fil, suite ->
            gestionnaire.createCredentialAsync(activite, CreatePublicKeyCredentialRequest(options), arret, fil, suite)
        }

    private fun utiliser(options: String, rend: MethodChannel.Result) =
        passkey<GetCredentialResponse, GetCredentialException>(
            rend,
            { (it.credential as? PublicKeyCredential)?.authenticationResponseJson },
        ) { arret, fil, suite ->
            val q = GetCredentialRequest(listOf(GetPublicKeyCredentialOption(options)))
            gestionnaire.getCredentialAsync(activite, q, arret, fil, suite)
        }

    private companion object {
        const val COFFRE = "AndroidKeyStore"
        const val PUCE = "puce"
        const val EMBALLAGE = "emballage"
        const val AES = "AES/GCM/NoPadding"
        const val NONCE = 12
    }
}
