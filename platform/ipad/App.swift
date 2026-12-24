import UIKit
import WebKit
import AuthenticationServices
import UniformTypeIdentifiers
import CryptoKit

@main
final class App: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication, configurationForConnecting session: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let configuration = UISceneConfiguration(name: nil, sessionRole: session.role)
        configuration.delegateClass = Scene.self
        return configuration
    }
}

final class Scene: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: scene)
        window.rootViewController = Workspace()
        window.makeKeyAndVisible()
        self.window = window
    }
}

private extension URL {
    var originMatchesDevelopmentServer: Bool {
        #if DEBUG
        guard let base = URL(string: Bundle.main.infoDictionary!["NovaAPI"] as! String) else { return false }
        return scheme == base.scheme && host == base.host && port == base.port
        #else
        return false
        #endif
    }
}

private let origin = "novapath-app"
// One-use URLs keep page contents out of the app origin and off the network.
private final class PagePreview: NSObject, WKURLSchemeHandler {
    static let scheme = "novapath-preview"
    private var pending: (url: URL, bytes: Data)?

    func prepare(_ bytes: Data) -> String {
        let url = URL(string: Self.scheme + "://localhost/" + UUID().uuidString)!
        pending = (url, bytes)
        return url.absoluteString
    }

    func clear() { pending = nil }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        let policy = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; base-uri 'none'; form-action 'none'; sandbox allow-scripts"
        guard let page = pending, task.request.url == page.url,
              let response = HTTPURLResponse(url: page.url, statusCode: 200, httpVersion: nil, headerFields: [
                "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store",
                "Content-Security-Policy": policy
              ]) else { task.didFailWithError(URLError(.badURL)); return }
        clear()
        task.didReceive(response)
        task.didReceive(page.bytes)
        task.didFinish()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

final class Assets: NSObject, WKURLSchemeHandler {
    let root = Bundle.main.resourceURL!.appendingPathComponent("Web").standardizedFileURL
    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, url.host == "localhost" else {
            task.didFailWithError(URLError(.badURL)); return
        }
        let file = root.appendingPathComponent(url.path).standardizedFileURL
        guard file.path.hasPrefix(root.path + "/"), let data = try? Data(contentsOf: file) else {
            task.didFailWithError(URLError(.fileDoesNotExist)); return
        }
        let type = file.pathExtension == "js" ? "text/javascript" : UTType(filenameExtension: file.pathExtension)?.preferredMIMEType
        guard let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil,
            headerFields: ["Content-Type": type ?? "application/octet-stream"]) else {
            task.didFailWithError(URLError(.badServerResponse)); return
        }
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }
    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

