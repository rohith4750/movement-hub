package com.movementhub.tv;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.ConnectivityManager;
import android.net.NetworkInfo;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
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
 * Movement Hub Android TV / Fire TV Stick Kiosk Wrapper.
 * - Opens https://www.movementhub.site/tv fullscreen in landscape
 * - Keeps screen permanently awake (FLAG_KEEP_SCREEN_ON)
 * - Auto-enables chime/voice playback without requiring a tap
 * - Auto-retries every 10s if clinic Wi-Fi drops
 * - TV remote: Left/Right switches board views, Menu or long-press Back opens Settings
 */
public class MainActivity extends Activity {

    private static final String PREFS_NAME = "movement_hub_tv_prefs";
    private static final String KEY_BOARD_URL = "board_url";
    private static final String DEFAULT_BASE = "https://www.movementhub.site";
    private static final String DEFAULT_URL = DEFAULT_BASE + "/tv";
    private static final long RETRY_DELAY_MS = 10_000L;

    private WebView webView;
    private LinearLayout errorOverlay;
    private TextView errorDetailText;
    private SharedPreferences prefs;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private boolean hasMainFrameError = false;
    private long lastBackPressMs = 0L;

    private final Runnable retryRunnable = new Runnable() {
        @Override
        public void run() {
            if (hasMainFrameError && webView != null) {
                loadBoard();
            }
        }
    };

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Keep TV display permanently awake
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        hideSystemUI();

        prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#061224"));

