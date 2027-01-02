package com.shhgone.app

import android.Manifest
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ContentResolver
import android.content.ContentValues
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ImageDecoder
import android.graphics.Matrix
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.ExifInterface
import android.media.MediaDataSource
import android.media.MediaPlayer
import android.media.MediaRecorder
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.ParcelFileDescriptor
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.system.Os
import androidx.annotation.RequiresApi
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.util.concurrent.Executors
import kotlin.math.max
import kotlin.math.min

/** Photos, vocaux et documents (`lib/hote/medias.dart`). Un échec ne rend que « refus ». */
class Medias(private val activite: Activity) : MethodChannel.MethodCallHandler {
    private val fil = Executors.newSingleThreadExecutor()

    /** À part : un fichier qui vient d'un nuage peut faire attendre. */
    private val lecture = Executors.newSingleThreadExecutor()
    private val resolveur get() = activite.contentResolver
    private val son by lazy { activite.getSystemService(AudioManager::class.java)!! }

    /** Ce qui attend la réponse de la personne. */
    private var photo: MethodChannel.Result? = null
    private var document: MethodChannel.Result? = null
    private var accord: ((Boolean) -> Unit)? = null

    override fun onMethodCall(appel: MethodCall, rend: MethodChannel.Result) {
        when (appel.method) {
            "photo" -> choisir(rend)
            "redessine" -> activite.hors(fil, rend) { redessiner(appel.argument("o")!!, appel.argument("cote")!!) }
            "document" -> choisirDocument(rend)
            "lis" -> activite.hors(lecture, rend) {
                lire(appel.argument("ref")!!, appel.argument<Number>("de")!!.toLong(), appel.argument("n")!!)
            }
            "oublie" -> activite.hors(fil, rend) { oublier() }
            "accorde" -> {
                val quoi = if (appel.argument<String>("quoi") == "camera") Manifest.permission.CAMERA else Manifest.permission.RECORD_AUDIO
                // Après un refus définitif, le système répond non sans rien montrer, et ne veut plus d'explication.
                if (appel.argument<Boolean>("demande") == true) {
                    avec(quoi) { oui ->
                        rend.success(if (oui) "oui" else if (activite.shouldShowRequestPermissionRationale(quoi)) "encore" else "reglages")
                    }
                } else {
                    rend.success(if (permis(quoi)) "oui" else "encore")
                }
            }
            "enregistre" -> avec(Manifest.permission.RECORD_AUDIO) { oui ->
                if (oui) activite.hors(fil, rend) { enregistrer() } else rend.success(false)
            }
            "niveau" -> activite.hors(fil, rend) { micro?.let { it.first.maxAmplitude / 32767.0 } }
            "finis" -> activite.hors(fil, rend) { finir() }
            "joue" -> activite.hors(fil, rend) {
                jouer(appel.argument("son")!!, appel.argument("de")!!, appel.argument("vitesse")!!)
            }
            "tais" -> activite.hors(fil, rend) { taire() }
            "ouvre" -> {
                val cle = appel.argument<String>("cle")!!
                val nom = appel.argument<String>("nom")!!
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) return activite.hors(fil, rend) { ouvrir(cle, nom) }
                avec(Manifest.permission.WRITE_EXTERNAL_STORAGE) { oui ->
                    activite.hors(fil, rend) {
                        check(oui)
                        ouvrirAncien(cle, nom)
                    }
                }
            }
            "ajoute" -> activite.hors(fil, rend) {
                sorties.getValue(appel.argument("cle")!!).flux.write(appel.argument<ByteArray>("o")!!)
            }
            "ferme" -> activite.hors(fil, rend) { fermer(appel.argument("cle")!!, appel.argument("garde")!!) }
            else -> rend.notImplemented()
        }
    }

    fun quitte() = fil.execute {
        finir()
        taire()
        sorties.keys.toList().forEach { runCatching { fermer(it, garde = false) } }
    }

    private fun permis(permission: String) = activite.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

    fun avec(permission: String, suite: (Boolean) -> Unit) {
        if (permis(permission)) return suite(true)
        if (accord != null) return suite(false)
        accord = suite
        activite.requestPermissions(arrayOf(permission), ACCORD)
    }

    fun reponse(code: Int, accords: IntArray) {
        if (code != ACCORD) return
        accord.also { accord = null }?.invoke(accords.firstOrNull() == PackageManager.PERMISSION_GRANTED)
    }

    // --- photo : le sélecteur du système ne donne que celle qui est choisie, sans permission.

    private fun choisir(rend: MethodChannel.Result) {
        if (photo != null) return rend.success(null)
        val q = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            Intent(MediaStore.ACTION_PICK_IMAGES)
        } else {
            Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE)
        }
        try {
            activite.startActivityForResult(q.setType("image/*"), PHOTO)
            photo = rend
        } catch (_: ActivityNotFoundException) {
            rend.success(null)
        }
    }

    fun resultat(code: Int, donnees: Intent?) {
        if (code == DOCUMENT) {
            val rend = document.also { document = null } ?: return
            val uri = donnees?.data ?: return rend.success(null)
            return activite.hors(lecture, rend) { decrire(uri) }
        }
        if (code != PHOTO) return
        val rend = photo.also { photo = null } ?: return
        val uri = donnees?.data ?: return rend.success(null)
        activite.hors(fil, rend) {
            // Une autre app peut répondre à la place du sélecteur : jamais un fichier d'ici.
            require(uri.scheme == ContentResolver.SCHEME_CONTENT)
            redessiner(resolveur.openInputStream(uri)!!.use { it.readBytes() }, COTE)
        }
    }

    // --- fichier à envoyer : le sélecteur du système ne donne que celui qui est choisi, sans permission ; lu où il est.

    private fun choisirDocument(rend: MethodChannel.Result) {
        if (document != null) return rend.success(null)
        val q = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
        try {
            activite.startActivityForResult(q, DOCUMENT)
            document = rend
        } catch (_: ActivityNotFoundException) {
            rend.success(null)
        }
    }

    private fun decrire(uri: Uri): Map<String, Any> {
        require(uri.scheme == ContentResolver.SCHEME_CONTENT)
        val nom = resolveur.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)!!.use {
            check(it.moveToFirst())
            it.getString(0)
        }
        val (taille) = resolveur.openFileDescriptor(uri, "r")!!.use { etat(it) }
        try {
            // Un gros fichier se relit au fil de l'envoi, même app relancée.
            resolveur.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
        } catch (_: SecurityException) {
            // Cette app de fichiers ne le permet pas : lisible tant que l'app reste ouverte.
        }
        return mapOf("ref" to uri.toString(), "nom" to nom, "taille" to taille)
    }

    /** Taille et date, du fichier que ce descripteur ouvre : un flux sans taille est refusé. */
    private fun etat(f: ParcelFileDescriptor): Pair<Long, Long> {
        check(f.statSize >= 0)
        return f.statSize to max(0, Os.fstat(f.fileDescriptor).st_mtime * 1000)
    }

    private fun lire(ref: String, de: Long, n: Int): Map<String, Any> {
        val uri = Uri.parse(ref)
        require(uri.scheme == ContentResolver.SCHEME_CONTENT && uri.authority?.startsWith(activite.packageName) == false)
        return resolveur.openFileDescriptor(uri, "r")!!.use { f ->
            val o = ByteBuffer.allocate(n)
            val canal = FileInputStream(f.fileDescriptor).channel
            while (o.hasRemaining() && canal.read(o, de + o.position()) > 0) Unit
            val (taille, date) = etat(f)
            mapOf("o" to if (o.hasRemaining()) o.array().copyOf(o.position()) else o.array(), "taille" to taille, "date" to date)
        }
    }

    /** « Se déconnecter » : plus aucun fichier choisi n'est lisible d'ici. */
    private fun oublier() = resolveur.persistedUriPermissions.forEach {
        resolveur.releasePersistableUriPermission(it.uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }

    // --- vocal

    private var micro: Pair<MediaRecorder, RandomAccessFile>? = null
    private var lecteur: MediaPlayer? = null

    @Suppress("DEPRECATION")
    private fun enregistrer(): Boolean {
        taire()
        finir()
        // Effacé du disque dès son ouverture : seul ce descripteur y mène encore.
        val f = File.createTempFile("son", null, activite.cacheDir)
        val o = RandomAccessFile(f, "rw")
        f.delete()
        son.requestAudioFocus(null, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE)
        val m = MediaRecorder()
        micro = m to o
        m.setAudioSource(MediaRecorder.AudioSource.MIC)
        // Une suite de trames sans en-tête de fichier : ni date, ni version d'Android.
        m.setOutputFormat(MediaRecorder.OutputFormat.AAC_ADTS)
        m.setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
        m.setAudioChannels(1)
        m.setAudioSamplingRate(24_000)
        m.setAudioEncodingBitRate(32_000)
        m.setOutputFile(o.fd)
        m.prepare()
        m.start()
        return true
    }

    @Suppress("DEPRECATION")
    private fun finir(): ByteArray {
        val (m, f) = micro ?: return ByteArray(0)
        micro = null
        return f.use {
            try {
                m.stop()
            } catch (_: RuntimeException) {
                // Fermé avant la première trame.
                return ByteArray(0)
            } finally {
                m.release()
                son.abandonAudioFocus(null)
            }
            ByteArray(it.length().toInt()).also { o ->
                it.seek(0)
                it.readFully(o)
            }
        }
    }

    @Suppress("DEPRECATION")
    private fun jouer(o: ByteArray, de: Int, vitesse: Double) {
        taire()
        son.requestAudioFocus(null, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
        lecteur = MediaPlayer().apply {
            setAudioAttributes(AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build())
            setDataSource(Memoire(o))
            prepare()
            seekTo(de)
            start()
            playbackParams = playbackParams.setSpeed(vitesse.toFloat())
        }
    }

    @Suppress("DEPRECATION")
    private fun taire() {
        lecteur?.release() ?: return
        lecteur = null
        son.abandonAudioFocus(null)
    }

    // --- document : dans Téléchargements, visible une fois entier ; son nom a été nettoyé par le moteur.

    private class Sortie(val flux: FileOutputStream, val publie: (Boolean) -> Unit)

    private val sorties = HashMap<String, Sortie>()

    init {
        fil.execute { runCatching { balayer() } }
    }

    /** L'app a pu être tuée au milieu d'une écriture ; depuis Android 10, le système ne montre ici que ses propres fichiers. */
    @Suppress("DEPRECATION")
    private fun balayer() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            telechargements().listFiles { f -> ANCIEN.matches(f.name) }?.forEach { it.delete() }
            return
        }
        val la = MediaStore.Downloads.EXTERNAL_CONTENT_URI
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            resolveur.delete(la, Bundle().apply { putInt(MediaStore.QUERY_ARG_MATCH_PENDING, MediaStore.MATCH_ONLY) })
        } else {
            resolveur.delete(MediaStore.setIncludePending(la), "${MediaStore.MediaColumns.IS_PENDING}=1", null)
        }
    }

    @RequiresApi(Build.VERSION_CODES.Q)
    private fun ouvrir(cle: String, nom: String): String {
        fermer(cle, garde = false)
        val v = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, nom)
            put(MediaStore.MediaColumns.IS_PENDING, 1)
        }
        val uri = resolveur.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v)!!
        val publie = { garde: Boolean ->
            if (garde) {
                val visible = ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }
                check(resolveur.update(uri, visible, null, null) == 1)
            } else {
                resolveur.delete(uri, null, null)
            }
            Unit
        }
        garder(cle, publie) { ParcelFileDescriptor.AutoCloseOutputStream(resolveur.openFileDescriptor(uri, "w")!!) }
        return DOSSIER
    }

    @Suppress("DEPRECATION")
    private fun telechargements() = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)

    private fun ouvrirAncien(cle: String, nom: String): String {
        fermer(cle, garde = false)
        val d = telechargements().apply { mkdirs() }
        val part = File.createTempFile("shhgone", ".part", d)
        val publie = { garde: Boolean ->
            if (garde) {
                val x = File(nom)
                val f = generateSequence(1) { it + 1 }
                    .map { File(d, if (it == 1) nom else "${x.nameWithoutExtension} ($it).${x.extension}".trimEnd('.')) }
                    .first { !it.exists() }
                check(part.renameTo(f))
                MediaScannerConnection.scanFile(activite, arrayOf(f.path), null, null)
            } else {
                part.delete()
            }
            Unit
        }
        garder(cle, publie) { FileOutputStream(part) }
        return DOSSIER
    }

    private fun garder(cle: String, publie: (Boolean) -> Unit, ouvre: () -> FileOutputStream) {
        val flux = runCatching(ouvre).onFailure { publie(false) }.getOrThrow()
        sorties[cle] = Sortie(flux, publie)
    }

    private fun fermer(cle: String, garde: Boolean) {
        val s = sorties.remove(cle) ?: return check(!garde)
        try {
            if (garde) s.flux.fd.sync()
            s.flux.close()
        } catch (e: Exception) {
            s.publie(false)
            throw e
        }
        s.publie(garde)
    }

    private companion object {
        const val PHOTO = 1
        const val ACCORD = 2
        const val DOCUMENT = 3
        const val COTE = 2048
        const val DOSSIER = "Téléchargements"
        val ANCIEN = Regex("shhgone-?\\d+\\.part")
    }
}

