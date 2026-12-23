package br.com.birthhub360.prospector;

import android.app.AlertDialog;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;
import android.webkit.WebView;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.splashscreen.SplashScreen;

import com.getcapacitor.BridgeActivity;

import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Ponto de entrada nativo do app Birth Hub 360 Prospector (Capacitor).
 *
 * ACHADO (Onda 4/Roadmap v2, Agente 09): este arquivo nunca existiu no repositório, apesar de
 * `AndroidManifest.xml` declarar `android:name=".MainActivity"` como Activity launcher e de
 * `capacitor.config.ts`/comentários do manifest já descreverem, em prosa, um `handleDeepLink` que
 * supostamente vivia aqui (ver handoff antigo
 * `.agents/handoffs/onda-8/09-para-08-10-dominio-producao-e-verificacao-deep-link.md`, que
 * afirmava "implementei nesta onda"). `git log --all` para este caminho não retorna nenhum commit
 * — o arquivo nunca foi commitado. Sem ele, o Gradle não resolve `.MainActivity` e o app não
 * builda/instala de verdade: é exatamente o padrão de "config aspiracional nunca testada de fato"
 * que esta auditoria existe para achar. Implementado agora, cobrindo os dois usos já documentados
 * no manifest: bootstrap padrão do Capacitor (`BridgeActivity`) e resolução do deep link nativo.
 *
 * Deep link: dois intent-filters em AndroidManifest.xml apontam para esta Activity —
 * - esquema custom `birthhub360://<destino>` (sem autoVerify, sempre funciona sem depender de DNS);
 * - Android App Link `https://<host>/app/<destino>` (autoVerify="true", host espelha
 *   PRODUCTION_URL de capacitor.config.ts; verificação automática real depende de
 *   `/.well-known/assetlinks.json` publicado no domínio, fora deste escopo — até lá funciona como
 *   link comum).
 *
 * `<destino>` precisa ser um `TabType` válido do contrato de navegação do Agente 02
 * (`src/lib/navigationBus.ts`, `TAB_ROUTE_SET`) — VALID_TABS abaixo é um espelho manual dessa
 * lista (Java não importa TypeScript). Um destino desconhecido NUNCA carrega uma URL nem finge
 * sucesso: mostra um diálogo nativo de erro visível — o mesmo princípio do bloqueador "comando de
 * voz que afirma navegar sem realizar navegação" (`/AGENTS.md`) se aplica a deep link.
 */
public class MainActivity extends BridgeActivity {

    private static final String TAG = "BirthHub360DeepLink";

    // Espelha ACTIVE_NAV_TABS de src/lib/navigationBus.ts (TAB_ROUTE_SET menos NAV_HIDDEN_TABS:
    // voice-hub, outbound, dialer). Mantenha sincronizado sempre que o Agente 02 alterar o
    // contrato de navegação — o mesmo espelho existe em SceneDelegate.swift (iOS,
    // `validTabs`); a paridade dos três lados é validada por
    // tests/unit/navigation/android-valid-tabs-parity.test.ts e ios-valid-tabs-parity.test.ts
    // (auditoria DEM-20261115-001).
    // Package-private para teste unitario nativo (ExampleUnitTest).
    static final Set<String> VALID_TABS = new HashSet<>(Arrays.asList(
        "dashboard", "workspace", "companies", "contacts", "crm", "crm360", "mesa-tratamento",
        "activities", "cadence", "prospect", "signals-risks", "intelligence", "market-intelligence",
        "propostas", "chatbook", "roleplay", "qualification_matrix", "objections_matrix",
        "topic_training", "bitrix", "reports", "integrations", "knowledge", "analytics", "gamification", "winloss",
        "calendar", "notifications", "automations", "usage", "editor", "team", "settings",
        "commercial_intelligence", "copiloto_ia", "daily-plan", "sdr-diagnostic", "module-access",
        "forecast", "metas", "pipeline_ponderado", "playbooks", "jornadas", "processos", "roteiros",
        "settings_hub", "settings_market", "settings_sales", "settings_performance",
        "settings_predictability", "settings_ai", "settings_automation", "settings_engagement"
    ));

    @Override
    public void onCreate(@Nullable Bundle savedInstanceState) {
        // ACHADO: `androidx.core:core-splashscreen` já era dependência declarada em
        // android/app/build.gradle e AppTheme.NoActionBarLaunch já herda de Theme.SplashScreen
        // (styles.xml), mas nada chamava installSplashScreen() — sem essa chamada (que precisa
        // vir antes de super.onCreate(), por exigência da própria API), o Android 12+ ignora o
        // tema customizado e mostra o splash padrão do sistema (ícone sobre fundo genérico) em vez
        // do splash.png de marca. Corrigido aqui; nenhuma dependência nova foi necessária.
        SplashScreen.installSplashScreen(this);
        super.onCreate(savedInstanceState);
        handleDeepLink(getIntent());
    }

    @Override
    public void onNewIntent(@NonNull Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleDeepLink(intent);
    }

    /**
     * Traduz o Intent VIEW recebido (esquema custom ou App Link https) num destino conhecido e
     * navega o WebView já carregado (server.url, ver capacitor.config.ts) até lá. Não duplica
     * lógica de rota: só monta a URL relativa que o React Router de src/App.tsx já interpreta.
     */
    private void handleDeepLink(@Nullable Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) {
            return;
        }

        Uri data = intent.getData();
        if (data == null) {
            return;
        }

