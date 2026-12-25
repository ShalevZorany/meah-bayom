package il.meahbayom.game;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.Window;
import android.view.WindowInsetsController;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

public class MainActivity extends Activity {
    private static final String APP_HOST = "meah-bayom.connection-lab-il.workers.dev";
    private static final String APP_URL = "https://" + APP_HOST + "/?android=1&native=1";

    private FrameLayout root;
    private WebView webView;
    private LinearLayout splashOverlay;
    private LinearLayout errorOverlay;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private boolean pageReady = false;
    private boolean loadFailed = false;
    private boolean isDarkTheme = false;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        isDarkTheme = (getResources().getConfiguration().uiMode
                & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;

        root = new FrameLayout(this);
        root.setLayoutDirection(View.LAYOUT_DIRECTION_RTL);
        int bgColor = isDarkTheme ? Color.parseColor("#111822") : Color.parseColor("#FAF8F3");
        root.setBackgroundColor(bgColor);

        // Apply system bar, display cutout, and IME insets on the ROOT container.
        // Setting padding directly on WebView does NOT offset web content on Android 15/16 edge-to-edge.
        root.setOnApplyWindowInsetsListener((v, insets) -> {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                android.graphics.Insets sys = insets.getInsets(
                        android.view.WindowInsets.Type.systemBars()
                                | android.view.WindowInsets.Type.displayCutout()
                                | android.view.WindowInsets.Type.ime()
                );
                v.setPadding(sys.left, sys.top, sys.right, sys.bottom);
                return android.view.WindowInsets.CONSUMED;
            } else {
                v.setPadding(
                        insets.getSystemWindowInsetLeft(),
                        insets.getSystemWindowInsetTop(),
                        insets.getSystemWindowInsetRight(),
                        insets.getSystemWindowInsetBottom()
                );
                return insets.consumeSystemWindowInsets();
            }
        });

