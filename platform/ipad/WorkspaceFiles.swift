import AVFoundation
import CryptoKit
import CoreText
import Vision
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

    private func write(_ data: Data, stem: String, extension ext: String) throws -> String {
        guard !data.isEmpty, data.count <= 24 * 1024 * 1024, !stem.isEmpty, stem.utf8.count <= 240,
              !stem.hasPrefix("."), !stem.contains("/"), !stem.contains("\\"),
              stem.rangeOfCharacter(from: .controlCharacters) == nil else { throw URLError(.badURL) }
        let temporary = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString).appendingPathExtension(ext)
        try data.write(to: temporary, options: [.withoutOverwriting, .completeFileProtection])
        defer { try? FileManager.default.removeItem(at: temporary) }
        return path(try copy(temporary, stem: stem))
    }

    func skillText(_ requested: String) throws -> String {
        guard let file = try files().first(where: { path($0) == requested }),
              file.pathExtension.lowercased() == "md",
              let size = try file.resourceValues(forKeys: [.fileSizeKey]).fileSize, size <= 96 * 1024 else {
            throw URLError(.badURL)
        }
        return try String(contentsOf: file, encoding: .utf8)
    }

    func saveMedia(_ file: URL, video: Bool) throws -> String {
        let handle = try FileHandle(forReadingFrom: file)
        defer { try? handle.close() }
        let header = try handle.read(upToCount: 16) ?? Data()
        let ext: String
        if video && header.dropFirst(4).starts(with: Data("ftyp".utf8)) { ext = "mp4" }
        else if !video, let source = CGImageSourceCreateWithURL(file as CFURL, nil),
                let identifier = CGImageSourceGetType(source),
                let suffix = UTType(identifier as String)?.preferredFilenameExtension,
                ["jpeg", "jpg", "png", "webp", "gif"].contains(suffix) { ext = suffix }
        else { throw URLError(.cannotDecodeContentData) }
        let named = file.appendingPathExtension(ext)
        try FileManager.default.moveItem(at: file, to: named)
        defer { try? FileManager.default.removeItem(at: named) }
        return path(try copy(named, stem: "NovaPath-" + String(UUID().uuidString.prefix(8))))
    }

    func mediaThumbnail(_ requested: String) async throws -> String {
        guard let file = try files().first(where: { path($0) == requested }) else { throw URLError(.badURL) }
        let frame: CGImage
        if file.pathExtension.lowercased() == "mp4" {
            let generator = AVAssetImageGenerator(asset: AVURLAsset(url: file))
            generator.appliesPreferredTrackTransform = true
            generator.maximumSize = CGSize(width: 900, height: 900)
            frame = try await generator.image(at: .zero).image
        } else {
            let options: [CFString: Any] = [
                kCGImageSourceCreateThumbnailFromImageAlways: true,
                kCGImageSourceCreateThumbnailWithTransform: true,
                kCGImageSourceThumbnailMaxPixelSize: 900
            ]
            guard ["png", "jpeg", "jpg", "webp", "gif"].contains(file.pathExtension.lowercased()),
                  let source = CGImageSourceCreateWithURL(file as CFURL, nil),
                  let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
            else { throw URLError(.cannotDecodeContentData) }
            frame = image
        }
        guard let data = UIImage(cgImage: frame).jpegData(compressionQuality: 0.85) else { throw URLError(.cannotDecodeContentData) }
        return "data:image/jpeg;base64," + data.base64EncodedString()
    }

    func pageData(_ requested: String) throws -> Data {
        guard let file = try files().first(where: { path($0) == requested }),
              ["html", "htm"].contains(file.pathExtension.lowercased()),
              let size = try file.resourceValues(forKeys: [.fileSizeKey]).fileSize,
              size > 0, size <= 2 * 1024 * 1024 else { throw URLError(.badURL) }
        return try Data(contentsOf: file)
    }

    func saveExport(_ input: JSON) throws -> String {
        guard let stem = input["stem"] as? String, let ext = input["extension"] as? String else {
            throw URLError(.badURL)
        }
        if ext == "html", let text = input["text"] as? String, !text.isEmpty, text.count <= 200000 {
            return try write(Data(text.utf8), stem: stem, extension: ext)
        }
        if ext == "pdf", let text = input["text"] as? String, !text.isEmpty, text.count <= 200000 {
            return try write(renderPDF(text), stem: stem, extension: ext)
        }
        guard ["docx", "xlsx", "pptx", "md"].contains(ext),
              let base64 = input["base64"] as? String, base64.utf8.count <= 16 * 1024 * 1024,
              let bytes = Data(base64Encoded: base64),
              ext == "md" ? bytes.starts(with: Data("---".utf8)) : bytes.starts(with: [80, 75, 3, 4])
        else { throw URLError(.cannotDecodeContentData) }
        return try write(bytes, stem: stem, extension: ext)
    }

    private func renderPDF(_ text: String) throws -> Data {
        let body = NSMutableAttributedString(string: "")
        for line in text.components(separatedBy: .newlines) {
            let heading = line.hasPrefix("#")
            let paragraph = NSMutableParagraphStyle()
            paragraph.lineSpacing = 4
            paragraph.paragraphSpacing = heading ? 12 : 6
            let font = heading ? UIFont.boldSystemFont(ofSize: line.hasPrefix("# ") ? 22 : 16) : UIFont.systemFont(ofSize: 12)
            let content = heading ? String(line.drop(while: { $0 == "#" || $0 == " " })) : line
            body.append(NSAttributedString(string: content + "\n", attributes: [
                .font: font, .paragraphStyle: paragraph, .foregroundColor: UIColor.black
            ]))
        }
        let bounds = CGRect(x: 0, y: 0, width: 595, height: 842)
        let framesetter = CTFramesetterCreateWithAttributedString(body)
        let area = CGPath(rect: bounds.insetBy(dx: 48, dy: 48), transform: nil)
        var offset = 0
        let result = UIGraphicsPDFRenderer(bounds: bounds).pdfData { renderer in
            while offset < body.length {
                renderer.beginPage()
                let frame = CTFramesetterCreateFrame(framesetter, CFRange(location: offset, length: 0), area, nil)
                let count = CTFrameGetVisibleStringRange(frame).length
                guard count > 0 else { break }
                let context = renderer.cgContext
                context.saveGState()
                context.textMatrix = .identity
                context.translateBy(x: 0, y: bounds.height)
                context.scaleBy(x: 1, y: -1)
                CTFrameDraw(frame, context)
                context.restoreGState()
                offset += count
            }
        }
        guard offset == body.length else { throw URLError(.cannotDecodeContentData) }
        return result
    }

    // Vision is not available on every simulator. Limit the fallback to a
    // uniform border and remove only connected background, not interior details.
    nonisolated private static func removePlainBackground(_ source: CGImage) throws -> CIImage {
        let width = source.width
        let height = source.height
        guard width >= 4, height >= 4,
              let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8,
                bytesPerRow: width * 4, space: CGColorSpaceCreateDeviceRGB(),
                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue),
              let pixels = context.data?.assumingMemoryBound(to: UInt8.self) else { throw URLError(.cannotDecodeContentData) }
        context.draw(source, in: CGRect(x: 0, y: 0, width: width, height: height))
        let reference = (Int(pixels[0]), Int(pixels[1]), Int(pixels[2]))
        func matches(_ index: Int) -> Bool {
            let p = pixels + index * 4
            return p[3] > 0 && abs(Int(p[0]) - reference.0) < 30 &&
                abs(Int(p[1]) - reference.1) < 30 && abs(Int(p[2]) - reference.2) < 30
        }
        var border: [Int] = []
        let bottom = (height - 1) * width
        for x in 0..<width {
            border.append(x)
            border.append(bottom + x)
        }
        for y in 1..<(height - 1) {
            let left = y * width
            border.append(left)
            border.append(left + width - 1)
        }
        guard border.filter(matches).count * 10 >= border.count * 9 else { throw URLError(.cannotDecodeContentData) }
        var pending: [Int32] = []
        var removed = 0
        func visit(_ index: Int) {
            guard matches(index) else { return }
            let p = pixels + index * 4
            p[0] = 0; p[1] = 0; p[2] = 0; p[3] = 0
            pending.append(Int32(index))
            removed += 1
        }
        border.forEach(visit)
        while let next = pending.popLast() {
            let i = Int(next)
            if i % width > 0 { visit(i - 1) }
            if i % width < width - 1 { visit(i + 1) }
            if i >= width { visit(i - width) }
            if i < width * (height - 1) { visit(i + width) }
        }
        guard removed < width * height, let bitmap = context.makeImage() else { throw URLError(.cannotDecodeContentData) }
        return CIImage(cgImage: bitmap)
    }

    func processImage(in host: UIViewController, cutout: Bool) async throws -> String {
        guard let result = try await pick(in: host, types: [.image]) as? JSON, let name = result["path"] as? String,
              let source = try files().first(where: { path($0) == name }) else { return "" }
        let bytes = try await Task.detached(priority: .userInitiated) {
            guard let imageSource = CGImageSourceCreateWithURL(source as CFURL, nil),
                  let bitmap = CGImageSourceCreateThumbnailAtIndex(imageSource, 0, [
                    kCGImageSourceCreateThumbnailFromImageAlways: true,
                    kCGImageSourceCreateThumbnailWithTransform: true,
                    kCGImageSourceThumbnailMaxPixelSize: 4096,
                  ] as CFDictionary) else { throw URLError(.cannotDecodeContentData) }
            var image = CIImage(cgImage: bitmap)
            if cutout {
                do {
                    let handler = VNImageRequestHandler(cgImage: bitmap)
                    let request = VNGenerateForegroundInstanceMaskRequest()
                    try handler.perform([request])
                    guard let mask = request.results?.first, !mask.allInstances.isEmpty else {
                        throw URLError(.cannotDecodeContentData)
                    }
                    image = CIImage(cvPixelBuffer: try mask.generateMaskedImage(ofInstances: mask.allInstances,
                        from: handler, croppedToInstancesExtent: false))
                } catch {
                    image = try Self.removePlainBackground(bitmap)
                }
            } else {
                for filter in image.autoAdjustmentFilters() {
                    filter.setValue(image, forKey: kCIInputImageKey)
                    image = filter.outputImage ?? image
                }
                image = image.applyingFilter("CISharpenLuminance", parameters: [kCIInputSharpnessKey: 0.35])
            }
            guard let bytes = CIContext().pngRepresentation(of: image, format: .RGBA8,
                colorSpace: CGColorSpaceCreateDeviceRGB()) else { throw URLError(.cannotDecodeContentData) }
            return bytes
        }.value
        let stem = String(source.deletingPathExtension().lastPathComponent.prefix(45)) + (cutout ? "-cutout" : "-enhanced")
        return try write(bytes, stem: stem, extension: "png")
    }

    func pick(in host: UIViewController, types: [UTType] = [.data]) async throws -> Any {
        guard selection == nil, host.presentedViewController == nil else { throw URLError(.cancelled) }
        return try await withCheckedThrowingContinuation { continuation in
            selection = continuation
            let picker = UIDocumentPickerViewController(forOpeningContentTypes: types, asCopy: true)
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
