package com.shhgone.app

import android.annotation.SuppressLint
import android.content.Context
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.media.MediaRecorder
import android.os.Handler
import android.os.SystemClock
import android.util.Size
import android.view.Surface
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread
import kotlin.math.abs
import kotlin.math.max

/** Une vidéo qui se filme : H.264 et AAC, donnés à l'app morceau par morceau (`lib/hote/mp4.dart`), sans fichier. */
class Film(
    contexte: Context,
    private val taille: Size,
    private val droit: Int,
    debit: Int,
    private val avecSon: Boolean,
    systeme: Handler,
    private val dire: (String, Map<String, Any>) -> Unit,
) {
    private val son = contexte.getSystemService(AudioManager::class.java)!!
    private val image = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_VIDEO_AVC)
    private val fini = CompletableFuture<Unit>()
    private var ecoute: Thread? = null

    @Volatile
    private var arret = false

    /** L'heure des images, selon l'appareil, compte ou non le temps où il dormait ; celle du son, jamais. */
    private var ecart: Long? = null

    val entree: Surface

    init {
        image.setCallback(object : MediaCodec.Callback() {
            override fun onInputBufferAvailable(c: MediaCodec, i: Int) = Unit
            override fun onOutputBufferAvailable(c: MediaCodec, i: Int, x: MediaCodec.BufferInfo) {
                if (x.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG == 0) {
                    val e = ecart ?: (if (abs(System.nanoTime() / 1000 - x.presentationTimeUs) < 1_000_000) 0L
                        else (SystemClock.elapsedRealtimeNanos() - System.nanoTime()) / 1000).also { ecart = it }
                    donner(c, i, x, x.presentationTimeUs - e, son = false)
                }
                c.releaseOutputBuffer(i, false)
                if (x.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) fini.complete(Unit)
            }
            override fun onOutputFormatChanged(c: MediaCodec, f: MediaFormat) = dire("piste", mapOf(
                "son" to false,
                "reglage" to octets(f, "csd-0") + octets(f, "csd-1"),
                "largeur" to taille.width,
                "hauteur" to taille.height,
                "droit" to droit,
            ))
            override fun onError(c: MediaCodec, e: MediaCodec.CodecException) {
                fini.completeExceptionally(e)
            }
        }, systeme)
        image.configure(MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC, taille.width, taille.height).apply {
            setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface)
            setInteger(MediaFormat.KEY_BIT_RATE, debit)
            setInteger(MediaFormat.KEY_FRAME_RATE, 30)
            setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 2)
        }, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
        entree = image.createInputSurface()
    }

    private fun octets(f: MediaFormat, quoi: String) = f.getByteBuffer(quoi)!!.duplicate().let { b -> ByteArray(b.remaining()).also(b::get) }

    private fun donner(c: MediaCodec, i: Int, x: MediaCodec.BufferInfo, t: Long, son: Boolean) {
        if (x.size == 0) return
        val b = c.getOutputBuffer(i)!!
        b.position(x.offset)
        val o = ByteArray(x.size).also(b::get)
        dire("bout", mapOf("son" to son, "o" to o, "t" to t, "cle" to (x.flags and MediaCodec.BUFFER_FLAG_KEY_FRAME != 0)))
    }

    @Suppress("DEPRECATION")
    fun commence() {
        image.start()
        if (!avecSon) return
        son.requestAudioFocus(null, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE)
        // Le micro pris par une autre app : la vidéo est muette.
        ecoute = thread { runCatching { ecouter() } }
    }

    @SuppressLint("MissingPermission")
    private fun ecouter() {
        val n = 2048
        val place = AudioRecord.getMinBufferSize(HZ, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
        val micro = AudioRecord(MediaRecorder.AudioSource.CAMCORDER, HZ, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, max(place, 8 * n))
        val c = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC)
        try {
            c.configure(MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, HZ, 1).apply {
                setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC)
                setInteger(MediaFormat.KEY_BIT_RATE, 64_000)
                setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, n)
            }, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
            c.start()
            micro.startRecording()
            val x = MediaCodec.BufferInfo()
            var dernier = false
            while (x.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM == 0) {
                val i = if (dernier) -1 else c.dequeueInputBuffer(10_000)
                if (i >= 0) {
                    val lus = if (arret) 0 else micro.read(c.getInputBuffer(i)!!, n)
                    dernier = lus <= 0
                    val t = System.nanoTime() / 1000 - max(lus, 0) / 2 * 1_000_000L / HZ
                    c.queueInputBuffer(i, 0, max(lus, 0), t, if (dernier) MediaCodec.BUFFER_FLAG_END_OF_STREAM else 0)
                }
                while (true) {
                    val j = c.dequeueOutputBuffer(x, if (dernier) 10_000 else 0)
                    if (j == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                        dire("piste", mapOf("son" to true, "reglage" to octets(c.outputFormat, "csd-0"), "hz" to HZ))
                    }
                    if (j == MediaCodec.INFO_TRY_AGAIN_LATER) break
                    if (j < 0) continue
                    if (x.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG == 0) donner(c, j, x, x.presentationTimeUs, son = true)
                    c.releaseOutputBuffer(j, false)
                    if (x.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) break
                }
            }
        } finally {
            micro.release()
            c.release()
        }
    }

    /** Les derniers morceaux sont donnés avant le retour. */
    @Suppress("DEPRECATION")
    fun finis() {
        arret = true
        ecoute?.join(3000)
        son.abandonAudioFocus(null)
        image.signalEndOfInputStream()
        fini.get(3, TimeUnit.SECONDS)
    }

    fun libere() {
        image.release()
        entree.release()
    }

    private companion object {
        const val HZ = 44_100
    }
}
