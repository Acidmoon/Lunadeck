package org.lunadeck.mobile

import android.content.Intent
import androidx.activity.result.ActivityResult
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.journeyapps.barcodescanner.ScanIntentResult
import com.journeyapps.barcodescanner.ScanOptions
import org.json.JSONObject
import java.util.concurrent.Executors

@CapacitorPlugin(name = "Deck")
class DeckPlugin : Plugin() {
    private val worker = Executors.newSingleThreadExecutor()
    private val updates = Executors.newSingleThreadExecutor()
    private fun submit(call: PluginCall, job: () -> JSObject) {
        worker.execute {
            try { call.resolve(job()) }
            catch (_: Exception) { call.reject("无法连接面板，请检查网络和 HTTPS 地址") }
        }
    }
    override fun handleOnDestroy() {
        worker.shutdownNow()
        updates.shutdownNow()
    }

    @PluginMethod fun state(call: PluginCall) = submit(call) {
        val account = try { Session.read(context) } catch (_: Exception) { Session.clear(context); null }
        JSObject().apply {
            put("paired", account != null)
            put("origin", account?.origin ?: "")
            put("version", BuildConfig.VERSION_NAME)
        }
    }

    @PluginMethod fun ready(call: PluginCall) = submit(call) {
        Updates.ready(context, call.getString("version").orEmpty())
        JSObject()
    }

    @PluginMethod fun checkUpdate(call: PluginCall) {
        updates.execute {
            try {
                val session = requireNotNull(Session.read(context))
                val state = Updates.checkForUpdate(context, session)
                call.resolve(JSObject().apply { put("state", state) })
            } catch (_: Exception) { call.reject("未能获取或验证更新，已保留当前版本") }
        }
    }

    @PluginMethod fun restart(call: PluginCall) {
        call.resolve()
        activity.runOnUiThread { activity.recreate() }
    }

    @PluginMethod fun unpair(call: PluginCall) = submit(call) {
        Session.clear(context)
        JSObject()
    }

    @PluginMethod fun request(call: PluginCall) = submit(call) {
        val path = call.getString("path").orEmpty()
        val body = call.getString("body")
        val pairing = path == "pair/claim" || path == "pair/redeem"
        require(pairing || path in setOf("me", "logout", "tasks", "devices", "links") ||
            path.matches(Regex("""traffic\?days=(7|30)&site=\d{1,3}""")))
        val account = Session.read(context)
        val origin = if (pairing) {
            require(account == null && body != null)
            validateUrl(call.getString("origin").orEmpty(), true)
        } else {
            if (account == null) return@submit JSObject().apply { put("status", 401); put("data", "{}") }
            account.origin
        }
        val (status, raw) = Transport.send(origin, "/api/$path", body, account?.token)
        var value = String(raw, Charsets.UTF_8)
        if (!pairing && (status == 401 || (path == "logout" && status == 200))) Session.clear(context)
        if (path == "pair/redeem" && status == 200) {
            val parsed = JSONObject(value)
            if (parsed.optBoolean("waiting")) value = """{"waiting":true}""" else {
                val token = parsed.getString("token")
                require(Regex("[A-Za-z0-9_-]{43}").matches(token))
                Session(origin, token).save(context)
                value = """{"ok":true}"""
            }
        }
        JSObject().apply { put("status", status); put("data", value) }
    }

    @PluginMethod fun scan(call: PluginCall) {
        val options = ScanOptions().setDesiredBarcodeFormats(ScanOptions.QR_CODE)
            .setOrientationLocked(false).setBeepEnabled(false).setBarcodeImageEnabled(false)
            .setPrompt("扫描面板上的一次性配对码")
        startActivityForResult(call, options.createScanIntent(activity), "scanned")
    }

    @ActivityCallback private fun scanned(call: PluginCall?, result: ActivityResult) {
        val raw = ScanIntentResult.parseActivityResult(result.resultCode, result.data).contents.orEmpty()
        call?.resolve(JSObject().apply { put("link", raw.take(2048)) })
    }

    @PluginMethod fun browse(call: PluginCall) = submit(call) {
        requireNotNull(Session.read(context))
        val url = call.getString("url").orEmpty()
        if (url.isNotEmpty()) validateUrl(url)
        activity.startActivity(Intent(activity, BrowserActivity::class.java).putExtra("url", url))
        JSObject()
    }
}
