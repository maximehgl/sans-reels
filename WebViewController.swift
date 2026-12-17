import UIKit
import WebKit

/// Affiche le vrai instagram.com en plein écran et y injecte sans-reels.js.
/// Aucune donnée n'est envoyée ailleurs : la session reste dans l'app.
final class WebViewController: UIViewController {
    private let home = URL(string: "https://www.instagram.com/")!
    private var webView: WKWebView!
    private let topBand = UIView()
    private let bottomBand = UIView()
    private let splash = UIView()
    private var statusBarStyle: UIStatusBarStyle = .default
    private let lightImpact = UIImpactFeedbackGenerator(style: .light)
    private let mediumImpact = UIImpactFeedbackGenerator(style: .medium)

    override var preferredStatusBarStyle: UIStatusBarStyle { statusBarStyle }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground

        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default() // garde la connexion entre deux lancements
        config.allowsInlineMediaPlayback = true
        config.applicationNameForUserAgent = "Version/18.5 Mobile/15E148 Safari/604.1"
        if let url = Bundle.main.url(forResource: "sans-reels", withExtension: "js"),
           let source = try? String(contentsOf: url, encoding: .utf8) {
            config.userContentController.addUserScript(WKUserScript(
                source: source,
                injectionTime: .atDocumentStart,
                forMainFrameOnly: true,
                in: .defaultClient
            ))
        }

        // Même « monde » que le script : la page d'Instagram n'a pas accès à ce canal.
        config.userContentController.add(self, contentWorld: .defaultClient, name: "natif")

        webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = true
        webView.allowsLinkPreview = false
        webView.backgroundColor = .systemBackground
        webView.underPageBackgroundColor = .systemBackground
        webView.scrollView.contentInsetAdjustmentBehavior = .never

        let refresh = UIRefreshControl()
        refresh.addTarget(self, action: #selector(reloadPage), for: .valueChanged)
        webView.scrollView.refreshControl = refresh

        for subview in [topBand, bottomBand, webView!] {
            subview.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(subview)
        }
        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: safe.topAnchor),
            webView.bottomAnchor.constraint(equalTo: safe.bottomAnchor),
            webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            topBand.topAnchor.constraint(equalTo: view.topAnchor),
            topBand.bottomAnchor.constraint(equalTo: safe.topAnchor),
            topBand.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            topBand.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            bottomBand.topAnchor.constraint(equalTo: safe.bottomAnchor),
            bottomBand.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            bottomBand.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            bottomBand.trailingAnchor.constraint(equalTo: view.trailingAnchor)
        ])

        showSplash()
        webView.load(URLRequest(url: home))
    }

    /// Prolonge l'écran de lancement d'iOS (même logo, même place) jusqu'à ce que la page soit prête.
    private func showSplash() {
        splash.frame = view.bounds
        splash.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        splash.backgroundColor = .systemBackground
        let logo = UIImageView(image: UIImage(named: "Logo"))
        logo.translatesAutoresizingMaskIntoConstraints = false
        splash.addSubview(logo)
        NSLayoutConstraint.activate([
            logo.centerXAnchor.constraint(equalTo: splash.centerXAnchor),
            logo.centerYAnchor.constraint(equalTo: splash.centerYAnchor)
        ])
        view.addSubview(splash)
        // Sécurité : ne jamais rester bloqué dessus.
        DispatchQueue.main.asyncAfter(deadline: .now() + 8) { [weak self] in self?.hideSplash() }
    }

    private func hideSplash() {
        guard splash.superview != nil, splash.alpha == 1 else { return }
        UIView.animate(withDuration: 0.25, animations: {
            self.splash.alpha = 0
        }, completion: { _ in
            self.splash.removeFromSuperview()
        })
    }

    private func applyColors(top: UIColor, bottom: UIColor) {
        topBand.backgroundColor = top
        bottomBand.backgroundColor = bottom
        view.backgroundColor = top
        webView.underPageBackgroundColor = top
        var red: CGFloat = 0, green: CGFloat = 0, blue: CGFloat = 0
        top.getRed(&red, green: &green, blue: &blue, alpha: nil)
        let isDark = 0.299 * red + 0.587 * green + 0.114 * blue < 0.5
        statusBarStyle = isDark ? .lightContent : .darkContent
        setNeedsStatusBarAppearanceUpdate()
    }

    @objc private func reloadPage() {
        if webView.url == nil {
            webView.load(URLRequest(url: home))
        } else {
            webView.reload()
        }
    }

    private func endRefreshing() {
        webView.scrollView.refreshControl?.endRefreshing()
    }

    private func showLoadError(_ error: Error) {
        endRefreshing()
        let nsError = error as NSError
        // -999 : navigation annulée ; 102 : interrompue par nos propres règles.
        if nsError.code == NSURLErrorCancelled || nsError.code == 102 { return }
        hideSplash()
        guard presentedViewController == nil else { return }
        let alert = UIAlertController(
            title: "Page non chargée",
            message: error.localizedDescription,
            preferredStyle: .alert
        )
        alert.addAction(UIAlertAction(title: "Réessayer", style: .default) { [weak self] _ in
            self?.reloadPage()
        })
        alert.addAction(UIAlertAction(title: "Fermer", style: .cancel))
        present(alert, animated: true)
    }

    /// Instagram, et Facebook pour « Se connecter avec Facebook ».
    private func staysInApp(_ url: URL) -> Bool {
        guard let host = url.host?.lowercased() else { return false }
        if host == "l.instagram.com" || host == "l.facebook.com" { return false } // liens sortants
        return ["instagram.com", "facebook.com"].contains { host == $0 || host.hasSuffix("." + $0) }
    }
}