typealias JSON = [String: Any]
final class Gateway: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    private lazy var session = URLSession(configuration: .ephemeral, delegate: self, delegateQueue: nil)
    private let base = Bundle.main.infoDictionary!["NovaAPI"] as! String
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }

    private func reasoning(_ delta: JSON) -> String {
        for key in ["reasoning_content", "reasoning", "thoughts"] {
            if let value = delta[key] as? String, !value.isEmpty { return value }
        }
        return ""
    }

    typealias ChatDelta = @MainActor (String, String) async throws -> Void

    private func stream(_ request: URLRequest, receive: ChatDelta) async throws -> JSON {
        let (bytes, response) = try await session.bytes(for: request)
        defer { bytes.task.cancel() }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if status == 401 { throw URLError(.userAuthenticationRequired) }
        guard (200..<300).contains(status) else { throw URLError(.badServerResponse) }
        var text = ""
        var batch = ""
        var thoughts = ""
        var usage: JSON?
        var sentText = false
        var last = ContinuousClock.now
        var finished = false
        var events = 0
        for try await line in bytes.lines {
            try Task.checkCancellation()
            if line.hasPrefix("{"), let json = try JSONSerialization.jsonObject(with: Data(line.utf8)) as? JSON {
                if let message = (json["choices"] as? [JSON])?.first?["message"] as? JSON {
                    let thought = reasoning(message)
                    if !thought.isEmpty { try await receive("", thought) }
                }
                return json
            }
            guard line.hasPrefix("data:") else { continue }
            let data = line.dropFirst(5).trimmingCharacters(in: .whitespaces)
            if data == "[DONE]" { finished = true; break }
            if data.isEmpty { continue }
            guard let json = try JSONSerialization.jsonObject(with: Data(data.utf8)) as? JSON,
                  json["error"] == nil else { throw URLError(.badServerResponse) }
            if let counts = json["usage"] as? JSON { usage = counts }
            guard let choice = (json["choices"] as? [JSON])?.first else { continue }
            if choice["finish_reason"] is String { finished = true }
            guard let delta = choice["delta"] as? JSON else { continue }
            let part = delta["content"] as? String ?? ""
            let thought = reasoning(delta)
            if part.isEmpty && thought.isEmpty { continue }
            text += part
            batch += part
            thoughts += thought
            if events == 0 || (!sentText && !batch.isEmpty) || last.duration(to: .now) >= .milliseconds(45) {
                try await receive(batch, thoughts)
                sentText = sentText || !batch.isEmpty
                batch = ""
                thoughts = ""
                last = .now
                events += 1
            }
        }
        try Task.checkCancellation()
        if !batch.isEmpty || !thoughts.isEmpty { try await receive(batch, thoughts) }
        guard finished, !text.isEmpty else { throw URLError(.cannotParseResponse) }
        #if DEBUG
        NSLog("[ChatStream] delivered %ld incremental updates", events)
        #endif
        var result: JSON = ["choices": [["message": ["content": text]]]]
        result["usage"] = usage
        return result
    }

    func call(_ path: String, body: JSON? = nil, token: String? = nil, receive: ChatDelta? = nil, media: JSON? = nil) async throws -> JSON {
        var request = URLRequest(url: URL(string: base + path)!, timeoutInterval: 150)
        if let body {
            request.httpMethod = "POST"
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        if let media, let encoded = media["body"] as? String {
            guard encoded.utf8.count <= 28 * 1024 * 1024, let bytes = Data(base64Encoded: encoded),
                  let key = media["key"] as? String, UUID(uuidString: key) != nil,
                  let type = media["contentType"] as? String,
                  type == "application/json" || type.range(of: #"^multipart/form-data; boundary=[a-zA-Z0-9_-]+$"#, options: .regularExpression) != nil
            else { throw URLError(.badURL) }
            request.httpMethod = "POST"
            request.httpBody = bytes
            request.setValue(type, forHTTPHeaderField: "Content-Type")
            request.setValue(key, forHTTPHeaderField: "Idempotency-Key")
        }
        if let token { request.setValue("Bearer " + token, forHTTPHeaderField: "Authorization") }
        if let receive {
            request.setValue("text/event-stream", forHTTPHeaderField: "Accept")
            return try await stream(request, receive: receive)
        }
        if media != nil && path.split(separator: "?").first?.hasSuffix("/content") == true {
            let (file, response) = try await session.download(for: request)
            let code = (response as? HTTPURLResponse)?.statusCode
            if code == 401 { throw URLError(.userAuthenticationRequired) }
            guard code == 200 else { throw URLError(.badServerResponse) }
            return ["file": file, "mime": response.mimeType ?? ""]
        }
        let (data, response) = try await session.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if status == 401 { throw URLError(.userAuthenticationRequired) }
        if media != nil {
            return ["status": status, "data": try JSONSerialization.jsonObject(with: data)]
        }
        guard (200..<300).contains(status), let result = try JSONSerialization.jsonObject(with: data) as? JSON,
              (result["code"] as? Int ?? 0) == 0 else { throw URLError(.badServerResponse) }
        return result
    }
}

struct Account: Codable {
    static let server = Bundle.main.infoDictionary!["NovaAPI"] as! String
    let owner: String
    let access: String
    let refresh: String
    var history: URL {
        let hash = SHA256.hash(data: Data((Self.server + "/" + owner).utf8)).map { String(format: "%02x", $0) }.joined()
        return URL.applicationSupportDirectory.appendingPathComponent(hash + ".json")
    }
    static let key: JSON = [kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: Bundle.main.bundleIdentifier!, kSecAttrAccount as String: server]

    static func restore() throws -> Account? {
        var query = key
        query[kSecReturnData as String] = true
        var result: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let data = result as? Data else { throw NSError(domain: NSOSStatusErrorDomain, code: Int(status)) }
        return try JSONDecoder().decode(Account.self, from: data)
    }

    static func clear() throws {
        let status = SecItemDelete(key as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw URLError(.cannotRemoveFile) }
    }

    func persist() throws {
        let fields: JSON = [kSecValueData as String: try JSONEncoder().encode(self),
                            kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly]
        let status = SecItemUpdate(Self.key as CFDictionary, fields as CFDictionary)
        if status == errSecItemNotFound {
            let item = Self.key.merging(fields) { _, new in new }
            guard SecItemAdd(item as CFDictionary, nil) == errSecSuccess else { throw URLError(.cannotCreateFile) }
        } else if status != errSecSuccess { throw URLError(.cannotWriteToFile) }
    }
}

final class Workspace: UIViewController, WKScriptMessageHandlerWithReply, WKNavigationDelegate, WKUIDelegate,
                       ASWebAuthenticationPresentationContextProviding {
    private let gateway = Gateway()
    private let pages = PagePreview()
    private var workspaceFiles: WorkspaceFiles?
    private var account: Account? {
        didSet {
            if account?.owner != oldValue?.owner {
                pages.clear()
                workspaceFiles = account.map(WorkspaceFiles.init(account:))
            }
        }
    }
    private var login: ASWebAuthenticationSession?
    private var pendingCode: String?
    private var chatTask: Task<JSON, Error>?
    private var browser: WKWebView!

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .white
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(pages, forURLScheme: PagePreview.scheme)
        config.setURLSchemeHandler(Assets(), forURLScheme: origin)
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "nova")
        #if DEBUG
        config.userContentController.addUserScript(WKUserScript(source: """
        const report = text => window.webkit.messageHandlers.nova.postMessage({action:'debug', payload:String(text).slice(0, 400)});
        window.addEventListener('error', e => report(e.error?.stack || e.message));
        window.addEventListener('unhandledrejection', e => report(e.reason?.stack || e.reason));
        console.error = (...args) => report(args.map(a => a?.message || String(a)).join(' '));
        """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        #endif
        browser = WKWebView(frame: .zero, configuration: config)
        browser.navigationDelegate = self
        browser.uiDelegate = self
        browser.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(browser)
        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            browser.topAnchor.constraint(equalTo: safe.topAnchor),
            browser.leadingAnchor.constraint(equalTo: safe.leadingAnchor),
            browser.trailingAnchor.constraint(equalTo: safe.trailingAnchor),
            browser.bottomAnchor.constraint(equalTo: view.keyboardLayoutGuide.topAnchor)
        ])
        loadWorkspace()
    }

    private func loadWorkspace() {
        browser.load(URLRequest(url: URL(string: origin + "://localhost/index.html")!))
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        guard webView === browser else { return }
        NSLog("[NovaPath] Restoring workspace after WebKit content process termination")
        loadWorkspace()
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let url = action.request.url
        let main = action.targetFrame?.isMainFrame == true
        let app = main && url?.scheme == origin && url?.host == "localhost" && url?.path == "/index.html"
        let preview = action.targetFrame?.isMainFrame == false && url?.scheme == PagePreview.scheme && url?.host == "localhost"
        decisionHandler(app || preview ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        let zh = Locale.preferredLanguages.first?.hasPrefix("zh") == true
        alert.addAction(UIAlertAction(title: zh ? "取消" : "Cancel", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: zh ? "删除" : "Delete", style: .destructive) { _ in completionHandler(true) })
        present(alert, animated: true)
    }

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor { view.window! }

    private func authorize() async throws -> Any {
        pendingCode = nil
        defer { login = nil }
        var portal = URLComponents(string: Bundle.main.infoDictionary!["NovaLogin"] as! String)!
        portal.queryItems = [URLQueryItem(name: "source", value: "electron")]
        let callback: URL? = try await withCheckedThrowingContinuation { continuation in
            let session = ASWebAuthenticationSession(url: portal.url!, callbackURLScheme: "novapath") { url, error in
                if let error, (error as? ASWebAuthenticationSessionError)?.code != .canceledLogin {
                    continuation.resume(throwing: error)
                } else { continuation.resume(returning: url) }
            }
            session.presentationContextProvider = self
            session.prefersEphemeralWebBrowserSession = true
            login = session
            if !session.start() { continuation.resume(throwing: URLError(.cannotLoadFromNetwork)) }
        }
        guard let callback else { return false }
        guard callback.scheme == "novapath", callback.host == "auth", callback.path == "/callback",
              let code = URLComponents(url: callback, resolvingAgainstBaseURL: false)?.queryItems?
                .first(where: { $0.name == "code" })?.value, !code.isEmpty else { throw URLError(.badURL) }
        pendingCode = code
        return code
    }

    private func exchange(_ code: String) async throws -> JSON {
        guard code == pendingCode else { throw URLError(.userAuthenticationRequired) }
        pendingCode = nil
        let result = try await gateway.call("/api/auth/exchange", body: ["authCode": code])
        guard let data = result["data"] as? JSON, let user = data["user"] as? JSON,
              let id = [user["userId"], user["id"], user["yid"]].compactMap({ value in
                  (value as? String) ?? (value as? NSNumber)?.stringValue
              }).first(where: { !$0.isEmpty }),
              let access = data["accessToken"] as? String, let refresh = data["refreshToken"] as? String
        else { throw URLError(.cannotParseResponse) }
        let next = Account(owner: id, access: access, refresh: refresh)
        try next.persist()
        account = next
        return ["success": true, "user": user, "quota": data["quota"] ?? NSNull()]
    }

    private enum SessionError: Error { case expired }

    private func authenticated(_ path: String, body: JSON? = nil, receive: Gateway.ChatDelta? = nil, media: JSON? = nil) async throws -> JSON {
        guard let current = account else { throw URLError(.userAuthenticationRequired) }
        do { return try await gateway.call(path, body: body, token: current.access, receive: receive, media: media) }
        catch URLError.userAuthenticationRequired {
            let response: JSON
            do {
                response = try await gateway.call("/api/auth/refresh", body: ["refreshToken": current.refresh])
            } catch URLError.userAuthenticationRequired {
                account = nil
                try Account.clear()
                throw SessionError.expired
            }
            guard let data = response["data"] as? JSON, let access = data["accessToken"] as? String
            else { throw URLError(.userAuthenticationRequired) }
            let next = Account(owner: current.owner, access: access, refresh: data["refreshToken"] as? String ?? current.refresh)
            try next.persist()
            account = next
            return try await gateway.call(path, body: body, token: next.access, receive: receive, media: media)
        }
    }

    private func perform(_ action: String, _ payload: Any?) async throws -> Any {
        if action == "open", let value = payload as? String, let url = URL(string: value),
           url.host != nil, (url.scheme == "https" || url.originMatchesDevelopmentServer) {
            return await UIApplication.shared.open(url)
        }
        if action == "restore" {
            account = try Account.restore()
            guard account != nil else { return ["success": false] }
            guard let user = try await authenticated("/api/user/profile")["data"] as? JSON else {
                throw URLError(.cannotParseResponse)
            }
            let quota = try? await authenticated("/api/user/quota")["data"]
            guard account != nil else { throw SessionError.expired }
            return ["success": true, "user": user, "quota": quota ?? NSNull()] as JSON
        }
        if action == "exchange", let code = payload as? String { return try await exchange(code) }
        if action == "pricing" {
            let result = try await gateway.call("/api/models/pricing-catalog")
            return result["data"] ?? NSNull()
        }
        if action == "login" { return try await authorize() }
        guard let current = account else { throw URLError(.userAuthenticationRequired) }
        switch action {
        case "logout":
            try Account.clear()
            account = nil
            Task { _ = try? await gateway.call("/api/auth/logout", body: [:], token: current.access) }
            return true
        case "saveExport", "processImage":
            guard let files = workspaceFiles, let input = payload as? JSON else { throw URLError(.badURL) }
            if action == "saveExport" { return try files.saveExport(input) }
            return try await files.processImage(in: self, cutout: input["cutout"] as? Bool == true)
        case "media":
            guard let files = workspaceFiles, let input = payload as? JSON,
                  let path = input["path"] as? String, path.count <= 1024,
                  let url = URLComponents(string: path), url.host == nil, url.scheme == nil, url.fragment == nil,
                  path.hasPrefix("/api/agent/v1/") else { throw URLError(.badURL) }
            let endpoint = url.percentEncodedPath
            let post = input["body"] is String
            let task = #"^/api/agent/v1/(images/tasks|videos)/[A-Za-z0-9_-]+"#
            let allowed = post
                ? ["/api/agent/v1/images/generations", "/api/agent/v1/images/edits", "/api/agent/v1/videos"].contains(endpoint)
                    || endpoint.range(of: task + "/cancel$", options: .regularExpression) != nil
                : ["/api/agent/v1/models?type=image", "/api/agent/v1/models?type=video"].contains(path)
                    || endpoint.range(of: task + "(/content)?$", options: .regularExpression) != nil
            guard allowed else { throw URLError(.badURL) }
            let result = try await authenticated(path, media: input)
            guard current.owner == account?.owner else { throw URLError(.userAuthenticationRequired) }
            if let file = result["file"] as? URL {
                defer { try? FileManager.default.removeItem(at: file) }
                return ["status": 200, "data": try files.saveMedia(file, video: endpoint.contains("/videos/"))]
            }
            return result
        case "mediaThumbnail":
            guard let files = workspaceFiles, let path = payload as? String else { throw URLError(.badURL) }
            let thumbnail = try await files.mediaThumbnail(path)
            guard files === workspaceFiles else { throw URLError(.userAuthenticationRequired) }
            return thumbnail
        case "pagePreview":
            guard let files = workspaceFiles, let path = payload as? String else { throw URLError(.badURL) }
            return pages.prepare(try files.pageData(path))
        case "skillText", "listWorkspace", "pickDocument", "openDocument", "shareDocument":
            guard let files = workspaceFiles else { throw URLError(.userAuthenticationRequired) }
            if action == "skillText" { return try files.skillText(payload as? String ?? "") }
            if action == "pickDocument" { return try await files.pick(in: self) }
            if action == "openDocument" { return try files.open(payload as? [String: String] ?? [:], in: self) }
            if action == "shareDocument" { return try files.share(payload as? String ?? "", in: self) }
            return try files.list(payload as? JSON ?? [:])
        case "load":
            if !FileManager.default.fileExists(atPath: current.history.path) { return [JSON]() }
            return try JSONSerialization.jsonObject(with: Data(contentsOf: current.history))
        case "save":
            guard let rows = payload as? [JSON] else { throw URLError(.badURL) }
            try FileManager.default.createDirectory(at: URL.applicationSupportDirectory, withIntermediateDirectories: true)
            try JSONSerialization.data(withJSONObject: rows).write(to: current.history, options: [.atomic, .completeFileProtection])
            return true
        case "quota": return try await authenticated("/api/user/quota")["data"] ?? NSNull()
        case "summary": return try await authenticated("/api/user/profile-summary")["data"] ?? NSNull()
        case "models":
            let response = try await authenticated("/api/agent/v1/models")
            if let models = response["data"] as? [JSON] { return models }
        case "chat":
            guard var body = payload as? JSON, let streamId = body.removeValue(forKey: "streamId") as? String
            else { throw URLError(.badURL) }
            let task = Task {
                try await authenticated("/api/agent/v1/chat/completions", body: body) { delta, reasoning in
                    try Task.checkCancellation()
                    try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
                        self.browser.callAsyncJavaScript(
                            "window.dispatchEvent(new CustomEvent('nova-chat-delta', {detail: {streamId, delta, reasoning}}))",
                            arguments: ["streamId": streamId, "delta": delta, "reasoning": reasoning], in: nil, in: .page
                        ) { result in continuation.resume(with: result.map { _ in () }) }
                    }
                }
            }
            chatTask = task
            defer { chatTask = nil }
            let response = try await task.value
            if let choices = response["choices"] as? [JSON], let message = choices.first?["message"] as? JSON,
               let text = message["content"] as? String, !text.isEmpty {
                var result: JSON = ["text": text]
                result["usage"] = response["usage"] as? JSON
                return result
            }
        default: break
        }
        throw URLError(.cannotParseResponse)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, message.frameInfo.request.url?.scheme == origin,
              message.frameInfo.request.url?.host == "localhost",
              let body = message.body as? JSON, let action = body["action"] as? String
        else { replyHandler(nil, "Forbidden"); return }
        #if DEBUG
        if action == "debug" { NSLog("[Renderer] %@", body["payload"] as? String ?? "error"); replyHandler(true, nil); return }
        #endif
        if action == "cancelLogin" { login?.cancel(); pendingCode = nil; replyHandler(true, nil); return }
        if action == "stop" { chatTask?.cancel(); replyHandler(true, nil); return }
        Task {
            do { replyHandler(try await perform(action, body["payload"]), nil) }
            catch SessionError.expired { replyHandler(nil, "SESSION_EXPIRED") }
            catch {
                #if DEBUG
                NSLog("[NovaPath] %@ failed (%ld)", action, (error as NSError).code)
                #endif
                replyHandler(nil, "Request failed")
            }
        }
    }
}
