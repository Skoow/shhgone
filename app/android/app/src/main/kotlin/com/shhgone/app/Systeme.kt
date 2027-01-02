package com.shhgone.app

import android.app.Activity
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.provider.Settings

/** Le choix d'app du téléphone, pour un texte. */
fun partage(activite: Activity, texte: String) {
    val envoi = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, texte)
    activite.startActivity(Intent.createChooser(envoi, null))
}

/** Les réglages de l'app dans le téléphone : les permissions s'y redonnent. */
fun reglages(activite: Activity) =
    activite.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", activite.packageName, null)))

/** Joue un WAV mono de 16 bits à 22 050 Hz (`lib/commun/systeme.dart`), sans prendre le son à l'appel. */
fun signal(wav: ByteArray) {
    val n = wav.size - EN_TETE
    val piste = AudioTrack.Builder()
        .setAudioAttributes(
            AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION_SIGNALLING)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build(),
        )
        .setAudioFormat(
            AudioFormat.Builder()
                .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                .setSampleRate(22050)
                .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                .build(),
        )
        .setTransferMode(AudioTrack.MODE_STATIC)
        .setBufferSizeInBytes(n)
        .build()
    piste.write(wav, EN_TETE, n)
    piste.play()
    Handler(Looper.getMainLooper()).postDelayed(piste::release, 1500)
}

private const val EN_TETE = 44
