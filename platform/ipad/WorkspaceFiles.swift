import CryptoKit
import UIKit
import QuickLook
import UniformTypeIdentifiers

// Only copies imported by the user and documents created in this account are visible.
// Never resolve a web-provided path against the app's real filesystem.
@MainActor
final class WorkspaceFiles: NSObject, UIDocumentPickerDelegate {
    private static let root = "/Workspace"
    private let directory: URL
    private var selection: CheckedContinuation<Any, Error>?

    init(account: Account) {
        directory = account.history.deletingPathExtension().appendingPathComponent("Workspace", isDirectory: true)
    }

    private func files() throws -> [URL] {
        let manager = FileManager.default
        try manager.createDirectory(at: directory, withIntermediateDirectories: true)
        return try manager.contentsOfDirectory(at: directory, includingPropertiesForKeys: [.isRegularFileKey, .isSymbolicLinkKey])
            .filter {
                let info = try $0.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey])
                return info.isRegularFile == true && info.isSymbolicLink != true
            }
    }

    private func path(_ url: URL) -> String { Self.root + "/" + url.lastPathComponent }

    func list(_ input: JSON) throws -> JSON {
        if let target = input["targetPath"] as? String, !target.isEmpty, target != Self.root {
            throw URLError(.badURL)
        }
        let entries = try files().filter {
            input["includeHidden"] as? Bool == true || !$0.lastPathComponent.hasPrefix(".")
        }.sorted { $0.lastPathComponent.localizedStandardCompare($1.lastPathComponent) == .orderedAscending }
        let rows: [JSON] = try entries.map { file in
            let info = try file.resourceValues(forKeys: [.contentModificationDateKey, .fileSizeKey])
            let id = SHA256.hash(data: Data(path(file).utf8)).map { String(format: "%02x", $0) }.joined()
            return ["name": file.lastPathComponent, "kind": "file", "path": path(file), "itemId": id,
                    "modified": Int((info.contentModificationDate?.timeIntervalSince1970 ?? 0) * 1000),
                    "size": info.fileSize ?? 0]
        }
        return ["success": true, "rootPath": Self.root, "directoryPath": Self.root,
                "entries": rows,
                "totalCount": entries.count, "truncated": false]
    }

    private func copy(_ file: URL, stem: String) throws -> URL {
        guard !stem.isEmpty, !stem.contains("/"), !stem.hasPrefix("."),
              try file.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey]).isRegularFile == true,
              try file.resourceValues(forKeys: [.isSymbolicLinkKey]).isSymbolicLink != true else { throw URLError(.badURL) }
        let manager = FileManager.default
        try manager.createDirectory(at: directory, withIntermediateDirectories: true)
        let suffix = file.pathExtension.isEmpty ? "" : "." + file.pathExtension
        for index in 1...1000 {
            let name = stem + (index == 1 ? "" : " \(index)") + suffix
            let target = directory.appendingPathComponent(name)
            do {
                try manager.copyItem(at: file, to: target)
                return target
            } catch CocoaError.fileWriteFileExists { continue }
        }
        throw CocoaError(.fileWriteFileExists)
    }

    func pick(in host: UIViewController) async throws -> Any {
        guard selection == nil, host.presentedViewController == nil else { throw URLError(.cancelled) }
        return try await withCheckedThrowingContinuation { continuation in
            selection = continuation
            let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.data], asCopy: true)
            picker.delegate = self
            host.present(picker, animated: true)
        }
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        selection?.resume(returning: ["success": false])
        selection = nil
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        defer { selection = nil }
        do {
            guard let source = urls.first else { throw URLError(.cancelled) }
            let result = try copy(source, stem: source.deletingPathExtension().lastPathComponent)
            selection?.resume(returning: ["success": true, "path": path(result), "imported": true] as JSON)
        } catch { selection?.resume(throwing: error) }
    }

    func share(_ requested: String, in host: UIViewController) throws -> Bool {
        guard let file = try files().first(where: { path($0) == requested }),
              host.presentedViewController == nil, host.view.window != nil else { return false }
        let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
        if let popover = sheet.popoverPresentationController {
            popover.sourceView = host.view
            popover.sourceRect = CGRect(x: host.view.bounds.midX, y: host.view.bounds.midY, width: 1, height: 1)
            popover.permittedArrowDirections = []
        }
        host.present(sheet, animated: true)
        return true
    }

    func open(_ input: [String: String], in host: UIViewController) throws -> Bool {
        guard let requested = input["path"],
              let file = try files().first(where: { path($0) == requested }),
              QLPreviewController.canPreview(file as NSURL),
              let viewer = DocumentViewer(file: file, labels: input) else { return false }
        if let picker = host.presentedViewController as? UIDocumentPickerViewController {
            picker.dismiss(animated: true) { host.present(viewer, animated: true) }
        } else {
            guard host.presentedViewController == nil, host.view.window != nil else { return false }
            host.present(viewer, animated: true)
        }
        return true
    }
}