        // Native WebView configured for app-like feel (no browser chrome, no bounce)
        webView = new WebView(this);
        webView.setBackgroundColor(bgColor);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);
        webView.setLongClickable(false);
        webView.setHapticFeedbackEnabled(true);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setTextZoom(100);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setUserAgentString(settings.getUserAgentString() + " MeahBaYomAndroid/1.0.3");

        // Persistent cookies for logged-in sessions
        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(webView, true);

        // Native JS bridge for haptics, live theme sync, native share, clipboard & OTA reload
        webView.addJavascriptInterface(new NativeBridge(), "MeahAndroid");

        webView.setWebChromeClient(new WebChromeClient());
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase();
                String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase();

                if ("https".equals(scheme) && APP_HOST.equals(host)) {
                    return false;
                }
                // External links (App Store, WhatsApp, email, Google, etc.) open natively
                try {
                    Intent intent = new Intent(Intent.ACTION_VIEW, uri);
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(intent);
                } catch (Exception ignored) {
                    Toast.makeText(MainActivity.this, "לא ניתן לפתוח את הקישור", Toast.LENGTH_SHORT).show();
                }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (!loadFailed) {
                    pageReady = true;
                    hideSplash();
                    errorOverlay.setVisibility(View.GONE);
                    CookieManager.getInstance().flush();
                }
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                super.onReceivedError(view, request, error);
                if (request.isForMainFrame()) {
                    loadFailed = true;
                    hideSplash();
                    errorOverlay.setVisibility(View.VISIBLE);
                }
            }
        });

        root.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        ));

        splashOverlay = buildSplashOverlay(bgColor);
        root.addView(splashOverlay, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        ));

        errorOverlay = buildErrorOverlay(bgColor);
        errorOverlay.setVisibility(View.GONE);
        root.addView(errorOverlay, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        ));

        setContentView(root);
        root.requestApplyInsets();
        applySystemBars(isDarkTheme);

        // Safety fallback so splash never gets stuck on slow networks
        mainHandler.postDelayed(() -> {
            if (!pageReady && !loadFailed) {
                hideSplash();
            }
        }, 8000);

        webView.loadUrl(APP_URL);
    }

    private LinearLayout buildSplashOverlay(int bgColor) {
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setGravity(Gravity.CENTER);
        layout.setBackgroundColor(bgColor);

        TextView title = new TextView(this);
        title.setText("מאה ביום");
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 30);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setTextColor(Color.parseColor("#0E6BA8"));
        title.setPadding(0, 0, 0, dp(20));

        ProgressBar spinner = new ProgressBar(this);
        LinearLayout.LayoutParams sp = new LinearLayout.LayoutParams(dp(36), dp(36));
        layout.addView(title);
        layout.addView(spinner, sp);
        return layout;
    }

    private LinearLayout buildErrorOverlay(int bgColor) {
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setGravity(Gravity.CENTER);
        layout.setBackgroundColor(bgColor);
        int pad = dp(28);
        layout.setPadding(pad, pad, pad, pad);

        TextView heading = new TextView(this);
        heading.setText("אין חיבור לאינטרנט");
        heading.setTextSize(TypedValue.COMPLEX_UNIT_SP, 22);
        heading.setTypeface(Typeface.DEFAULT_BOLD);
        heading.setTextColor(isDarkTheme ? Color.WHITE : Color.parseColor("#182230"));
        heading.setGravity(Gravity.CENTER);

        TextView body = new TextView(this);
        body.setText("בדקו את החיבור לרשת ונסו לטעון את המשחק שוב.");
        body.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        body.setTextColor(isDarkTheme ? Color.parseColor("#94A3B8") : Color.parseColor("#526071"));
        body.setGravity(Gravity.CENTER);
        body.setPadding(0, dp(10), 0, dp(22));

        Button retry = new Button(this);
        retry.setText("נסו שוב");
        retry.setAllCaps(false);
        retry.setTextColor(Color.WHITE);
        retry.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        retry.setTypeface(Typeface.DEFAULT_BOLD);
        GradientDrawable btnBg = new GradientDrawable();
        btnBg.setColor(Color.parseColor("#0E6BA8"));
        btnBg.setCornerRadius(dp(14));
        retry.setBackground(btnBg);
        retry.setPadding(dp(28), dp(12), dp(28), dp(12));
        retry.setOnClickListener(v -> {
            v.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);
            loadFailed = false;
            errorOverlay.setVisibility(View.GONE);
            splashOverlay.setAlpha(1f);
            splashOverlay.setVisibility(View.VISIBLE);
            webView.clearCache(true);
            webView.loadUrl(APP_URL);
        });

        layout.addView(heading);
        layout.addView(body);
        layout.addView(retry);
        return layout;
    }

    private void hideSplash() {
        if (splashOverlay.getVisibility() != View.VISIBLE) return;
        splashOverlay.animate()
                .alpha(0f)
                .setDuration(220)
                .withEndAction(() -> splashOverlay.setVisibility(View.GONE))
                .start();
    }

    private void applySystemBars(boolean dark) {
        Window window = getWindow();
        int barColor = dark ? Color.parseColor("#111822") : Color.parseColor("#FAF8F3");
        window.setStatusBarColor(barColor);
        window.setNavigationBarColor(barColor);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowInsetsController ctrl = window.getInsetsController();
            if (ctrl != null) {
                int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                ctrl.setSystemBarsAppearance(dark ? 0 : mask, mask);
            }
        } else {
            View decor = window.getDecorView();
            int flags = decor.getSystemUiVisibility();
            if (dark) {
                flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    flags &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                }
            } else {
                flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                }
            }
            decor.setSystemUiVisibility(flags);
        }
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.onResume();
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        CookieManager.getInstance().flush();
        if (webView != null) {
            webView.onPause();
        }
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    public class NativeBridge {
        @JavascriptInterface
        public void haptic(String type) {
            mainHandler.post(() -> {
                if (webView == null) return;
                int effect = HapticFeedbackConstants.VIRTUAL_KEY;
                if ("error".equals(type) || "medium".equals(type)) {
                    effect = HapticFeedbackConstants.LONG_PRESS;
                } else if ("success".equals(type) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    effect = HapticFeedbackConstants.CONFIRM;
                }
                webView.performHapticFeedback(effect);
            });
        }

        @JavascriptInterface
        public void setTheme(boolean dark) {
            mainHandler.post(() -> {
                isDarkTheme = dark;
                int bg = dark ? Color.parseColor("#111822") : Color.parseColor("#FAF8F3");
                if (root != null) root.setBackgroundColor(bg);
                if (webView != null) webView.setBackgroundColor(bg);
                applySystemBars(dark);
            });
        }

        @JavascriptInterface
        public void share(String title, String text, String url) {
            mainHandler.post(() -> {
                try {
                    StringBuilder body = new StringBuilder();
                    if (text != null && !text.isEmpty()) body.append(text);
                    if (url != null && !url.isEmpty()) {
                        if (body.length() > 0) body.append("\n");
                        body.append(url);
                    }
                    Intent sendIntent = new Intent(Intent.ACTION_SEND);
                    sendIntent.setType("text/plain");
                    if (title != null && !title.isEmpty()) {
                        sendIntent.putExtra(Intent.EXTRA_SUBJECT, title);
                    }
                    sendIntent.putExtra(Intent.EXTRA_TEXT, body.toString());
                    startActivity(Intent.createChooser(sendIntent, title == null ? "שיתוף" : title));
                } catch (Exception ignored) {
                }
            });
        }

        @JavascriptInterface
        public void copyText(String text) {
            mainHandler.post(() -> {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm != null && text != null) {
                    cm.setPrimaryClip(ClipData.newPlainText("מאה ביום", text));
                }
            });
        }

        @JavascriptInterface
        public void reload() {
            mainHandler.post(() -> {
                if (webView == null) return;
                loadFailed = false;
                errorOverlay.setVisibility(View.GONE);
                webView.clearCache(true);
                webView.loadUrl(APP_URL);
            });
        }

        @JavascriptInterface
        public String getVersion() {
            return "{\"name\":\"1.0.3\",\"code\":4,\"shell\":\"native-webview\"}";
        }
    }
}