        String tab = extractTab(data);
        if (tab == null) {
            // Nunca logar a URI integral: query pode conter token (logcat).
            Log.w(TAG, "Deep link com formato não reconhecido (scheme=" + data.getScheme() + ")");
            showInvalidDeepLinkDialog();
            // Nunca logar a URI completa: query pode carregar token/PII.
            Log.w(TAG, "Deep link com formato não reconhecido: scheme=" + data.getScheme()
                + " host=" + data.getHost());
            showInvalidDeepLinkDialog(redactedDisplayUri(data));
            return;
        }

        if (tab.isEmpty()) {
            tab = "dashboard";
        }

        if (!VALID_TABS.contains(tab)) {
            Log.w(TAG, "Deep link para destino desconhecido (tab=" + tab + ")");
            showInvalidDeepLinkDialog();
            Log.w(TAG, "Deep link para destino desconhecido: scheme=" + data.getScheme()
                + " host=" + data.getHost());
            showInvalidDeepLinkDialog(redactedDisplayUri(data));
            return;
        }

        String suffix = extractSuffix(data);
        if (suffix == null) {
            Log.w(TAG, "Deep link com caminho profundo inseguro: scheme=" + data.getScheme()
                + " host=" + data.getHost());
            showInvalidDeepLinkDialog(redactedDisplayUri(data));
            return;
        }

        navigateTo(tab, suffix);
    }

    /**
     * Esquema custom `birthhub360://<destino>` → host da URI é o destino (ex.: "birthhub360://crm" tem
     * host="crm"; "birthhub360://" sem host retorna string vazia, tratado como dashboard).
     * App Link `https://<host>/app/<destino>[/...]` → primeiro segmento de path depois de "app".
     * Qualquer outro esquema/formato retorna null (deep link malformado, não um destino válido).
     */
    @Nullable
    private String extractTab(@NonNull Uri data) {
        String scheme = data.getScheme();

        if ("birthhub360".equals(scheme)) {
            String host = data.getHost();
            return host == null ? "" : host;
        }

        if ("https".equals(scheme)) {
            // App Link só do host canônico (espelha DEEP_LINK_HTTPS_HOSTS do handler TS
            // e o intent-filter do manifest); http/host estranho não é deep link válido.
            if (!"app.birthhub360.com.br".equals(data.getHost())) {
                return null;
            }
            List<String> segments = data.getPathSegments();
            if (segments.isEmpty() || !"app".equals(segments.get(0))) {
                return null;
            }
            return segments.size() > 1 ? segments.get(1) : "";
        }

        return null;
    }

    private static final String[] QUERY_ALLOWLIST = {
        "lead", "deal", "contact", "company", "activity", "tab", "filtro", "funnel"
    };

    /**
     * Caminho profundo + query allowlistada após a aba (FIX-PUSH-MOBILE-20261215):
     * `birthhub360://crm?lead=<id>` e `https://app.birthhub360.com.br/app/crm/...`
     * preservam a entidade. Segmento fora de [A-Za-z0-9._~-] ou query fora da
     * allowlist é descartado/rejeitado — deep link é entrada não confiável.
     * Retorna null para caminho inseguro.
     */
    @Nullable
    private String extractSuffix(@NonNull Uri data) {
        List<String> segments = data.getPathSegments();
        List<String> deep;
        if ("birthhub360".equals(data.getScheme())) {
            deep = segments;
        } else {
            // https: [app, tab, ...profundo]
            deep = segments.size() > 2 ? segments.subList(2, segments.size()) : Arrays.asList();
        }
        if (deep.size() > 6) {
            return null;
        }
        StringBuilder suffix = new StringBuilder();
        for (String segment : deep) {
            if (segment == null || !segment.matches("[A-Za-z0-9][A-Za-z0-9._~-]*")
                    || ".".equals(segment) || "..".equals(segment)) {
                return null;
            }
            suffix.append('/').append(Uri.encode(segment));
        }
        StringBuilder query = new StringBuilder();
        for (String key : QUERY_ALLOWLIST) {
            String value = data.getQueryParameter(key);
            if (value != null && !value.isEmpty() && value.length() <= 200
                    && !value.contains(" ") && !value.contains("\\")) {
                query.append(query.length() == 0 ? '?' : '&')
                    .append(key).append('=').append(Uri.encode(value));
            }
        }
        return suffix.toString() + query.toString();
    }

    /** URI para exibição/log sem query (query pode carregar token/PII). */
    @NonNull
    private String redactedDisplayUri(@NonNull Uri data) {
        String path = data.getPath() == null ? "" : data.getPath();
        return data.getScheme() + "://" + data.getHost() + path;
    }

    private void navigateTo(@NonNull String tab, @NonNull String suffix) {
        String serverUrl = getBridge() != null ? getBridge().getServerUrl() : null;
        if (serverUrl == null) {
            Log.w(TAG, "server.url ausente (ver capacitor.config.ts) — não é possível navegar para " + tab);
            return;
        }

        String base = serverUrl.endsWith("/") ? serverUrl.substring(0, serverUrl.length() - 1) : serverUrl;
        String targetUrl = "dashboard".equals(tab) ? base + "/app" : base + "/app/" + tab + suffix;

        WebView webView = getBridge().getWebView();
        if (webView == null) {
            return;
        }
        webView.post(() -> webView.loadUrl(targetUrl));
    }

    private void showInvalidDeepLinkDialog() {
        runOnUiThread(() -> new AlertDialog.Builder(this)
            .setTitle(getString(R.string.deep_link_invalid_title))
            .setMessage(R.string.deep_link_invalid_message)
            .setPositiveButton(android.R.string.ok, null)
            .show());
    }
}
