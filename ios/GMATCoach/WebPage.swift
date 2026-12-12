import SwiftUI
import UniformTypeIdentifiers
import WebKit

/// Shows the bundled question pages (ios/Web, the same files as the web app) in a web view.
/// They're served from a private gmat:// address so saved progress persists between launches.
struct WebPage: UIViewRepresentable {
    let page: String
    var onFinished: (String, Bool) -> Void = { _, _ in }
    var onExport: (URL) -> Void = { _ in }

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(BundleSchemeHandler(), forURLScheme: "gmat")
        config.websiteDataStore = .default()
        let controller = config.userContentController
        controller.add(WeakHandler(context.coordinator), name: "gate")
        controller.addUserScript(WKUserScript(source: Self.bridge, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        let view = WKWebView(frame: .zero, configuration: config)
        view.isInspectable = true
        #if DEBUG
        // Testing aid: `-demoAnswer` picks the first choice and submits, to check the review screen.
        if CommandLine.arguments.contains("-demoAnswer") {
            let js = """
            setTimeout(() => {
              const seen = new Set();
              document.querySelectorAll('input[type=radio]').forEach((r) => { if (!seen.has(r.name)) { seen.add(r.name); r.click(); } });
              document.querySelectorAll('select:not(.xsort select)').forEach((s) => { s.selectedIndex = 1; s.dispatchEvent(new Event('change', { bubbles: true })); });
              setTimeout(() => document.querySelector('.xfoot .xbtn:last-child')?.click(), 500);
            }, 1500);
            """
            controller.addUserScript(WKUserScript(source: js, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        }
        #endif
        view.scrollView.contentInsetAdjustmentBehavior = .never
        if let url = URL(string: "gmat://app/\(page)") { view.load(URLRequest(url: url)) }
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {
        context.coordinator.parent = self
    }

    final class Coordinator: NSObject, WKScriptMessageHandler {
        var parent: WebPage
        init(_ parent: WebPage) { self.parent = parent }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            guard let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
            switch type {
            case "finished":
                parent.onFinished(body["mode"] as? String ?? "", body["passed"] as? Bool ?? false)
            case "log":
                print("[web]", body["text"] ?? "")
            case "export":
                let name = (body["filename"] as? String) ?? "gmat-data.json"
                let url = FileManager.default.temporaryDirectory.appendingPathComponent(name)
                if (try? (body["text"] as? String ?? "").write(to: url, atomically: true, encoding: .utf8)) != nil {
                    parent.onExport(url)
                }
            default:
                break
            }
        }
    }

    /// Lets the pages talk to the app: a finished question, and "Save data for Claude".
    static let bridge = """
    (() => {
      const post = (m) => window.webkit.messageHandlers.gate.postMessage(m);
      window.addEventListener("gmat:finished", (e) => post({ type: "finished", ...e.detail }));
      window.addEventListener("error", (e) => post({ type: "log", text: `${e.message} @ ${e.filename}:${e.lineno}` }));
      window.addEventListener("unhandledrejection", (e) => post({ type: "log", text: `rejection: ${e.reason && (e.reason.stack || e.reason)}` }));
      if (!window.chrome || !chrome.runtime) return;
      chrome.downloads.download = async ({ url, filename }) => {
        const text = await (await fetch(url)).text();
        post({ type: "export", filename: filename.split("/").pop(), text });
        return 1;
      };
      const send = chrome.runtime.sendMessage;
      chrome.runtime.sendMessage = async (m) => {
        const r = await send(m);
        if (m.type === "coachExport" && r.ok) r.path = "a file you can AirDrop to your Mac";
        return r;
      };
    })();
    """
}

/// WKUserContentController keeps its handlers alive, so this breaks the cycle with the coordinator.
private final class WeakHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ target: WKScriptMessageHandler) { self.target = target }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.userContentController(controller, didReceive: message)
    }
}

/// Serves gmat://app/<path> from the app bundle's Web folder.
private final class BundleSchemeHandler: NSObject, WKURLSchemeHandler {
    private let root = Bundle.main.resourceURL!.appendingPathComponent("Web")

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return }
        var path = url.path
        if path.isEmpty || path == "/" { path = "/index.html" }
        let file = root.appendingPathComponent(String(path.dropFirst())).standardizedFileURL
        let inside = file.path.hasPrefix(root.standardizedFileURL.path)
        let data = inside ? try? Data(contentsOf: file) : nil
        let type = UTType(filenameExtension: file.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
        let response = HTTPURLResponse(
            url: url,
            statusCode: data == nil ? 404 : 200,
            httpVersion: "HTTP/1.1",
            headerFields: ["Content-Type": data == nil ? "text/plain" : type, "Cache-Control": "no-store"]
        )!
        task.didReceive(response)
        task.didReceive(data ?? Data())
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}
