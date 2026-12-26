package cn.cloudfox.support;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

public class MainActivity extends Activity {
    private static final int FILE_PICKER = 7;
    private static final int MEDIA_PERMISSION = 8;
    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private PermissionRequest pendingPermission;
    private SharedPreferences prefs;
    private int teal = 0xff328f86;

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        getWindow().setStatusBarColor(0xfff4f7f7);
        getWindow().setNavigationBarColor(0xfff4f7f7);
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        prefs = getSharedPreferences("cloudfox", MODE_PRIVATE);
        String address = prefs.getString("server", "");
        if (address.isEmpty()) showAddressForm(); else openApp(address);
    }

    private void showAddressForm() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(dp(28), dp(34), dp(28), dp(26));
        root.setBackgroundColor(0xfff4f7f7);
        TextView title = new TextView(this);
        title.setText("云杉客服"); title.setTextSize(28); title.setTextColor(0xff183b3b); title.setGravity(Gravity.CENTER);
        TextView intro = new TextView(this);
        intro.setText("连接你的客服服务器后即可使用。请输入已部署的网站地址。"); intro.setTextSize(15); intro.setTextColor(0xff687b7e); intro.setGravity(Gravity.CENTER); intro.setPadding(0, dp(12), 0, dp(22));
        EditText input = new EditText(this);
        input.setSingleLine(true); input.setTextSize(15); input.setHint("https://support.example.com"); input.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_VARIATION_URI);
        input.setText(prefs.getString("server", ""));
        Button connect = new Button(this); connect.setText("连接客服"); connect.setTextColor(0xffffffff); connect.setBackgroundTintList(android.content.res.ColorStateList.valueOf(teal));
        TextView note = new TextView(this); note.setText("语音和视频通话需要 HTTPS 网站地址，并允许使用麦克风和摄像头。"); note.setTextSize(12); note.setTextColor(0xff849294); note.setPadding(dp(4), dp(16), dp(4), 0);
        root.addView(title, new LinearLayout.LayoutParams(-1, dp(48)));
        root.addView(intro, new LinearLayout.LayoutParams(-1, -2));
        root.addView(input, new LinearLayout.LayoutParams(-1, dp(56)));
        LinearLayout.LayoutParams buttonLp = new LinearLayout.LayoutParams(-1, dp(52)); buttonLp.topMargin = dp(12); root.addView(connect, buttonLp);
        root.addView(note, new LinearLayout.LayoutParams(-1, -2));
        setContentView(root);
        connect.setOnClickListener(v -> {
            String url = input.getText().toString().trim();
            if (!url.startsWith("https://") && !url.startsWith("http://")) url = "https://" + url;
            if (url.length() < 12 || !url.contains(".")) { input.setError("请输入有效的网站地址"); return; }
            prefs.edit().putString("server", url.replaceAll("/+$", "")).apply();
            openApp(prefs.getString("server", url));
        });
    }

    private void openApp(String address) {
        LinearLayout shell = new LinearLayout(this); shell.setOrientation(LinearLayout.VERTICAL); shell.setBackgroundColor(0xfff4f7f7);
        LinearLayout bar = new LinearLayout(this); bar.setGravity(Gravity.CENTER_VERTICAL); bar.setPadding(dp(14), 0, dp(8), 0); bar.setBackgroundColor(0xfff4f7f7);
        TextView brand = new TextView(this); brand.setText("云杉客服"); brand.setTextSize(17); brand.setTextColor(0xff183b3b); brand.setTypeface(null, 1);
        Button settings = new Button(this); settings.setText("服务器"); settings.setTextSize(12); settings.setOnClickListener(v -> changeAddress());
        bar.addView(brand, new LinearLayout.LayoutParams(0, dp(48), 1)); bar.addView(settings, new LinearLayout.LayoutParams(-2, dp(44)));
        web = new WebView(this); web.setBackgroundColor(0xfff4f7f7);
        web.getSettings().setJavaScriptEnabled(true); web.getSettings().setDomStorageEnabled(true); web.getSettings().setMediaPlaybackRequiresUserGesture(false); web.getSettings().setAllowFileAccess(false);
        web.setWebViewClient(new WebViewClient() { @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) { return !request.getUrl().getScheme().equals("https") && !request.getUrl().getScheme().equals("http"); } });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(PermissionRequest request) {
                runOnUiThread(() -> {
                    boolean mic = false, camera = false;
                    for (String r : request.getResources()) { if (r.equals(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) mic = true; if (r.equals(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) camera = true; }
                    boolean needsMic = mic && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED;
                    boolean needsCamera = camera && checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED;
                    if (needsMic || needsCamera) { pendingPermission = request; java.util.ArrayList<String> permissions = new java.util.ArrayList<>(); if (needsMic) permissions.add(Manifest.permission.RECORD_AUDIO); if (needsCamera) permissions.add(Manifest.permission.CAMERA); requestPermissions(permissions.toArray(new String[0]), MEDIA_PERMISSION); }
                    else request.grant(request.getResources());
                });
            }
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null); fileCallback = callback;
                Intent intent = params.createIntent();
                try { startActivityForResult(intent, FILE_PICKER); } catch (Exception e) { fileCallback = null; callback.onReceiveValue(null); return false; }
                return true;
            }
        });
        shell.addView(bar, new LinearLayout.LayoutParams(-1, dp(50))); shell.addView(web, new LinearLayout.LayoutParams(-1, 0, 1)); setContentView(shell);
        web.loadUrl(address);
    }

    private void changeAddress() {
        EditText input = new EditText(this); input.setSingleLine(true); input.setText(prefs.getString("server", ""));
        new AlertDialog.Builder(this).setTitle("客服服务器地址").setMessage("语音和视频通话需要 HTTPS 地址").setView(input)
            .setNegativeButton("取消", null).setPositiveButton("连接", (d, w) -> {
                String url = input.getText().toString().trim(); if (!url.startsWith("https://") && !url.startsWith("http://")) url = "https://" + url;
                prefs.edit().putString("server", url.replaceAll("/+$", "")).apply(); openApp(prefs.getString("server", url));
            }).show();
    }

    @Override public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode == MEDIA_PERMISSION && pendingPermission != null) {
            boolean granted = results.length > 0; for (int r : results) granted &= r == PackageManager.PERMISSION_GRANTED;
            if (granted) pendingPermission.grant(pendingPermission.getResources()); else pendingPermission.deny(); pendingPermission = null;
        }
    }
    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == FILE_PICKER && fileCallback != null) { Uri[] result = resultCode == Activity.RESULT_OK && data != null ? WebChromeClient.FileChooserParams.parseResult(resultCode, data) : null; fileCallback.onReceiveValue(result); fileCallback = null; }
    }
    @Override public void onBackPressed() { if (web != null && web.canGoBack()) web.goBack(); else super.onBackPressed(); }
    private int dp(int value) { return (int)(value * getResources().getDisplayMetrics().density + 0.5f); }
}
