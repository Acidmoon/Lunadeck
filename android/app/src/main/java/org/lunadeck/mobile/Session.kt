package org.lunadeck.mobile

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.URI
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import javax.net.ssl.HttpsURLConnection

data class Session(val origin: String, val token: String) {
    fun save(context: Context) {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key())
        val plain = JSONObject().put("origin", origin).put("token", token).toString().toByteArray()
        val sealed = cipher.iv + cipher.doFinal(plain)
        check(prefs(context).edit().putString("session", Base64.encodeToString(sealed, Base64.NO_WRAP)).commit())
    }

    companion object {
        private const val ALIAS = "lunadeck-session"
        private fun prefs(context: Context) = context.getSharedPreferences("account", Context.MODE_PRIVATE)

        private fun key(): SecretKey {
            val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
            (store.getKey(ALIAS, null) as? SecretKey)?.let { return it }
            val spec = KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build()
            return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
                .apply { init(spec) }.generateKey()
        }

        fun read(context: Context): Session? {
            val value = prefs(context).getString("session", null) ?: return null
            val bytes = Base64.decode(value, Base64.NO_WRAP)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, bytes, 0, 12))
            val parsed = JSONObject(String(cipher.doFinal(bytes, 12, bytes.size - 12), Charsets.UTF_8))
            return Session(parsed.getString("origin"), parsed.getString("token"))
        }

        fun clear(context: Context) {
            check(prefs(context).edit().clear().commit())
        }
    }
}

fun validateUrl(address: String, origin: Boolean = false): String {
    require(address.length <= 4096 && address.none { it.isISOControl() || it == '\\' })
    val uri = URI(address)
    require(uri.scheme == "https" && !uri.host.isNullOrBlank() && uri.rawUserInfo == null)
    if (origin) require(address == "https://" + uri.rawAuthority && (uri.port == -1 || uri.port in 1..65535))
    return address
}

object Transport {
    fun send(origin: String, path: String, body: String? = null, token: String? = null, limit: Int = 1024 * 1024): Pair<Int, ByteArray> {
        val connection = URI(validateUrl(origin, true) + path).toURL().openConnection() as HttpsURLConnection
        try {
            connection.instanceFollowRedirects = false
            connection.useCaches = false
            connection.connectTimeout = 10000
            connection.readTimeout = 20000
            connection.setRequestProperty("X-Lunadeck", "android")
            if (token != null) connection.setRequestProperty("Authorization", "Bearer $token")
            if (body != null) {
                val bytes = body.toByteArray()
                require(bytes.size <= 16384)
                connection.requestMethod = "POST"
                connection.setRequestProperty("Content-Type", "application/json")
                connection.doOutput = true
                connection.setFixedLengthStreamingMode(bytes.size)
                connection.outputStream.use { it.write(bytes) }
            }
            val status = connection.responseCode
            require(status in 200..299 || status in 400..599)
            require(connection.contentLengthLong <= limit)
            val data = ByteArrayOutputStream()
            val stream = if (status >= 400) connection.errorStream else connection.inputStream
            stream?.use {
                val chunk = ByteArray(8192)
                while (true) {
                    val n = it.read(chunk)
                    if (n == -1) break
                    require(data.size() + n <= limit)
                    data.write(chunk, 0, n)
                }
            }
            return status to data.toByteArray()
        } finally {
            connection.disconnect()
        }
    }
}
