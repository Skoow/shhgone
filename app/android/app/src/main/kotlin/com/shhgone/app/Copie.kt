package com.shhgone.app

import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PersistableBundle

/**
 * Un secret dans le presse-papiers : caché dans l'aperçu du système, effacé après une minute si c'est encore lui.
 * Android ne laisse lire le presse-papiers qu'à l'app affichée : hors de l'app, l'effacement attend le retour.
 */
class Copie(contexte: Context) {
    private val presse = contexte.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
    private val attente = Handler(Looper.getMainLooper())
    private var secret: String? = null
    private var echu = false
    private var devant = true

    fun garde(texte: String) {
        val clip = ClipData.newPlainText("", texte)
        // Le nom d'EXTRA_IS_SENSITIVE, lu dès Android 13 et par quelques claviers avant.
        clip.description.extras = PersistableBundle().apply {
            putBoolean(if (Build.VERSION.SDK_INT >= 33) ClipDescription.EXTRA_IS_SENSITIVE else "android.content.extra.IS_SENSITIVE", true)
        }
        presse.setPrimaryClip(clip)
        secret = texte
        echu = false
        attente.removeCallbacksAndMessages(null)
        attente.postDelayed({ echu = true; efface() }, 60_000)
    }

    fun fenetre(affichee: Boolean) {
        devant = affichee
        efface()
    }

    private fun efface() {
        val s = secret ?: return
        if (!echu || !devant) return
        secret = null
        if (presse.primaryClip?.getItemAt(0)?.text?.toString() != s) return
        if (Build.VERSION.SDK_INT >= 28) presse.clearPrimaryClip() else presse.setPrimaryClip(ClipData.newPlainText("", ""))
    }
}
