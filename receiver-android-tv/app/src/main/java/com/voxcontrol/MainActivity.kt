package com.voxcontrol

import android.os.Build
import android.os.Bundle
import androidx.appcompat.app.AppCompatActivity

class MainActivity : AppCompatActivity() {
    private lateinit var audioService: AudioService
    private lateinit var localServer: LocalServer

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        audioService = AudioService()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            audioService.start(0)
        }
        localServer = LocalServer(this, audioService)
        localServer.registerMdns(8080)
    }

    override fun onDestroy() {
        localServer.stop()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            audioService.stop()
        }
        super.onDestroy()
    }
}
