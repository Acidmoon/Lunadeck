package org.lunadeck.mobile

import android.app.Application
import android.content.Context
import android.os.Bundle
import android.view.WindowManager
import android.webkit.WebView
import androidx.core.splashscreen.SplashScreen.Companion.installSplashScreen
import com.getcapacitor.BridgeActivity
import com.getcapacitor.ServerPath

class DeckApplication : Application() {
    override fun attachBaseContext(base: Context) {
        super.attachBaseContext(base)
        if (getProcessName().endsWith(":tabs")) WebView.setDataDirectorySuffix("tabs")
    }
}

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        installSplashScreen()
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        registerPlugin(DeckPlugin::class.java)
        Updates.boot(this)?.let {
            bridgeBuilder.setServerPath(ServerPath(ServerPath.PathType.BASE_PATH, it.absolutePath))
        }
        super.onCreate(savedInstanceState)
    }
}
