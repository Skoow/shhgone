package com.shhgone.app

import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Context
import android.os.Build
import android.os.PersistableBundle

/** Un secret dans le presse-papiers, caché dans l'aperçu du système. */
fun copieSecret(contexte: Context, texte: String) {
    val clip = ClipData.newPlainText("", texte)
    // Le nom d'EXTRA_IS_SENSITIVE, lu dès Android 13 et par quelques claviers avant.
    clip.description.extras = PersistableBundle().apply {
        putBoolean(if (Build.VERSION.SDK_INT >= 33) ClipDescription.EXTRA_IS_SENSITIVE else "android.content.extra.IS_SENSITIVE", true)
    }
    (contexte.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).setPrimaryClip(clip)
}
