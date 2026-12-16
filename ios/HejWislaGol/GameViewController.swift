import Network
import UIKit
import WebKit

/// The game: https://gol.wislakrakow.com/ in a full-screen WKWebView, like the Android app (a Trusted Web
/// Activity) and the Steam Deck app. Every push to main reaches the app without a new build.
///
/// - The domain is an App-Bound Domain (Info.plist WKAppBoundDomains): only then does WKWebView run the game's
///   service worker, so the offline pack (src/pwa/pwa.js) works here too.
/// - "HWGiOS/<version>" in the user agent: the game treats the app as installed (offline pack, no install
///   button, no "add to the home screen" hint).
/// - Links out of the game (target=_blank, mailto:, other sites) open in Safari / the system.
/// - First start without a network (no cached game yet): OfflineView, which loads the game by itself
///   when the network comes back.
final class GameViewController: UIViewController {
    static let gameURL = URL(string: "https://gol.wislakrakow.com/")!
    static let gameHost = "gol.wislakrakow.com"
    /// manifest.webmanifest background_color #06142e
    static let background = UIColor(red: 6 / 255, green: 20 / 255, blue: 46 / 255, alpha: 1)

    private static var appVersion: String {
        Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1"
    }

    private var webView: WKWebView!
    private let offlineView = OfflineView()
    private let pathMonitor = NWPathMonitor()

    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }
    // a swipe from a screen edge goes to the game first (the touch controls sit at the edges)
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { .all }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .landscape }

    override func loadView() {
        let config = WKWebViewConfiguration()
        config.limitsNavigationsToAppBoundDomains = true
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        // the default is "Mobile/15E148"; the game looks for HWGiOS/ (src/pwa/pwa.js isIosShell)
        config.applicationNameForUserAgent = "Mobile/15E148 HWGiOS/\(Self.appVersion)"

        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = false
        web.allowsLinkPreview = false
        web.isOpaque = false
        web.backgroundColor = Self.background
        web.scrollView.backgroundColor = Self.background
        // the page draws under the notch itself (viewport-fit=cover, env(safe-area-inset-*))
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.bounces = false
        #if DEBUG
            if #available(iOS 16.4, *) { web.isInspectable = true } // Safari → Develop on a Mac
        #endif
        webView = web

        let root = UIView()
        root.backgroundColor = Self.background
        for sub in [web, offlineView] as [UIView] {
            sub.translatesAutoresizingMaskIntoConstraints = false
            root.addSubview(sub)
            NSLayoutConstraint.activate([
                sub.leadingAnchor.constraint(equalTo: root.leadingAnchor),
                sub.trailingAnchor.constraint(equalTo: root.trailingAnchor),
                sub.topAnchor.constraint(equalTo: root.topAnchor),
                sub.bottomAnchor.constraint(equalTo: root.bottomAnchor),
            ])
        }
        offlineView.isHidden = true
        offlineView.onRetry = { [weak self] in self?.loadGame() }
        view = root
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        pathMonitor.pathUpdateHandler = { [weak self] path in
            guard path.status == .satisfied else { return }
            DispatchQueue.main.async {
                guard let self, !self.offlineView.isHidden else { return }
                self.loadGame()
            }
        }
        pathMonitor.start(queue: DispatchQueue(label: "hwg.network"))
        loadGame()
    }

    deinit {
        pathMonitor.cancel()
    }

    private func loadGame() {
        webView.load(URLRequest(url: Self.gameURL))
    }

    private static func isGameURL(_ url: URL) -> Bool {
        url.scheme?.lowercased() == "https" && url.host?.lowercased() == gameHost
    }

    private static var polish: Bool {
        (Locale.preferredLanguages.first ?? "").lowercased().hasPrefix("pl")
    }
}

// MARK: - Navigation

extension GameViewController: WKNavigationDelegate {
    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        guard let url = navigationAction.request.url else {
            decisionHandler(.cancel)
            return
        }
        let scheme = url.scheme?.lowercased() ?? ""
        if Self.isGameURL(url) || ["about", "blob", "data"].contains(scheme) {
            decisionHandler(.allow)
            return
        }
        // out of the game: a page or a link (mailto:) for the whole window goes to Safari / the system; a
        // frame of another site inside the page is just not loaded
        let mainFrame = navigationAction.targetFrame?.isMainFrame ?? true
        if mainFrame { UIApplication.shared.open(url) }
        decisionHandler(.cancel)
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        offlineView.isHidden = true
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        let err = error as NSError
        // a navigation this class cancelled (a link opened in Safari) or replaced by another load
        if err.domain == NSURLErrorDomain && err.code == NSURLErrorCancelled { return }
        if err.domain == "WebKitErrorDomain" { return }
        offlineView.show(polish: Self.polish)
    }

    // iOS ends the page's process when memory runs low (a big WebGL scene in the background): load it again
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        if webView.url != nil { webView.reload() } else { loadGame() }
    }
}

// MARK: - window.open, alert / confirm / prompt

extension GameViewController: WKUIDelegate {
    // target=_blank and window.open (the legal texts' links): Safari, the game stays as it was
    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        if let url = navigationAction.request.url { UIApplication.shared.open(url) }
        return nil
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptAlertPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping () -> Void
    ) {
        guard presentedViewController == nil else { return completionHandler() }
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        present(alert, animated: true)
    }

    // window.confirm: leaving a cup in the online zone (src/ui/onlineScreen.js)
    func webView(
        _ webView: WKWebView,
        runJavaScriptConfirmPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping (Bool) -> Void
    ) {
        guard presentedViewController == nil else { return completionHandler(false) }
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: Self.polish ? "Anuluj" : "Cancel", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        present(alert, animated: true)
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptTextInputPanelWithPrompt prompt: String,
        defaultText: String?,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping (String?) -> Void
    ) {
        guard presentedViewController == nil else { return completionHandler(nil) }
        let alert = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
        alert.addTextField { $0.text = defaultText }
        alert.addAction(UIAlertAction(title: Self.polish ? "Anuluj" : "Cancel", style: .cancel) { _ in completionHandler(nil) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { [weak alert] _ in
            completionHandler(alert?.textFields?.first?.text ?? "")
        })
        present(alert, animated: true)
    }
}