/** En JPEG, [cote] points au plus, tournée de [droit] degrés : ni lieu, ni date, ni appareil. */
internal fun redessiner(o: ByteArray, cote: Int, droit: Int = 0): ByteArray {
    val image = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        ImageDecoder.decodeBitmap(ImageDecoder.createSource(ByteBuffer.wrap(o))) { d, i, _ ->
            val (l, h) = i.size.width to i.size.height
            val e = echelle(l, h, cote)
            d.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
            d.setTargetSize(max(1, (l * e).toInt()), max(1, (h * e).toInt()))
        }
    } else {
        lireAncien(o, cote)
    }
    val (l, h) = if (droit % 180 == 0) image.width to image.height else image.height to image.width
    val b = Bitmap.createBitmap(l, h, Bitmap.Config.ARGB_8888)
    Canvas(b).apply {
        drawColor(Color.WHITE)
        translate(l / 2f, h / 2f)
        rotate(droit.toFloat())
        translate(-image.width / 2f, -image.height / 2f)
        drawBitmap(image, 0f, 0f, null)
    }
    return ByteArrayOutputStream().also { check(b.compress(Bitmap.CompressFormat.JPEG, 85, it)) }.toByteArray()
}

private fun echelle(l: Int, h: Int, cote: Int) = min(1f, cote / max(l, h).toFloat())

