package com.shhgone.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.graphics.ImageFormat
import android.graphics.SurfaceTexture
import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraDevice
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CameraMetadata
import android.hardware.camera2.CaptureFailure
import android.hardware.camera2.CaptureRequest
import android.hardware.camera2.TotalCaptureResult
import android.hardware.display.DisplayManager
import android.media.ImageReader
import android.os.Handler
import android.os.HandlerThread
import android.util.Size
import android.view.OrientationEventListener
import android.view.Surface
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import io.flutter.view.TextureRegistry
import java.io.IOException
import java.util.concurrent.CompletableFuture
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** L'appareil photo (`lib/hote/camera.dart`). Ce qu'il voit ne touche ni le disque ni la galerie. */
class Camera(
    private val activite: Activity,
    private val medias: Medias,
    private val textures: TextureRegistry,
    private val canal: MethodChannel,
) : MethodChannel.MethodCallHandler {
    private val fil = Executors.newSingleThreadExecutor()

    /** Où le système répond. */
    private val rappels = HandlerThread("camera").apply { start() }
    private val systeme = Handler(rappels.looper)
    private val gestion = activite.getSystemService(CameraManager::class.java)!!

    private class Allumee(val appareil: CameraDevice, val sens: Int, val lampe: Boolean, val taille: Size, val jpeg: ImageReader)

    private var vue: TextureRegistry.SurfaceProducer? = null
    private var ici: Allumee? = null
    private var session: CameraCaptureSession? = null
    private var film: Film? = null
    private var devant = false
    private var lampe = false

    /** Endormie, elle ne se rallume que demandée : ni une photo ni un film en retard ne la rouvrent. */
    private var dort = false

    /** Comment le téléphone est tenu, même quand l'écran ne tourne pas. */
    @Volatile
    private var tenue = 0
    private val niveau = object : OrientationEventListener(activite) {
        override fun onOrientationChanged(o: Int) {
            if (o != ORIENTATION_UNKNOWN) tenue = (o + 45) / 90 * 90 % 360
        }
    }
    private val tourne = object : DisplayManager.DisplayListener {
        override fun onDisplayAdded(n: Int) = Unit
        override fun onDisplayRemoved(n: Int) = Unit
        override fun onDisplayChanged(n: Int) = fil.execute { runCatching { montrer() } }
    }

    override fun onMethodCall(appel: MethodCall, rend: MethodChannel.Result) {
        when (appel.method) {
            "permet" -> medias.avec(Manifest.permission.CAMERA, rend::success)
            "ouvre" -> {
                fermer()
                vue = textures.createSurfaceProducer()
                devant = false
                lampe = false
                niveau.enable()
                activite.getSystemService(DisplayManager::class.java).registerDisplayListener(tourne, systeme)
                activite.hors(fil, rend) { reveiller() }
            }
            "retourne" -> activite.hors(fil, rend) {
                devant = !devant
                allumer()
            }
            "eclaire" -> activite.hors(fil, rend) {
                lampe = appel.arguments == true
                montrerEnContinu()
            }
            "photo" -> activite.hors(fil, rend) { photo() }
            "filme" -> medias.avec(Manifest.permission.RECORD_AUDIO) { son ->
                activite.hors(fil, rend) { filmer(appel.arguments as Int, son) }
            }
            "arrete" -> activite.hors(fil, rend) { arreter() }
            "dors" -> activite.hors(fil, rend) { endormir() }
            "reveille" -> activite.hors(fil, rend) { reveiller() }
            "ferme" -> {
                fermer()
                rend.success(null)
            }
            else -> rend.notImplemented()
        }
    }

    /** L'app n'est plus à l'écran : caméra et micro coupés, même si le moteur de l'écran ne répond plus. */
    fun dors() = fil.execute { endormir() }

    private fun endormir() {
        dort = true
        eteindre()
    }

    private fun reveiller() {
        dort = false
        allumer()
    }

    fun quitte() {
        // Sa texture part avec le moteur de l'écran.
        fermer {}
        fil.execute { rappels.quitSafely() }
    }

    private fun fermer(rend: (TextureRegistry.SurfaceProducer) -> Unit = { it.rend() }) {
        val v = vue ?: return
        vue = null
        niveau.disable()
        activite.getSystemService(DisplayManager::class.java).unregisterDisplayListener(tourne)
        fil.execute {
            eteindre()
            activite.runOnUiThread { rend(v) }
        }
    }

    private fun <T> attendre(f: (CompletableFuture<T>) -> Unit): T {
        val r = CompletableFuture<T>()
        try {
            f(r)
            return r.get(5, TimeUnit.SECONDS)
        } finally {
            r.cancel(false)
        }
    }

    @SuppressLint("MissingPermission")
    private fun allumer() {
        eteindre()
        check(!dort)
        val cote = if (devant) CameraMetadata.LENS_FACING_FRONT else CameraMetadata.LENS_FACING_BACK
        val ids = gestion.cameraIdList
        val id = ids.firstOrNull { gestion.getCameraCharacteristics(it)[CameraCharacteristics.LENS_FACING] == cote } ?: ids.first()
        val t = gestion.getCameraCharacteristics(id)
        val tailles = t[CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP]!!
        val photo = choisir(tailles.getOutputSizes(ImageFormat.JPEG), COTE)
        val appareil = attendre { f ->
            gestion.openCamera(id, object : CameraDevice.StateCallback() {
                override fun onOpened(c: CameraDevice) {
                    if (!f.complete(c)) c.close()
                }
                override fun onDisconnected(c: CameraDevice) = perdue(c)
                override fun onError(c: CameraDevice, e: Int) = perdue(c)
                private fun perdue(c: CameraDevice) {
                    c.close()
                    if (!f.completeExceptionally(IOException())) fil.execute { if (ici?.appareil == c) eteindre() }
                }
            }, systeme)
        }
        ici = Allumee(
            appareil,
            t[CameraCharacteristics.SENSOR_ORIENTATION]!!,
            t[CameraCharacteristics.FLASH_INFO_AVAILABLE] == true,
            choisir(tailles.getOutputSizes(SurfaceTexture::class.java), 1280),
            ImageReader.newInstance(photo.width, photo.height, ImageFormat.JPEG, 1),
        )
        relier()
        montrer()
    }

    /** En 16/9 s'il y en a : la plus petite qui a ce côté, sinon la plus grande. */
    private fun choisir(l: Array<Size>, cote: Int): Size {
        val larges = l.filter { it.width * 9 == it.height * 16 }.ifEmpty { l.toList() }
        return larges.filter { it.width >= cote }.minByOrNull { it.width } ?: larges.maxByOrNull { it.width }!!
    }

    private fun eteindre() {
        val a = ici ?: return
        arreter(reprend = false)
        ici = null
        session = null
        a.appareil.close()
        a.jpeg.close()
    }

    /** La caméra ne sait pas toujours photographier et filmer à la fois. */
    private fun relier() {
        val a = ici!!
        val ecran = vue!!.run {
            setSize(a.taille.width, a.taille.height)
            surface
        }
        @Suppress("DEPRECATION")
        session = attendre { f ->
            a.appareil.createCaptureSession(listOf(ecran, film?.entree ?: a.jpeg.surface), object : CameraCaptureSession.StateCallback() {
                override fun onConfigured(s: CameraCaptureSession) {
                    f.complete(s)
                }
                override fun onConfigureFailed(s: CameraCaptureSession) {
                    f.completeExceptionally(IOException())
                }
            }, systeme)
        }
        montrerEnContinu()
    }

    private fun montrerEnContinu() {
        val f = film
        val q = demande(if (f == null) CameraDevice.TEMPLATE_PREVIEW else CameraDevice.TEMPLATE_RECORD, vue!!.surface)
        f?.let { q.addTarget(it.entree) }
        session!!.setRepeatingRequest(q.build(), null, systeme)
    }

    private fun demande(modele: Int, vers: Surface) = ici!!.appareil.createCaptureRequest(modele).apply {
        addTarget(vers)
        if (lampe && ici!!.lampe) set(CaptureRequest.FLASH_MODE, CameraMetadata.FLASH_MODE_TORCH)
    }

    /** Ce que l'écran doit tourner et retourner pour montrer la scène droite. */
    private fun montrer() {
        val a = ici ?: return
        val v = vue ?: return
        @Suppress("DEPRECATION")
        val ecran = activite.windowManager.defaultDisplay.rotation * 90
        // Selon la version d'Android, l'image arrive déjà tournée comme le téléphone se tient droit.
        val faite = v.handlesCropAndRotation()
        val tours = if (faite) -ecran else if (devant) a.sens + ecran else a.sens - ecran
        val debout = faite && a.sens % 180 != 0
        dire("vue", mapOf(
            "texture" to v.id(),
            "largeur" to if (debout) a.taille.height else a.taille.width,
            "hauteur" to if (debout) a.taille.width else a.taille.height,
            "tours" to Math.floorMod(tours, 360) / 90,
            "miroir" to (devant && !faite),
            "lampe" to a.lampe,
        ))
    }

    /** De combien tourner ce qui est pris pour qu'il soit droit. */
    private fun droit() = Math.floorMod(ici!!.sens + if (devant) -tenue else tenue, 360)

    private fun dire(quoi: String, x: Map<String, Any>) = activite.runOnUiThread { canal.invokeMethod(quoi, x) }

    private fun photo(): ByteArray {
        if (ici == null) allumer()
        val jpeg = ici!!.jpeg
        val o = attendre { f ->
            jpeg.setOnImageAvailableListener({ l ->
                l.acquireNextImage().use { i ->
                    val b = i.planes[0].buffer
                    f.complete(ByteArray(b.remaining()).also(b::get))
                }
            }, systeme)
            val q = demande(CameraDevice.TEMPLATE_STILL_CAPTURE, jpeg.surface)
            // Tournée par nous : des caméras oublient de le faire.
            q.set(CaptureRequest.JPEG_ORIENTATION, 0)
            session!!.capture(q.build(), object : CameraCaptureSession.CaptureCallback() {
                override fun onCaptureFailed(s: CameraCaptureSession, r: CaptureRequest, e: CaptureFailure) {
                    f.completeExceptionally(IOException())
                }
            }, systeme)
        }
        return redessiner(o, COTE, droit())
    }

    private fun filmer(debit: Int, son: Boolean) {
        if (ici == null) allumer()
        film = Film(activite, ici!!.taille, droit(), debit, son, systeme, ::dire)
        try {
            relier()
            film!!.commence()
        } catch (e: Exception) {
            arreter()
            throw e
        }
    }

    private fun arreter(reprend: Boolean = true) {
        val f = film ?: return
        film = null
        // Ce qui est déjà filmé reste, même si l'un d'eux échoue.
        runCatching { session?.stopRepeating() }
        runCatching { f.finis() }
        if (reprend) runCatching { relier() }.onFailure { eteindre() }
        f.libere()
    }

    private companion object {
        const val COTE = 2048
    }
}
