package com.shhgone.app

import android.app.Activity
import android.graphics.Bitmap
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaMetadataRetriever
import android.media.MediaPlayer
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import io.flutter.view.TextureRegistry
import java.io.ByteArrayOutputStream
import java.util.concurrent.Executors
import kotlin.math.max

/** Une surface jamais demandée fait échouer `release` avant Android 10. */
internal fun TextureRegistry.SurfaceProducer.rend() {
    surface
    release()
}

/** Une vidéo lue depuis la mémoire, une seule à la fois (`lib/hote/lecteur.dart`). */
class Lecteur(private val activite: Activity, private val textures: TextureRegistry) : MethodChannel.MethodCallHandler {
    private val fil = Executors.newSingleThreadExecutor()
    private val son by lazy { activite.getSystemService(AudioManager::class.java)!! }
    private var vue: TextureRegistry.SurfaceProducer? = null
    private var ici: MediaPlayer? = null

    override fun onMethodCall(appel: MethodCall, rend: MethodChannel.Result) {
        when (appel.method) {
            "apercu" -> activite.hors(fil, rend) { apercu(appel.arguments as ByteArray) }
            "ouvre" -> {
                fermer()
                val v = textures.createSurfaceProducer().also { vue = it }
                activite.hors(fil, rend) { ouvrir(appel.arguments as ByteArray, v) }
            }
            "joue" -> activite.hors(fil, rend) { jouer() }
            "pause" -> activite.hors(fil, rend) { pause() }
            // Négatif : finie.
            "ou" -> activite.hors(fil, rend) { ici?.let { if (finie) -1 else it.currentPosition } }
            "ferme" -> {
                fermer()
                rend.success(null)
            }
            else -> rend.notImplemented()
        }
    }

    fun dors() = fil.execute { runCatching { pause() } }

    /** Sa texture part avec le moteur de l'écran. */
    fun quitte() = fermer {}

    private fun fermer(rend: (TextureRegistry.SurfaceProducer) -> Unit = { it.rend() }) {
        val v = vue ?: return
        vue = null
        fil.execute {
            runCatching { pause() }
            ici?.release()
            ici = null
            activite.runOnUiThread { rend(v) }
        }
    }

    private fun <T> lire(o: ByteArray, f: MediaMetadataRetriever.() -> T): T {
        val r = MediaMetadataRetriever()
        try {
            r.setDataSource(Memoire(o))
            return r.f()
        } finally {
            r.release()
        }
    }

    /** La première image, en JPEG, droite. */
    private fun apercu(o: ByteArray): ByteArray = lire(o) {
        val i = getFrameAtTime(0)!!
        val e = minOf(1f, 1280f / max(i.width, i.height))
        val b = Bitmap.createScaledBitmap(i, (i.width * e).toInt(), (i.height * e).toInt(), true)
        ByteArrayOutputStream().also { check(b.compress(Bitmap.CompressFormat.JPEG, 80, it)) }.toByteArray()
    }

    @Volatile
    private var finie = false

    private fun ouvrir(o: ByteArray, v: TextureRegistry.SurfaceProducer): Map<String, Any> {
        fun MediaMetadataRetriever.nombre(quoi: Int) = extractMetadata(quoi)?.toInt() ?: 0
        val (largeur, hauteur, droit, duree) = lire(o) {
            listOf(
                nombre(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH),
                nombre(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT),
                nombre(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION),
                nombre(MediaMetadataRetriever.METADATA_KEY_DURATION),
            )
        }
        check(largeur > 0 && hauteur > 0)
        v.setSize(largeur, hauteur)
        finie = false
        ici = MediaPlayer()
        ici!!.apply {
            setAudioAttributes(AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_MOVIE)
                .build())
            setDataSource(Memoire(o))
            setSurface(v.surface)
            setOnCompletionListener { finie = true }
            prepare()
        }
        // Selon la version d'Android, l'image arrive déjà droite.
        val faite = v.handlesCropAndRotation()
        val debout = faite && droit % 180 != 0
        return mapOf(
            "texture" to v.id(),
            "largeur" to if (debout) hauteur else largeur,
            "hauteur" to if (debout) largeur else hauteur,
            "tours" to if (faite) 0 else droit / 90,
            "duree" to duree,
        )
    }

    /** Finie, elle reprend au début. */
    @Suppress("DEPRECATION")
    private fun jouer() {
        val l = ici!!
        son.requestAudioFocus(null, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
        // L'écran quitté puis revenu a pu la changer.
        l.setSurface(vue!!.surface)
        finie = false
        l.start()
    }

    @Suppress("DEPRECATION")
    private fun pause() {
        val l = ici ?: return
        if (l.isPlaying) l.pause()
        son.abandonAudioFocus(null)
    }
}
