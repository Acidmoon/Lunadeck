package org.lunadeck.mobile

import android.content.MutableContextWrapper
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.Message
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.webkit.CookieManager
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.*
import androidx.activity.addCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import mozilla.components.browser.engine.system.SystemEngineSession
import mozilla.components.browser.state.state.TabSessionState
import mozilla.components.browser.state.state.createTab
import mozilla.components.browser.tabstray.TabsAdapter
import mozilla.components.browser.tabstray.TabsTray
import mozilla.components.browser.tabstray.TabsTrayStyling
import java.util.UUID

private class Tab(val wrapper: MutableContextWrapper) {
    val id = UUID.randomUUID().toString()
    val session = SystemEngineSession(wrapper)
    val view get() = session.webView
    fun state() = createTab(url = view.url.orEmpty(), id = id, title = view.title ?: "新标签页")
}

private object Tabs {
    val all = mutableListOf<Tab>()
    var current: Tab? = null
}

class BrowserActivity : AppCompatActivity(), TabsTray.Delegate {
    private lateinit var page: FrameLayout
    private lateinit var address: EditText
    private lateinit var counter: TextView
    private lateinit var progress: ProgressBar
    private lateinit var back: TextView
    private lateinit var forward: TextView
    private var tray: AlertDialog? = null
    private val adapter by lazy {
        TabsAdapter(styling = TabsTrayStyling(selectedItemBackgroundColor = Color.rgb(48, 74, 154)), delegate = this)
    }
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private val picker = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        fileCallback?.onReceiveValue(uri?.takeIf { it.scheme == "content" }?.let { arrayOf(it) })
        fileCallback = null
    }

    private fun dp(n: Int) = (n * resources.displayMetrics.density).toInt()
    private fun button(label: String, description: String, action: () -> Unit) = TextView(this).apply {
        text = label
        textSize = if (label.length > 1) 15f else 24f
        contentDescription = description
        gravity = Gravity.CENTER
        setTextColor(Color.rgb(38, 64, 138))
        setBackgroundResource(android.R.drawable.list_selector_background)
        setOnClickListener { action() }
        layoutParams = LinearLayout.LayoutParams(0, dp(50), 1f)
    }
    private fun message(text: String) = Toast.makeText(this, text, Toast.LENGTH_SHORT).show()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val layout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.rgb(244, 247, 252))
        }
        ViewCompat.setOnApplyWindowInsetsListener(layout) { view, insets ->
            val edges = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime() or WindowInsetsCompat.Type.displayCutout())
            view.setPadding(edges.left, edges.top, edges.right, edges.bottom)
            insets
        }
        address = EditText(this).apply {
            hint = "输入 HTTPS 网址"
            textSize = 16f
            setSingleLine()
            textDirection = View.TEXT_DIRECTION_LTR
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
            imeOptions = EditorInfo.IME_ACTION_GO
            isSaveEnabled = false
            setPadding(dp(14), 0, dp(14), 0)
            setBackgroundColor(Color.WHITE)
            setOnFocusChangeListener { _, focused ->
                if (focused) {
                    setText(Tabs.current?.view?.url.orEmpty())
                    selectAll()
                } else sync()
            }
            setOnEditorActionListener { _, _, _ ->
                val value = text.toString().trim()
                val url = if (value.contains("://")) value else "https://$value"
                if (runCatching { validateUrl(url) }.isFailure) message("仅支持有效的 HTTPS 网址")
                else {
                    hideKeyboard()
                    Tabs.current?.session?.loadUrl(url)
                }
                true
            }
        }
        progress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal)
        page = FrameLayout(this).apply { isFocusableInTouchMode = true; setBackgroundColor(Color.WHITE) }
        val bar = LinearLayout(this).apply { gravity = Gravity.CENTER }
        back = button("‹", "后退") { Tabs.current?.session?.goBack() }
        forward = button("›", "前进") { Tabs.current?.session?.goForward() }
        counter = button("标签", "标签页") { showTray() }
        bar.addView(button("面板", "返回面板") { finish() })
        bar.addView(back)
        bar.addView(forward)
        bar.addView(button("↻", "刷新") { Tabs.current?.session?.reload() })
        bar.addView(button("＋", "新标签页") { add() })
        bar.addView(counter)
        layout.addView(address, -1, dp(48))
        layout.addView(progress, -1, dp(3))
        layout.addView(page, LinearLayout.LayoutParams(-1, 0, 1f))
        layout.addView(bar, -1, dp(54))
        setContentView(layout)
        page.requestFocus()
        Tabs.all.forEach { bind(it) }
        val url = intent.getStringExtra("url").orEmpty()
        if (url.isNotEmpty() && savedInstanceState == null && Tabs.all.size < 12) add(url)
        else {
            Tabs.current?.let { show(it) } ?: add()
            if (url.isNotEmpty() && Tabs.all.size >= 12) message("已打开 12 个标签页，请先关闭一个")
        }
        onBackPressedDispatcher.addCallback(this) {
            when {
                address.hasFocus() && Tabs.current?.view?.url != null -> hideKeyboard()
                Tabs.current?.view?.canGoBack() == true -> Tabs.current?.session?.goBack()
                else -> finish()
            }
        }
    }

    private fun hideKeyboard() {
        page.requestFocus()
        getSystemService(InputMethodManager::class.java).hideSoftInputFromWindow(address.windowToken, 0)
    }

    private fun add(url: String = "", popup: Boolean = false): Tab? {
        if (Tabs.all.size >= 12) { message("请先关闭一个标签页"); return null }
        val tab = Tab(MutableContextWrapper(this))
        bind(tab)
        Tabs.all.add(tab)
        show(tab)
        if (url.isNotEmpty()) tab.session.loadUrl(validateUrl(url))
        else if (!popup) {
            address.requestFocus()
            address.post { getSystemService(InputMethodManager::class.java).showSoftInput(address, 0) }
        }
        return tab
    }

    private fun bind(tab: Tab) {
        tab.wrapper.baseContext = this
        val web = tab.view
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            setSupportMultipleWindows(true)
            javaScriptCanOpenWindowsAutomatically = false
            builtInZoomControls = true
            displayZoomControls = false
            useWideViewPort = true
            loadWithOverviewMode = true
            safeBrowsingEnabled = true
        }
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false)
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (request.url.scheme == "https" && request.url.userInfo == null) return false
                if (request.isForMainFrame) message("已阻止不安全的跳转")
                return true
            }

            override fun doUpdateVisitedHistory(view: WebView, url: String?, reload: Boolean) {
                if (tab == Tabs.current) sync()
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView, newProgress: Int) {
                if (tab == Tabs.current) sync()
            }
            override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                if (tab != Tabs.current || fileCallback != null) return false
                fileCallback = callback
                picker.launch(arrayOf("*/*"))
                return true
            }
            override fun onCreateWindow(view: WebView, dialog: Boolean, gesture: Boolean, result: Message): Boolean {
                if (!gesture || tab != Tabs.current) return false
                val next = add(popup = true) ?: return false
                (result.obj as WebView.WebViewTransport).webView = next.view
                result.sendToTarget()
                return true
            }
            override fun onCloseWindow(window: WebView) { close(tab) }
        }
    }

    private fun show(tab: Tab) {
        Tabs.current?.view?.onPause()
        Tabs.current = tab
        hideKeyboard()
        page.removeAllViews()
        page.addView(tab.view, -1, -1)
        tab.view.onResume()
        sync()
    }

    private fun sync() {
        val web = Tabs.current?.view ?: return
        if (!address.hasFocus()) {
            val uri = web.url?.let { Uri.parse(it) }
            address.setText(if (uri?.scheme == "https") uri.authority else "")
            address.setSelection(0)
        }
        progress.progress = web.progress
        progress.visibility = if (web.progress in 1..99) View.VISIBLE else View.INVISIBLE
        back.isEnabled = web.canGoBack()
        forward.isEnabled = web.canGoForward()
        for (item in listOf(back, forward)) item.alpha = if (item.isEnabled) 1f else 0.32f
        counter.text = "标签 ${Tabs.all.size}"
    }

    private fun showTray() {
        adapter.updateTabs(Tabs.all.map { it.state() }, null, Tabs.current?.id)
        val items = RecyclerView(this).also {
            it.layoutManager = LinearLayoutManager(this)
            it.adapter = adapter
        }
        tray = AlertDialog.Builder(this).setTitle("标签页").setView(items)
            .setPositiveButton("新标签页") { _, _ -> add() }
            .setNegativeButton("返回", null).show().also { dialog ->
                dialog.setOnDismissListener { items.adapter = null; tray = null }
            }
    }

    private fun close(tab: Tab) {
        if (!Tabs.all.remove(tab)) return
        if (tab == Tabs.current) {
            page.removeAllViews()
            Tabs.current = null
            Tabs.all.lastOrNull()?.let { show(it) }
        }
        tab.session.close()
        if (Tabs.all.isEmpty()) { tray?.dismiss(); finish() }
        else {
            sync()
            adapter.updateTabs(Tabs.all.map { it.state() }, null, Tabs.current?.id)
        }
    }

    override fun onTabSelected(tab: TabSessionState, source: String?) {
        tray?.dismiss()
        Tabs.all.firstOrNull { it.id == tab.id }?.let { show(it) }
    }
    override fun onTabClosed(tab: TabSessionState, source: String?) {
        Tabs.all.firstOrNull { it.id == tab.id }?.let { close(it) }
    }

    override fun onPause() {
        Tabs.current?.view?.onPause()
        CookieManager.getInstance().flush()
        super.onPause()
    }
    override fun onResume() { super.onResume(); Tabs.current?.view?.onResume() }
    override fun onDestroy() {
        tray?.dismiss()
        fileCallback?.onReceiveValue(null)
        page.removeAllViews()
        Tabs.all.forEach {
            it.view.webChromeClient = null
            it.view.webViewClient = WebViewClient()
            it.wrapper.baseContext = applicationContext
        }
        super.onDestroy()
    }
}