/// Messages envoyés par sans-reels.js.
extension WebViewController: WKScriptMessageHandler {
    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        guard let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
        switch type {
        case "pret":
            hideSplash()
        case "vibration":
            (body["force"] as? String == "moyenne" ? mediumImpact : lightImpact).impactOccurred()
        case "couleurs":
            guard let top = color(body["haut"]), let bottom = color(body["bas"]) else { return }
            applyColors(top: top, bottom: bottom)
        default:
            break
        }
    }

    private func color(_ value: Any?) -> UIColor? {
        guard let rgb = value as? [NSNumber], rgb.count == 3 else { return nil }
        let parts = rgb.map { CGFloat(truncating: $0) / 255 }
        return UIColor(red: parts[0], green: parts[1], blue: parts[2], alpha: 1)
    }
}

extension WebViewController: WKNavigationDelegate {
    @objc(webView:decidePolicyForNavigationAction:decisionHandler:)
    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping @MainActor (WKNavigationActionPolicy) -> Void
    ) {
        guard let url = navigationAction.request.url, let scheme = url.scheme?.lowercased() else {
            decisionHandler(.cancel)
            return
        }
        // Contenus internes à une page (iframes, blob…)
        if let frame = navigationAction.targetFrame, !frame.isMainFrame {
            decisionHandler(.allow)
            return
        }
        // Bloque instagram://, itms-apps:// et compagnie
        guard ["http", "https", "about", "blob"].contains(scheme) else {
            decisionHandler(.cancel)
            return
        }
        if scheme.hasPrefix("http"), !staysInApp(url) {
            decisionHandler(.cancel)
            let isStore = ["apps.apple.com", "itunes.apple.com"].contains(url.host ?? "")
            if navigationAction.navigationType == .linkActivated, !isStore {
                UIApplication.shared.open(url)
            }
            return
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        endRefreshing()
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        showLoadError(error)
    }

    func webView(
        _ webView: WKWebView,
        didFailProvisionalNavigation navigation: WKNavigation!,
        withError error: Error
    ) {
        showLoadError(error)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        reloadPage() // iOS a libéré la mémoire de la page
    }
}

extension WebViewController: WKUIDelegate {
    /// Liens prévus pour un nouvel onglet : dans l'app si Instagram, sinon Safari.
    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        guard let url = navigationAction.request.url else { return nil }
        if staysInApp(url) {
            webView.load(navigationAction.request)
        } else if url.scheme == "https" || url.scheme == "http" {
            UIApplication.shared.open(url)
        }
        return nil
    }
}
