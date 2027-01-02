package com.shhgone.app

import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.view.WindowManager
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    private lateinit var medias: Medias
    private lateinit var camera: Camera
    private lateinit var lecteur: Lecteur

    override fun onCreate(etat: Bundle?) {
        // Jamais de vignette dans les apps récentes. Avant Android 13, l'empêcher refuse aussi toute capture ; depuis, seul
        // un [abri] les refuse (D42-169).
        if (Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(false) else abri(true)
        super.onCreate(etat)
    }

    private fun abri(oui: Boolean) {
        val secret = WindowManager.LayoutParams.FLAG_SECURE
        window.setFlags(if (oui) secret else 0, secret)
    }

    override fun configureFlutterEngine(moteur: FlutterEngine) {
        super.configureFlutterEngine(moteur)
        medias = Medias(this)
        MethodChannel(moteur.dartExecutor.binaryMessenger, "shhgone/copie").setMethodCallHandler { appel, rend ->
            val texte = appel.arguments as? String
            if (appel.method == "secret" && texte != null) {
                copieSecret(applicationContext, texte)
                rend.success(null)
            } else {
                rend.notImplemented()
            }
        }
        MethodChannel(moteur.dartExecutor.binaryMessenger, "shhgone/abri").setMethodCallHandler { appel, rend ->
            if (Build.VERSION.SDK_INT >= 33) abri(appel.arguments == true)
            rend.success(null)
        }
        MethodChannel(moteur.dartExecutor.binaryMessenger, "shhgone/systeme").setMethodCallHandler { appel, rend ->
            when (appel.method) {
                "partage" -> partage(this, appel.arguments as String)
                "reglages" -> reglages(this)
                "signal" -> signal(appel.arguments as ByteArray)
                else -> return@setMethodCallHandler rend.notImplemented()
            }
            rend.success(null)
        }
        MethodChannel(moteur.dartExecutor.binaryMessenger, "shhgone/plateforme").setMethodCallHandler(Plateforme(this))
        MethodChannel(moteur.dartExecutor.binaryMessenger, "shhgone/medias").setMethodCallHandler(medias)
        val vue = MethodChannel(moteur.dartExecutor.binaryMessenger, "shhgone/camera")
        camera = Camera(this, medias, moteur.renderer, vue)
        vue.setMethodCallHandler(camera)
        lecteur = Lecteur(this, moteur.renderer)
        MethodChannel(moteur.dartExecutor.binaryMessenger, "shhgone/lecteur").setMethodCallHandler(lecteur)
    }

    @Deprecated("Android")
    override fun onActivityResult(code: Int, resultat: Int, donnees: Intent?) {
        @Suppress("DEPRECATION")
        super.onActivityResult(code, resultat, donnees)
        medias.resultat(code, donnees)
    }

    override fun onRequestPermissionsResult(code: Int, permissions: Array<String>, accords: IntArray) {
        super.onRequestPermissionsResult(code, permissions, accords)
        medias.reponse(code, accords)
    }

    override fun onStop() {
        camera.dors()
        lecteur.dors()
        super.onStop()
    }

    override fun onDestroy() {
        camera.quitte()
        lecteur.quitte()
        medias.quitte()
        super.onDestroy()
    }
}
