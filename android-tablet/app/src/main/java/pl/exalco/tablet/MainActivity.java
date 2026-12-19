package pl.exalco.tablet;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * Aplikacja tabletowa Exalco - podgląd zamówień na obróbkę (tylko do odczytu, bez logowania).
 * Ładuje publiczną stronę /tablet z CRM; dostęp zabezpiecza klucz zaszyty w APK
 * (przekazywany we fragmencie URL, więc nie trafia do logów serwera).
 */
public class MainActivity extends Activity {

    private WebView webView;
    private LinearLayout errorView;
    private TextView errorText;
    private boolean pageFailed = false;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#EEF1F5"));

        webView = new WebView(this);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBuiltInZoomControls(false);
        settings.setSupportZoom(false);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                // Zostajemy wyłącznie na domenie CRM.
                Uri base = Uri.parse(BuildConfig.CRM_BASE_URL);
                String host = request.getUrl().getHost();
                return host == null || !host.equals(base.getHost());
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                pageFailed = false;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) {
                    pageFailed = true;
                    showError(getString(R.string.error_title));
                }
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (!pageFailed) {
                    errorView.setVisibility(View.GONE);
                    webView.setVisibility(View.VISIBLE);
                }
            }
        });

        root.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        errorView = new LinearLayout(this);
        errorView.setOrientation(LinearLayout.VERTICAL);
        errorView.setGravity(Gravity.CENTER);
        errorView.setVisibility(View.GONE);
        errorView.setPadding(48, 48, 48, 48);

        errorText = new TextView(this);
        errorText.setTextSize(22);
        errorText.setTextColor(Color.parseColor("#0F172A"));
        errorText.setGravity(Gravity.CENTER);
        errorView.addView(errorText);

        Button retry = new Button(this);
        retry.setText(R.string.error_retry);
        retry.setOnClickListener(v -> loadApp());
        LinearLayout.LayoutParams retryParams = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        retryParams.topMargin = 32;
        errorView.addView(retry, retryParams);

        root.addView(errorView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        setContentView(root);
        loadApp();
    }

    private void showError(String message) {
        errorText.setText(message);
        errorView.setVisibility(View.VISIBLE);
        webView.setVisibility(View.INVISIBLE);
    }

    private void loadApp() {
        if (BuildConfig.TABLET_ACCESS_TOKEN.isEmpty()) {
            showError(getString(R.string.error_missing_token));
            return;
        }
        pageFailed = false;
        errorView.setVisibility(View.GONE);
        webView.setVisibility(View.VISIBLE);
        String base = BuildConfig.CRM_BASE_URL;
        if (base.endsWith("/")) {
            base = base.substring(0, base.length() - 1);
        }
        // Klucz we fragmencie (#token=...) - nie jest wysyłany do serwera.
        webView.loadUrl(base + "/tablet#token=" + Uri.encode(BuildConfig.TABLET_ACCESS_TOKEN));
    }

    @Override
    public void onBackPressed() {
        // Aplikacja ma jeden ekran - Wstecz nie przechodzi po historii przeglądarki.
        moveTaskToBack(true);
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }
}
