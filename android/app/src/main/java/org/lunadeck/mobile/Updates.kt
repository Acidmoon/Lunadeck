package org.lunadeck.mobile

import android.content.Context
import android.util.Base64
import org.json.JSONObject
import java.io.File
import java.security.KeyFactory
import java.security.MessageDigest
import java.security.Signature
import java.security.spec.X509EncodedKeySpec
import java.util.zip.ZipInputStream

object Updates {
    private val pattern = Regex("""\d{2}\.\d{2}\.\d{2}\.[1-9]\d{0,2}""")
    private const val MAX_SIZE = 16 * 1024 * 1024
    private fun prefs(ctx: Context) = ctx.getSharedPreferences("updates", Context.MODE_PRIVATE)
    private fun folder(ctx: Context, version: String) = File(ctx.noBackupFilesDir, "web/$version")
    private fun number(version: String): Int {
        if (!pattern.matches(version)) return 0
        val parts = version.split(".")
        return parts.take(3).joinToString("").toInt() * 1000 + parts.last().toInt()
    }
    @Volatile var running = BuildConfig.VERSION_NAME
        private set

    @Synchronized fun boot(ctx: Context): File? {
        val p = prefs(ctx)
        val edit = p.edit()
        if (p.getInt("runtime", 0) != BuildConfig.WEB_RUNTIME) {
            edit.clear().putInt("runtime", BuildConfig.WEB_RUNTIME).commit()
        }
        val active = p.getString("active", "").orEmpty()
        val pending = p.getString("pending", "").orEmpty()
        val failed = p.getString("trial", "").orEmpty()
        fun usable(version: String) = number(version) > BuildConfig.VERSION_CODE && File(folder(ctx, version), "index.html").isFile
        val next = p.edit().remove("pending").remove("trial")
        if (failed.isNotEmpty()) next.putString("failed", failed)
        running = when {
            usable(pending) && number(pending) > number(active) && pending != failed -> {
                next.putString("trial", pending)
                pending
            }
            usable(active) -> active
            else -> BuildConfig.VERSION_NAME
        }
        check(next.commit())
        return if (running == BuildConfig.VERSION_NAME) null else folder(ctx, running)
    }

    @Synchronized fun ready(ctx: Context, version: String) {
        if (version != running) return
        val p = prefs(ctx)
        if (p.getString("trial", "") == version) {
            check(p.edit().putString("active", running).remove("trial").commit())
        }
        val keep = setOf(running, p.getString("pending", ""))
        File(ctx.noBackupFilesDir, "web").listFiles()?.filter { it.name !in keep }?.forEach { it.deleteRecursively() }
    }

    @Synchronized fun checkForUpdate(ctx: Context, session: Session): String {
        if (BuildConfig.OTA_KEY.isBlank()) return "disabled"
        val prefs = prefs(ctx)
        val (status, response) = Transport.send(session.origin, "/api/update", token = session.token, limit = 4096)
        require(status == 200)
        val manifest = JSONObject(String(response, Charsets.UTF_8))
        if (manifest.isNull("version")) return "current"
        val version = manifest.getString("version")
        require(pattern.matches(version))
        if (number(version) <= number(running)) return "current"
        val runtime = manifest.getInt("runtime")
        val size = manifest.getInt("size")
        val digest = manifest.getString("sha256")
        require(size in 1..MAX_SIZE && Regex("[0-9a-f]{64}").matches(digest))
        val publicKey = KeyFactory.getInstance("EC").generatePublic(
            X509EncodedKeySpec(Base64.decode(BuildConfig.OTA_KEY, Base64.DEFAULT))
        )
        val verifier = Signature.getInstance("SHA256withECDSA")
        verifier.initVerify(publicKey)
        verifier.update("Lunadeck|$version|$runtime|$size|$digest".toByteArray())
        require(verifier.verify(Base64.decode(manifest.getString("signature"), Base64.DEFAULT)))
        if (runtime != BuildConfig.WEB_RUNTIME) return "native"
        if (version == prefs.getString("failed", "")) return "rollback"
        if (version == prefs.getString("pending", "")) return "staged"
        val (code, bytes) = Transport.send(session.origin, "/releases/$version.zip", limit = size)
        require(code == 200 && bytes.size == size)
        val actual = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
        require(actual == digest)
        val dest = folder(ctx, version)
        dest.deleteRecursively()
        check(dest.mkdirs())
        var total = 0
        var files = 0
        ZipInputStream(bytes.inputStream()).use { zip ->
            val chunk = ByteArray(8192)
            while (true) {
                val entry = zip.nextEntry ?: break
                require(++files <= 1024)
                val file = File(dest, entry.name).canonicalFile
                require(file.path.startsWith(dest.canonicalPath + File.separator))
                if (entry.isDirectory) continue
                require(file.extension in setOf("html", "js", "css", "png", "svg", "woff2"))
                file.parentFile?.mkdirs()
                check(file.createNewFile())
                file.outputStream().use { out ->
                    while (true) {
                        val length = zip.read(chunk)
                        if (length == -1) break
                        total += length
                        require(total <= MAX_SIZE * 3)
                        out.write(chunk, 0, length)
                    }
                }
            }
        }
        require(File(dest, "index.html").isFile)
        check(prefs.edit().putString("pending", version).commit())
        return "staged"
    }
}
