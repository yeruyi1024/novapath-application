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

    func call(_ path: String, body: JSON? = nil, token: String? = nil) async throws -> JSON {
        var request = URLRequest(url: URL(string: base + path)!, timeoutInterval: 150)
        if let body {
            request.httpMethod = "POST"
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        if let token { request.setValue("Bearer " + token, forHTTPHeaderField: "Authorization") }
        let (data, response) = try await session.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if status == 401 { throw URLError(.userAuthenticationRequired) }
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
    private var account: Account?
    private var login: ASWebAuthenticationSession?
    private var pendingCode: String?
    private var chatTask: Task<JSON, Error>?
    private var browser: WKWebView!

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .white
        let config = WKWebViewConfiguration()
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
        browser.load(URLRequest(url: URL(string: origin + "://localhost/index.html")!))
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let url = action.request.url
        decisionHandler(url?.scheme == origin && url?.host == "localhost" && url?.path == "/index.html" ? .allow : .cancel)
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

    private func authenticated(_ path: String, body: JSON? = nil) async throws -> JSON {
        guard let current = account else { throw URLError(.userAuthenticationRequired) }
        do { return try await gateway.call(path, body: body, token: current.access) }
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
            return try await gateway.call(path, body: body, token: next.access)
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
            guard let body = payload as? JSON else { throw URLError(.badURL) }
            let task = Task { try await authenticated("/api/agent/v1/chat/completions", body: body) }
            chatTask = task
            defer { chatTask = nil }
            let response = try await task.value
            if let choices = response["choices"] as? [JSON], let message = choices.first?["message"] as? JSON,
               let text = message["content"] as? String, !text.isEmpty { return text }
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
