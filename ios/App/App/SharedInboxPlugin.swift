import Foundation
import Capacitor

/// Hands anything the Share Extension dropped into the App Group "Inbox" to the web app.
/// JS: SharedInbox.getPending() -> { items: [{ id, kind: "image", data: <base64 jpeg> } | { id, kind: "text", text }] }
///     SharedInbox.clear({ ids }) removes the files once the web app has them.
@objc(SharedInboxPlugin)
public class SharedInboxPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SharedInboxPlugin"
    public let jsName = "SharedInbox"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getPending", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clear", returnType: CAPPluginReturnPromise),
    ]

    private let groupId = "group.uk.getcurated.app"
    private var inbox: URL? {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: groupId)?.appendingPathComponent("Inbox", isDirectory: true)
    }

    @objc func getPending(_ call: CAPPluginCall) {
        guard let dir = inbox, let files = try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil) else {
            call.resolve(["items": []]); return
        }
        var items: [[String: Any]] = []
        for f in files.sorted(by: { $0.lastPathComponent < $1.lastPathComponent }) {
            let id = f.lastPathComponent
            switch f.pathExtension.lowercased() {
            case "jpg", "jpeg", "png":
                if let d = try? Data(contentsOf: f) { items.append(["id": id, "kind": "image", "data": d.base64EncodedString()]) }
            case "txt":
                if let t = try? String(contentsOf: f, encoding: .utf8) { items.append(["id": id, "kind": "text", "text": t]) }
            default: break
            }
        }
        call.resolve(["items": items])
    }

    @objc func clear(_ call: CAPPluginCall) {
        guard let dir = inbox else { call.resolve(); return }
        for id in call.getArray("ids", String.self) ?? [] {
            // ids are bare file names written by the extension; refuse anything with a path in it
            if id.contains("/") || id.contains("..") { continue }
            try? FileManager.default.removeItem(at: dir.appendingPathComponent(id))
        }
        call.resolve()
    }
}
