import UIKit
import UniformTypeIdentifiers

/// Curated share extension. Appears in the iOS share sheet for screenshots/images and links
/// (e.g. a TikTok or Instagram link). It saves what was shared into the shared App Group folder
/// "Inbox"; the Curated app picks it up (SharedInboxPlugin) next time it opens and feeds it into
/// the normal capture flow. Nothing is uploaded from here.
final class ShareViewController: UIViewController {
    private let groupId = "group.uk.getcurated.app"
    private let label = UILabel()
    private let spinner = UIActivityIndicatorView(style: .medium)

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 250 / 255, green: 247 / 255, blue: 242 / 255, alpha: 1)
        label.text = "Saving to Curated…"
        label.font = .systemFont(ofSize: 17, weight: .semibold)
        label.textColor = UIColor(red: 58 / 255, green: 11 / 255, blue: 20 / 255, alpha: 1)
        label.translatesAutoresizingMaskIntoConstraints = false
        spinner.translatesAutoresizingMaskIntoConstraints = false
        spinner.startAnimating()
        view.addSubview(label); view.addSubview(spinner)
        NSLayoutConstraint.activate([
            label.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            label.widthAnchor.constraint(lessThanOrEqualTo: view.widthAnchor, constant: -48),
            label.centerYAnchor.constraint(equalTo: view.centerYAnchor, constant: 14),
            spinner.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            spinner.bottomAnchor.constraint(equalTo: label.topAnchor, constant: -12),
        ])
        process()
    }

    private var inbox: URL? {
        guard let base = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: groupId) else { return nil }
        let dir = base.appendingPathComponent("Inbox", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }

    private func process() {
        let items = (extensionContext?.inputItems as? [NSExtensionItem]) ?? []
        let providers = items.flatMap { $0.attachments ?? [] }
        let group = DispatchGroup()
        let lock = NSLock()
        var saved = 0
        func didSave() { lock.lock(); saved += 1; lock.unlock() }

        var tookImage = false
        for p in providers {
            if !tookImage, p.hasItemConformingToTypeIdentifier(UTType.image.identifier) {
                tookImage = true
                group.enter()
                p.loadItem(forTypeIdentifier: UTType.image.identifier, options: nil) { [weak self] item, _ in
                    defer { group.leave() }
                    guard let self else { return }
                    var image: UIImage?
                    if let url = item as? URL, let d = try? Data(contentsOf: url) { image = UIImage(data: d) }
                    else if let img = item as? UIImage { image = img }
                    else if let d = item as? Data { image = UIImage(data: d) }
                    guard let img = image, let jpeg = self.downscaledJPEG(img), let dir = self.inbox else { return }
                    let file = dir.appendingPathComponent("\(Int(Date().timeIntervalSince1970 * 1000))-\(UUID().uuidString.prefix(6)).jpg")
                    if (try? jpeg.write(to: file)) != nil { didSave() }
                }
            } else if p.hasItemConformingToTypeIdentifier(UTType.url.identifier) {
                group.enter()
                p.loadItem(forTypeIdentifier: UTType.url.identifier, options: nil) { [weak self] item, _ in
                    defer { group.leave() }
                    if let url = item as? URL, self?.writeText(url.absoluteString) == true { didSave() }
                }
            } else if p.hasItemConformingToTypeIdentifier(UTType.plainText.identifier) {
                group.enter()
                p.loadItem(forTypeIdentifier: UTType.plainText.identifier, options: nil) { [weak self] item, _ in
                    defer { group.leave() }
                    if let t = item as? String, self?.writeText(t) == true { didSave() }
                }
            }
        }
        group.notify(queue: .main) { [weak self] in self?.finish(saved: saved > 0) }
    }

    private func writeText(_ text: String) -> Bool {
        guard let dir = inbox else { return false }
        let file = dir.appendingPathComponent("\(Int(Date().timeIntervalSince1970 * 1000))-\(UUID().uuidString.prefix(6)).txt")
        return (try? text.write(to: file, atomically: true, encoding: .utf8)) != nil
    }

    /// Screenshots can be large; keep the longest side at 1600px so the hand-off to the app is light.
    private func downscaledJPEG(_ image: UIImage) -> Data? {
        let longest = max(image.size.width, image.size.height)
        let scale = longest > 1600 ? 1600 / longest : 1
        if scale == 1 { return image.jpegData(compressionQuality: 0.85) }
        let size = CGSize(width: image.size.width * scale, height: image.size.height * scale)
        let format = UIGraphicsImageRendererFormat.default(); format.scale = 1
        return UIGraphicsImageRenderer(size: size, format: format).image { _ in image.draw(in: CGRect(origin: .zero, size: size)) }.jpegData(compressionQuality: 0.85)
    }

    private func finish(saved: Bool) {
        spinner.stopAnimating()
        label.text = saved ? "Saved to Curated ✓\nOpen Curated to add it" : "Couldn't save that. Try a screenshot or a TikTok link."
        label.numberOfLines = 0; label.textAlignment = .center
        if saved { openHostApp() }
        DispatchQueue.main.asyncAfter(deadline: .now() + (saved ? 1.6 : 2.2)) { [weak self] in
            self?.extensionContext?.completeRequest(returningItems: [], completionHandler: nil)
        }
    }

    /// Best effort: bring Curated to the front so the shared item is picked up straight away.
    /// Share extensions have no public API for this, so walk the responder chain to the
    /// UIApplication and call open(_:options:completionHandler:) with all three arguments
    /// (perform(_:with:with:) can't pass a third, which would crash). If it doesn't work the
    /// item is still safe in the Inbox and is imported next time the app opens.
    private func openHostApp() {
        guard let url = URL(string: "curated://shared") else { return }
        let selector = NSSelectorFromString("openURL:options:completionHandler:")
        typealias OpenFn = @convention(c) (AnyObject, Selector, URL, NSDictionary, AnyObject?) -> Void
        var responder: UIResponder? = self
        while let r = responder {
            if String(describing: type(of: r)) == "UIApplication", r.responds(to: selector) {
                let imp = r.method(for: selector)
                let fn = unsafeBitCast(imp, to: OpenFn.self)
                fn(r, selector, url, [:], nil)
                return
            }
            responder = r.next
        }
    }
}