/** Avant Android 9, l'image se réduit et se redresse à la main. */
private fun lireAncien(octets: ByteArray, cote: Int): Bitmap {
    val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    fun lis() = BitmapFactory.decodeByteArray(octets, 0, octets.size, o)
    lis()
    o.inSampleSize = max(1, max(o.outWidth, o.outHeight) / cote)
    o.inJustDecodeBounds = false
    val b = lis()!!
    val sens = ExifInterface(octets.inputStream())
        .getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
    val m = Matrix().apply {
        echelle(b.width, b.height, cote).let { setScale(it, it) }
        postRotate(when (sens) {
            ExifInterface.ORIENTATION_ROTATE_90 -> 90f
            ExifInterface.ORIENTATION_ROTATE_180 -> 180f
            ExifInterface.ORIENTATION_ROTATE_270 -> 270f
            else -> 0f
        })
    }
    return Bitmap.createBitmap(b, 0, 0, b.width, b.height, m, true)
}

/** Un son ou une vidéo sans fichier. */
internal class Memoire(private val o: ByteArray) : MediaDataSource() {
    override fun getSize() = o.size.toLong()
    override fun readAt(de: Long, vers: ByteArray, a: Int, n: Int): Int {
        if (de >= o.size) return -1
        val k = min(n, o.size - de.toInt())
        o.copyInto(vers, a, de.toInt(), de.toInt() + k)
        return k
    }
    override fun close() = Unit
}