        // ── Fullscreen WebView ──
        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#061224"));
        webView.setFocusable(true);
        webView.setFocusableInTouchMode(true);
        webView.setScrollBarStyle(View.SCROLLBARS_INSIDE_OVERLAY);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        settings.setUserAgentString(settings.getUserAgentString() + " MovementHubTV/1.2");

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage consoleMessage) {
                return true;
            }
        });

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (!hasMainFrameError) {
                    errorOverlay.setVisibility(View.GONE);
                    webView.setVisibility(View.VISIBLE);
                    handler.removeCallbacks(retryRunnable);
                }
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                super.onReceivedError(view, request, error);
                if (request != null && request.isForMainFrame()) {
                    String desc = error != null && error.getDescription() != null
                            ? error.getDescription().toString()
                            : "Unable to reach clinic server";
                    showErrorState(desc);
                }
            }

            @SuppressWarnings("deprecation")
            @Override
            public void onReceivedError(WebView view, int errorCode, String description, String failingUrl) {
                super.onReceivedError(view, errorCode, description, failingUrl);
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
                    showErrorState(description != null ? description : "Connection failed");
                }
            }
        });

        root.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        // ── Native Offline / Retry Overlay (Matches Navy + Gold Brand) ──
        errorOverlay = buildErrorOverlay();
        errorOverlay.setVisibility(View.GONE);
        root.addView(errorOverlay, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        setContentView(root);
        loadBoard();
    }

    private LinearLayout buildErrorOverlay() {
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setGravity(Gravity.CENTER);
        layout.setBackgroundColor(Color.parseColor("#061224"));
        layout.setPadding(64, 48, 64, 48);

        TextView badge = new TextView(this);
        badge.setText("MOVEMENT HUB TV");
        badge.setTextColor(Color.parseColor("#E5C67F"));
        badge.setTextSize(14f);
        badge.setTypeface(null, Typeface.BOLD);
        badge.setGravity(Gravity.CENTER);
        layout.addView(badge);

        TextView title = new TextView(this);
        title.setText("Waiting for clinic display connection…");
        title.setTextColor(Color.WHITE);
        title.setTextSize(26f);
        title.setTypeface(null, Typeface.BOLD);
        title.setGravity(Gravity.CENTER);
        title.setPadding(0, 16, 0, 12);
        layout.addView(title);

        errorDetailText = new TextView(this);
        errorDetailText.setText("Retrying automatically every 10 seconds");
        errorDetailText.setTextColor(Color.parseColor("#94A3B8"));
        errorDetailText.setTextSize(15f);
        errorDetailText.setGravity(Gravity.CENTER);
        errorDetailText.setPadding(0, 0, 0, 32);
        layout.addView(errorDetailText);

        LinearLayout buttons = new LinearLayout(this);
        buttons.setOrientation(LinearLayout.HORIZONTAL);
        buttons.setGravity(Gravity.CENTER);

        Button retryBtn = new Button(this);
        retryBtn.setText("Retry Now");
        retryBtn.setTextColor(Color.parseColor("#071A33"));
        retryBtn.setBackgroundColor(Color.parseColor("#C9A14A"));
        retryBtn.setPadding(36, 16, 36, 16);
        retryBtn.setOnClickListener(v -> loadBoard());
        buttons.addView(retryBtn);

        View spacer = new View(this);
        buttons.addView(spacer, new LinearLayout.LayoutParams(24, 1));

        Button settingsBtn = new Button(this);
        settingsBtn.setText("Change URL / Settings");
        settingsBtn.setTextColor(Color.WHITE);
        settingsBtn.setBackgroundColor(Color.parseColor("#173B69"));
        settingsBtn.setPadding(36, 16, 36, 16);
        settingsBtn.setOnClickListener(v -> showSettingsDialog());
        buttons.addView(settingsBtn);

        layout.addView(buttons);
        return layout;
    }

    private void showErrorState(String detail) {
        hasMainFrameError = true;
        String currentUrl = getBoardUrl();
        String networkNote = isNetworkAvailable() ? "" : " (No Wi-Fi / Internet detected)";
        errorDetailText.setText(detail + networkNote + "\nURL: " + currentUrl + "\nAuto-retrying in 10s…");
        webView.setVisibility(View.GONE);
        errorOverlay.setVisibility(View.VISIBLE);
        handler.removeCallbacks(retryRunnable);
        handler.postDelayed(retryRunnable, RETRY_DELAY_MS);
    }

    private String getBoardUrl() {
        return prefs.getString(KEY_BOARD_URL, DEFAULT_URL);
    }

    private void loadBoard() {
        hasMainFrameError = false;
        handler.removeCallbacks(retryRunnable);
        String url = getBoardUrl();
        webView.loadUrl(url);
    }

    private boolean isNetworkAvailable() {
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (cm == null) return false;
            @SuppressWarnings("deprecation")
            NetworkInfo info = cm.getActiveNetworkInfo();
            return info != null && info.isConnected();
        } catch (Exception e) {
            return true;
        }
    }

    private void hideSystemUI() {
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
    }

    private void showSettingsDialog() {
        final String[] options = new String[]{
                "Waiting Room — Doctors & Slots (/tv)",
                "Waiting Room — Auto-Rotate (/tv?rotate=1)",
                "Waiting Room — Queue Board (/tv?view=queue)",
                "Back-Office Staff Wall (/tv/staff)",
                "Reload Board Now",
                "Clear Cache & Reload",
                "Enter Custom Server URL…",
                "Reset to Default (movementhub.site/tv)"
        };

        new AlertDialog.Builder(this)
                .setTitle("Movement Hub TV Settings")
                .setItems(options, (dialog, which) -> {
                    switch (which) {
                        case 0:
                            saveAndLoad(DEFAULT_BASE + "/tv");
                            break;
                        case 1:
                            saveAndLoad(DEFAULT_BASE + "/tv?rotate=1");
                            break;
                        case 2:
                            saveAndLoad(DEFAULT_BASE + "/tv?view=queue");
                            break;
                        case 3:
                            saveAndLoad(DEFAULT_BASE + "/tv/staff");
                            break;
                        case 4:
                            loadBoard();
                            break;
                        case 5:
                            webView.clearCache(true);
                            loadBoard();
                            Toast.makeText(this, "Cache cleared & reloading", Toast.LENGTH_SHORT).show();
                            break;
                        case 6:
                            promptCustomUrl();
                            break;
                        case 7:
                            saveAndLoad(DEFAULT_URL);
                            break;
                    }
                })
                .setNegativeButton("Close", null)
                .show();
    }

    private void promptCustomUrl() {
        final EditText input = new EditText(this);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        input.setText(getBoardUrl());
        input.setSelection(input.getText().length());
        input.setPadding(32, 24, 32, 24);

        new AlertDialog.Builder(this)
                .setTitle("Custom TV Board URL")
                .setMessage("Example: http://192.168.1.50:3000/tv")
                .setView(input)
                .setPositiveButton("Save & Open", (d, w) -> {
                    String entered = input.getText().toString().trim();
                    if (!entered.isEmpty()) {
                        if (!entered.startsWith("http://") && !entered.startsWith("https://")) {
                            entered = "https://" + entered;
                        }
                        saveAndLoad(entered);
                    }
                })
                .setNegativeButton("Cancel", null)
                .show();
    }

    private void saveAndLoad(String url) {
        prefs.edit().putString(KEY_BOARD_URL, url).apply();
        loadBoard();
    }

    private void sendKeyToWeb(String key) {
        if (webView != null) {
            webView.evaluateJavascript(
                    "window.dispatchEvent(new KeyboardEvent('keydown',{key:'" + key + "'}));",
                    null
            );
        }
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_MENU) {
            showSettingsDialog();
            return true;
        }
        if (keyCode == KeyEvent.KEYCODE_DPAD_RIGHT && errorOverlay.getVisibility() != View.VISIBLE) {
            sendKeyToWeb("ArrowRight");
            return true;
        }
        if (keyCode == KeyEvent.KEYCODE_DPAD_LEFT && errorOverlay.getVisibility() != View.VISIBLE) {
            sendKeyToWeb("ArrowLeft");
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
        hideSystemUI();
        if (webView != null) webView.onResume();
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (webView != null) webView.onPause();
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
