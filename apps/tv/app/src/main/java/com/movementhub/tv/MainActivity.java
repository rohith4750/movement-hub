package com.movementhub.tv;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.os.Build;
import android.os.Bundle;
import android.text.InputType;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

/**
 * Movement Hub TV Kiosk v1.3.0
 * - Crash-safe startup (hideSystemUI runs AFTER setContentView inside view.post + try/catch)
 * - Ships with built-in 4-scene TV board (file:///android_asset/board/index.html):
 *   1. Doctors & All Daily Slots
 *   2. Queue + Guided Stretch + Real Scannable QR
 *   3. Guided Stretch & Breathing Studio (with live circular timer & 4-4-4-4 pacer)
 *   4. Ambient Clinic Lounge (live clock, Open-Meteo weather, hours, quotes & QR)
 * - Zero dependency on Next.js/Tailwind v4 compatibility on old Smart TV WebViews!
 * - Optional switch to live web /tv or /tv/staff via Menu or double-press Back.
 */
public class MainActivity extends Activity {

    private static final String PREFS_NAME = "movement_hub_tv_prefs";
    private static final String KEY_MODE_URL = "mode_url";
    private static final String KEY_API_URL = "api_url";
    private static final String BUILTIN_BOARD_URL = "file:///android_asset/board/index.html";
    private static final String DEFAULT_API_URL = "https://www.movementhub.site/api/v1/tv/board";
    private static final String LIVE_WEB_TV_URL = "https://www.movementhub.site/tv";
    private static final String LIVE_STAFF_WALL_URL = "https://www.movementhub.site/tv/staff";

    private FrameLayout root;
    private WebView webView;
    private LinearLayout fallbackView;
    private TextView fallbackMsg;
    private SharedPreferences prefs;
    private long lastBackPressMs = 0L;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        try {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        } catch (Throwable ignored) {}

        prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);

        root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#050F20"));

        // Safe fallback view shown only if WebView fails to initialize on a device
        fallbackView = buildFallbackView();
        fallbackView.setVisibility(View.GONE);

        try {
            webView = new WebView(this);
            webView.setBackgroundColor(Color.parseColor("#050F20"));
            webView.setFocusable(true);
            webView.setFocusableInTouchMode(true);
            webView.setOverScrollMode(View.OVER_SCROLL_NEVER);

            WebSettings s = webView.getSettings();
            s.setJavaScriptEnabled(true);
            s.setDomStorageEnabled(true);
            s.setDatabaseEnabled(true);
            s.setAllowFileAccess(true);
            s.setAllowContentAccess(true);
            s.setAllowFileAccessFromFileURLs(true);
            s.setAllowUniversalAccessFromFileURLs(true);
            s.setLoadWithOverviewMode(true);
            s.setUseWideViewPort(true);
            s.setSupportZoom(false);
            s.setBuiltInZoomControls(false);
            s.setDisplayZoomControls(false);
            s.setMediaPlaybackRequiresUserGesture(false);
            s.setCacheMode(WebSettings.LOAD_DEFAULT);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
            }
            s.setUserAgentString(s.getUserAgentString() + " MovementHubTV/1.3");

            webView.setWebChromeClient(new WebChromeClient() {
                @Override
                public boolean onConsoleMessage(ConsoleMessage cm) {
                    return true;
                }
            });

            webView.setWebViewClient(new WebViewClient() {
                @Override
                public void onPageFinished(WebView view, String url) {
                    super.onPageFinished(view, url);
                    // Inject custom API URL into built-in board if user configured one
                    if (url != null && url.startsWith("file:///android_asset/board/")) {
                        String api = prefs.getString(KEY_API_URL, DEFAULT_API_URL);
                        String safe = api.replace("'", "");
                        view.evaluateJavascript(
                                "try{localStorage.setItem('mh_tv_api_url','" + safe + "');}catch(e){}",
                                null
                        );
                    }
                    fallbackView.setVisibility(View.GONE);
                }

                @Override
                public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                    super.onReceivedError(view, request, error);
                    // Only show native fallback if a remote web page fails (built-in board handles offline itself)
                    if (request != null && request.isForMainFrame()
                            && request.getUrl() != null
                            && !"file".equals(request.getUrl().getScheme())) {
                        String msg = error != null && error.getDescription() != null
                                ? error.getDescription().toString()
                                : "Unable to load remote page";
                        showFallback("Remote TV page failed: " + msg);
                    }
                }
            });

            root.addView(webView, new FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
            ));
        } catch (Throwable t) {
            showFallback("WebView failed to start on this TV: " + t.getMessage());
        }

        root.addView(fallbackView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        // IMPORTANT: setContentView MUST happen BEFORE hideSystemUI() on Android 11+ (API 30-36)
        setContentView(root);

        root.post(this::hideSystemUI);

        if (webView != null) {
            loadCurrentMode();
        }
    }

    private LinearLayout buildFallbackView() {
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setGravity(Gravity.CENTER);
        layout.setBackgroundColor(Color.parseColor("#050F20"));
        layout.setPadding(64, 48, 64, 48);

        TextView tag = new TextView(this);
        tag.setText("MOVEMENT HUB TV");
        tag.setTextColor(Color.parseColor("#E5C67F"));
        tag.setTextSize(14f);
        tag.setTypeface(null, Typeface.BOLD);
        layout.addView(tag);

        fallbackMsg = new TextView(this);
        fallbackMsg.setText("Unable to load display.");
        fallbackMsg.setTextColor(Color.WHITE);
        fallbackMsg.setTextSize(18f);
        fallbackMsg.setGravity(Gravity.CENTER);
        fallbackMsg.setPadding(0, 16, 0, 28);
        layout.addView(fallbackMsg);

        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setGravity(Gravity.CENTER);

        Button builtinBtn = new Button(this);
        builtinBtn.setText("Open Built-In TV Board");
        builtinBtn.setBackgroundColor(Color.parseColor("#C9A14A"));
        builtinBtn.setTextColor(Color.parseColor("#071A33"));
        builtinBtn.setPadding(32, 16, 32, 16);
        builtinBtn.setOnClickListener(v -> {
            prefs.edit().putString(KEY_MODE_URL, BUILTIN_BOARD_URL).apply();
            loadCurrentMode();
        });
        row.addView(builtinBtn);

        View sp = new View(this);
        row.addView(sp, new LinearLayout.LayoutParams(20, 1));

        Button settingsBtn = new Button(this);
        settingsBtn.setText("Settings");
        settingsBtn.setBackgroundColor(Color.parseColor("#173B69"));
        settingsBtn.setTextColor(Color.WHITE);
        settingsBtn.setPadding(32, 16, 32, 16);
        settingsBtn.setOnClickListener(v -> showSettingsDialog());
        row.addView(settingsBtn);

        layout.addView(row);
        return layout;
    }

    private void showFallback(String message) {
        if (fallbackMsg != null) fallbackMsg.setText(message);
        if (fallbackView != null) fallbackView.setVisibility(View.VISIBLE);
    }

    private void loadCurrentMode() {
        if (webView == null) return;
        String url = prefs.getString(KEY_MODE_URL, BUILTIN_BOARD_URL);
        if (fallbackView != null) fallbackView.setVisibility(View.GONE);
        webView.loadUrl(url);
    }

    private void hideSystemUI() {
        try {
            if (getWindow() == null || getWindow().getDecorView() == null) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                getWindow().setDecorFitsSystemWindows(false);
                WindowInsetsController controller = getWindow().getInsetsController();
                if (controller != null) {
                    controller.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                    controller.setSystemBarsBehavior(
                            WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                    );
                }
            } else {
                @SuppressWarnings("deprecation")
                View decor = getWindow().getDecorView();
                //noinspection deprecation
                decor.setSystemUiVisibility(
                        View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                                | View.SYSTEM_UI_FLAG_FULLSCREEN
                                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                );
            }
        } catch (Throwable ignored) {
            // Never crash on quirky TV system bars
        }
    }

    private void showSettingsDialog() {
        final String[] options = new String[]{
                "Built-In Clinic TV Board (Recommended · 4 Scenes)",
                "Web Live TV Board (movementhub.site/tv)",
                "Back-Office Staff Wall (/tv/staff)",
                "Reload Now",
                "Clear Cache & Reload",
                "Set Custom API Server URL…",
                "Reset to Defaults"
        };

        new AlertDialog.Builder(this)
                .setTitle("Movement Hub TV Settings")
                .setItems(options, (dialog, which) -> {
                    switch (which) {
                        case 0:
                            prefs.edit().putString(KEY_MODE_URL, BUILTIN_BOARD_URL).apply();
                            loadCurrentMode();
                            break;
                        case 1:
                            prefs.edit().putString(KEY_MODE_URL, LIVE_WEB_TV_URL).apply();
                            loadCurrentMode();
                            break;
                        case 2:
                            prefs.edit().putString(KEY_MODE_URL, LIVE_STAFF_WALL_URL).apply();
                            loadCurrentMode();
                            break;
                        case 3:
                            loadCurrentMode();
                            break;
                        case 4:
                            if (webView != null) webView.clearCache(true);
                            loadCurrentMode();
                            Toast.makeText(this, "Cache cleared", Toast.LENGTH_SHORT).show();
                            break;
                        case 5:
                            promptApiUrl();
                            break;
                        case 6:
                            prefs.edit()
                                    .putString(KEY_MODE_URL, BUILTIN_BOARD_URL)
                                    .putString(KEY_API_URL, DEFAULT_API_URL)
                                    .apply();
                            loadCurrentMode();
                            break;
                    }
                })
                .setNegativeButton("Close", null)
                .show();
    }

    private void promptApiUrl() {
        final EditText input = new EditText(this);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        input.setText(prefs.getString(KEY_API_URL, DEFAULT_API_URL));
        input.setSelection(input.getText().length());
        input.setPadding(32, 24, 32, 24);

        new AlertDialog.Builder(this)
                .setTitle("TV Board API URL")
                .setMessage("Example: http://192.168.1.50:3000/api/v1/tv/board")
                .setView(input)
                .setPositiveButton("Save & Reload", (d, w) -> {
                    String entered = input.getText().toString().trim();
                    if (!entered.isEmpty()) {
                        prefs.edit()
                                .putString(KEY_API_URL, entered)
                                .putString(KEY_MODE_URL, BUILTIN_BOARD_URL)
                                .apply();
                        loadCurrentMode();
                    }
                })
                .setNegativeButton("Cancel", null)
                .show();
    }

    private void sendKey(String key) {
        if (webView != null) {
            try {
                webView.evaluateJavascript(
                        "window.dispatchEvent(new KeyboardEvent('keydown',{key:'" + key + "'}));",
                        null
                );
            } catch (Throwable ignored) {}
        }
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_MENU) {
            showSettingsDialog();
            return true;
        }
        if (keyCode == KeyEvent.KEYCODE_DPAD_RIGHT) {
            sendKey("ArrowRight");
            return true;
        }
        if (keyCode == KeyEvent.KEYCODE_DPAD_LEFT) {
            sendKey("ArrowLeft");
            return true;
        }
        if (keyCode == KeyEvent.KEYCODE_DPAD_CENTER || keyCode == KeyEvent.KEYCODE_ENTER) {
            sendKey("Enter");
            return true;
        }
        if (keyCode == KeyEvent.KEYCODE_BACK) {
            long now = System.currentTimeMillis();
            if (now - lastBackPressMs < 1500) {
                showSettingsDialog();
                return true;
            }
            lastBackPressMs = now;
            Toast.makeText(this, "Press Back again for TV Settings", Toast.LENGTH_SHORT).show();
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemUI();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (root != null) root.post(this::hideSystemUI);
        if (webView != null) webView.onResume();
    }

    @Override
    protected void onPause() {
        if (webView != null) webView.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            try { webView.destroy(); } catch (Throwable ignored) {}
            webView = null;
        }
        super.onDestroy();
    }
}
