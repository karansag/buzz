import BuzzKit
import SwiftUI
import WebKit

/// The full-screen cover owns the web view. No native editor shares its screen.
struct WebTabPage: View {
    let hub: Hub
    let name: String
    let close: () -> Void
    @State private var failed = false
    #if DEBUG
    @State private var sampleLinks = 0
    #endif

    private var tab: WebsiteTab? {
        WebsiteTab(hub: hub.address, name: name, available: hub.snapshot?.tabs ?? [])
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                if let tab, !failed {
                    browser(tab).id(tab.url)
                    #if DEBUG
                    if TabBrowser.sample {
                        Text("External links opened: \(sampleLinks)")
                            .accessibilityIdentifier("sample-links")
                    }
                    #endif
                } else {
                    ContentUnavailableView("The tab could not open", systemImage: "globe")
                }
            }
            .navigationTitle(name)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close", action: close).accessibilityIdentifier("close-website")
                }
            }
        }
        .onChange(of: tab, initial: true) { _, next in if next == nil { close() } }
    }

    private func browser(_ tab: WebsiteTab) -> some View {
        TabBrowser(tab: tab, close: close, fail: { failed = true }) { address in
            #if DEBUG
            if TabBrowser.sample {
                sampleLinks += 1
                return
            }
            #endif
            UIApplication.shared.open(address, options: [:], completionHandler: nil)
        }
    }
}

/// Buzz itself creates the sandboxed frame. There is no native bridge.
private struct TabBrowser: UIViewRepresentable {
    let tab: WebsiteTab
    let close: () -> Void
    let fail: () -> Void
    let open: (URL) -> Void

    #if DEBUG
    static var sample: Bool { CommandLine.arguments.contains("-buzz-sample") }
    #endif

    func makeCoordinator() -> Delegate { Delegate(self) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        let view = WKWebView(frame: .zero, configuration: config)
        view.allowsLinkPreview = false
        view.navigationDelegate = context.coordinator
        view.uiDelegate = context.coordinator
        context.coordinator.watch(view)
        let request = URLRequest(url: tab.url)
        #if DEBUG
        context.coordinator.checkSelectors()
        if Self.sample {
            view.loadSample(request)
            return view
        }
        #endif
        view.load(request)
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {}

    static func dismantleUIView(_ view: WKWebView, coordinator: Delegate) {
        coordinator.stop(view)
    }

    @MainActor final class Delegate: NSObject, WKNavigationDelegate, WKUIDelegate, UIGestureRecognizerDelegate {
        private var lastTap: ContinuousClock.Instant?
        private let page: TabBrowser
        private var observation: NSKeyValueObservation?

        init(_ page: TabBrowser) { self.page = page }

        @objc private func tapped() { lastTap = .now }

        func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer,
                               shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer) -> Bool { true }

        /// Fragment changes can skip the navigation delegate. Check each change,
        /// even if a second one has already put the URL back.
        func watch(_ view: WKWebView) {
            let tap = UITapGestureRecognizer(target: self, action: #selector(tapped))
            tap.cancelsTouchesInView = false
            tap.delegate = self
            view.addGestureRecognizer(tap)
            observation = view.observe(\.url, options: [.new]) { [weak self] view, change in
                let target = change.newValue ?? nil
                MainActor.assumeIsolated {
                    guard let self, let target, !self.page.tab.permitsMain(target) else { return }
                    self.stop(view)
                    self.page.close()
                }
            }
        }

        func stop(_ view: WKWebView) {
            observation?.invalidate()
            observation = nil
            view.stopLoading()
            view.isHidden = true
        }

        func webView(_ view: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
            guard observation != nil, let url = action.request.url, !action.shouldPerformDownload else { return .cancel }
            guard let target = action.targetFrame else {
                if action.navigationType == .linkActivated, page.tab.permitsExternal(url),
                   let tap = lastTap, tap.duration(to: .now) < .seconds(1) {
                    lastTap = nil
                    page.open(url)
                }
                return .cancel
            }
            if !target.isMainFrame {
                return url.scheme == "https" || url.absoluteString == "about:blank" ? .allow : .cancel
            }
            guard page.tab.permitsMain(url) else {
                stop(view)
                page.close()
                return .cancel
            }
            return .allow
        }

        func webView(_ view: WKWebView, decidePolicyFor response: WKNavigationResponse) async -> WKNavigationResponsePolicy {
            guard observation != nil, response.canShowMIMEType,
                  let http = response.response as? HTTPURLResponse, let target = http.url,
                  http.value(forHTTPHeaderField: "Content-Disposition")?.lowercased().contains("attachment") != true
            else { return .cancel }
            if response.isForMainFrame {
                guard page.tab.permitsResponse(target), http.statusCode == 200, http.mimeType == "text/html" else {
                    stop(view)
                    page.fail()
                    return .cancel
                }
            }
            return .allow
        }

        func webView(_ view: WKWebView, decideMediaCapturePermissionsFor origin: WKSecurityOrigin,
                     initiatedBy frame: WKFrameInfo, type: WKMediaCaptureType) async -> WKPermissionDecision { .deny }

        func webView(_ view: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                     initiatedByFrame frame: WKFrameInfo) async -> [URL]? { nil }

        func webView(_ view: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            if observation != nil { page.fail() }
        }

        func webView(_ view: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            if observation != nil { page.fail() }
        }

        func webViewWebContentProcessDidTerminate(_ view: WKWebView) { page.fail() }
    }
}

#if DEBUG
private extension TabBrowser.Delegate {
    func checkSelectors() {
        for name in [
            "webView:decidePolicyForNavigationAction:decisionHandler:",
            "webView:decidePolicyForNavigationResponse:decisionHandler:",
            "webView:requestMediaCapturePermissionForOrigin:initiatedByFrame:type:decisionHandler:",
            "webView:runOpenPanelWithParameters:initiatedByFrame:completionHandler:",
            "webView:didFailProvisionalNavigation:withError:",
            "webView:didFailNavigation:withError:",
            "webViewWebContentProcessDidTerminate:"
        ] {
            precondition(responds(to: NSSelectorFromString(name)), "Missing WebKit delegate method: \(name)")
        }
    }
}

private extension WKWebView {
    /// Only this sample document contains a script. No code runs through a native call.
    func loadSample(_ request: URLRequest) {
        let document = """
        <!doctype html>
        <meta name="viewport" content="width=device-width">
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'">
        <style>body {font: 20px system-ui; padding: 20px} a, button {display: block; padding: 22px; font: inherit}</style>
        <h1>Garden</h1>
        <a id="guide" href="https://guide.example/" target="_blank" rel="noopener">Open field guide</a>
        <button onclick="location.hash = '/overview'">Leave garden</button>
        <label>Plant <input style="font: inherit" autocapitalize="none" autocorrect="off" spellcheck="false"></label>
        <p id="result">Waiting</p>
        <script>
          setTimeout(() => {
            document.getElementById("guide").click();
            setTimeout(() => { document.getElementById("result").textContent = "Timer complete"; }, 700);
          }, 300);
        </script>
        """
        let response = HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: "HTTP/1.1",
                                       headerFields: ["Content-Type": "text/html; charset=utf-8"])!
        loadSimulatedRequest(request, response: response, responseData: Data(document.utf8))
    }
}
#endif
