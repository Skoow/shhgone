package com.shhgone.app

import android.os.Bundle
import android.view.WindowManager
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    private val copie by lazy { Copie(applicationContext) }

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
    }

    override fun onWindowFocusChanged(oui: Boolean) {
        super.onWindowFocusChanged(oui)
        copie.fenetre(oui)
    }
}
