package com.shhgone.app

import android.content.Intent
import android.os.Bundle
import android.view.WindowManager
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    private val copie by lazy { Copie(applicationContext) }
    private val medias by lazy { Medias(this) }

    override fun onCreate(etat: Bundle?) {
        // Ni capture, ni enregistrement d'écran, ni vignette dans les apps récentes.
        window.setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE)
        super.onCreate(etat)
    }

    override fun configureFlutterEngine(moteur: FlutterEngine) {
        super.configureFlutterEngine(moteur)
        MethodChannel(moteur.dartExecutor.binaryMessenger, "shhgone/copie").setMethodCallHandler { appel, rend ->
            val texte = appel.arguments as? String
            if (appel.method == "secret" && texte != null) {
                copie.garde(texte)
                rend.success(null)
            } else {
                rend.notImplemented()
            }
        }
        MethodChannel(moteur.dartExecutor.binaryMessenger, "shhgone/plateforme").setMethodCallHandler(Plateforme(this))
        MethodChannel(moteur.dartExecutor.binaryMessenger, "shhgone/medias").setMethodCallHandler(medias)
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

    override fun onDestroy() {
        medias.quitte()
        super.onDestroy()
    }

    override fun onWindowFocusChanged(oui: Boolean) {
        super.onWindowFocusChanged(oui)
        copie.fenetre(oui)
    }
}