// Keep navigation outside Quick Look so its immersive mode cannot hide the exit.
// Each presentation owns its data source, including while account state changes.
@MainActor
private final class DocumentViewer: UIViewController, QLPreviewControllerDataSource {
    private let file: URL
    private let back: String
    private let readOnly: String
    private let content = UIView()

    init?(file: URL, labels: [String: String]) {
        guard let back = labels["back"], let readOnly = labels["readOnly"] else { return nil }
        self.file = file
        self.back = back
        self.readOnly = readOnly
        super.init(nibName: nil, bundle: nil)
        if labels["scheme"] == "dark" { overrideUserInterfaceStyle = .dark }
        if labels["scheme"] == "light" { overrideUserInterfaceStyle = .light }
        modalPresentationStyle = .pageSheet
        sheetPresentationController?.prefersGrabberVisible = true
    }

    required init?(coder: NSCoder) { nil }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        let toolbar = UIView()
        let button = UIButton(type: .custom)
        let symbol = UIImage.SymbolConfiguration(pointSize: 16, weight: .medium)
        button.setImage(UIImage(systemName: "chevron.backward", withConfiguration: symbol), for: .normal)
        button.tintColor = .secondaryLabel
        button.accessibilityLabel = back
        button.addTarget(self, action: #selector(close), for: .touchUpInside)

        let name = UILabel()
        name.text = file.lastPathComponent
        name.lineBreakMode = .byTruncatingMiddle
        name.font = .systemFont(ofSize: 15, weight: .medium)
        let status = UILabel()
        status.text = readOnly
        status.font = .systemFont(ofSize: 13)
        status.textColor = .secondaryLabel
        status.setContentCompressionResistancePriority(.required, for: .horizontal)
        let heading = UIStackView(arrangedSubviews: [name, status])
        heading.alignment = .center
        heading.spacing = 8
        let divider = UIView()
        divider.backgroundColor = .separator
        for item in [button, heading, divider] {
            item.translatesAutoresizingMaskIntoConstraints = false
            toolbar.addSubview(item)
        }
        toolbar.translatesAutoresizingMaskIntoConstraints = false
        content.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(toolbar)
        view.addSubview(content)
        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            toolbar.topAnchor.constraint(equalTo: safe.topAnchor, constant: 8),
            toolbar.leadingAnchor.constraint(equalTo: safe.leadingAnchor),
            toolbar.trailingAnchor.constraint(equalTo: safe.trailingAnchor),
            toolbar.heightAnchor.constraint(equalToConstant: 48),
            button.leadingAnchor.constraint(equalTo: toolbar.leadingAnchor, constant: 6),
            button.centerYAnchor.constraint(equalTo: toolbar.centerYAnchor),
            button.widthAnchor.constraint(equalToConstant: 44),
            button.heightAnchor.constraint(equalToConstant: 44),
            heading.centerXAnchor.constraint(equalTo: toolbar.centerXAnchor),
            heading.centerYAnchor.constraint(equalTo: toolbar.centerYAnchor),
            heading.leadingAnchor.constraint(greaterThanOrEqualTo: button.trailingAnchor, constant: 6),
            divider.leadingAnchor.constraint(equalTo: toolbar.leadingAnchor),
            divider.trailingAnchor.constraint(equalTo: toolbar.trailingAnchor),
            divider.bottomAnchor.constraint(equalTo: toolbar.bottomAnchor),
            divider.heightAnchor.constraint(equalToConstant: 1 / traitCollection.displayScale),
            content.topAnchor.constraint(equalTo: toolbar.bottomAnchor),
            content.bottomAnchor.constraint(equalTo: safe.bottomAnchor),
            content.leadingAnchor.constraint(equalTo: safe.leadingAnchor),
            content.trailingAnchor.constraint(equalTo: safe.trailingAnchor)
        ])

        let child = QLPreviewController()
        child.dataSource = self
        addChild(child)
        child.view.frame = content.bounds
        child.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        content.addSubview(child.view)
        child.didMove(toParent: self)
    }

    @objc private func close() { dismiss(animated: true) }

    func numberOfPreviewItems(in controller: QLPreviewController) -> Int { 1 }
    func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem {
        file as NSURL
    }
}
