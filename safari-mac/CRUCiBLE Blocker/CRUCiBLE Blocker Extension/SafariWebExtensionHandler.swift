// ============================================================================
// SafariWebExtensionHandler.swift v1.0.0 — app link for the Safari blocker on the Mac (one sign-in)
// Purpose: The extension's crucible/bridge.js asks "signed in? blocker on?" via native messaging. Safari routes
//          that here. The answer comes from the same two files the CRUCiBLE SECURiTY desktop app writes for the
//          Chrome connector (desktop/bridge/host.js): account-status.json and protection.json — signed-in yes/no,
//          email, paid, the Blocker switch and the allowed sites. Never a password or login token.
//          The check-in (last seen, version, blocked count) is written to blocker/safari.json for the app.
//          No desktop app on this Mac -> no reply the extension accepts -> it uses its own sign-in.
// Author:  CRUCiBLE CAPiTAL SYSTEMS LLC (Claude Fable 5.2 for Wyatt Shaw), 2026-12-16 · License: GPLv3
// Replaces: the converter's echo template · Deactivate-safe: yes (switch the extension off in Safari)
// ============================================================================
import Foundation
import SafariServices

final class SafariWebExtensionHandler: NSObject, NSExtensionRequestHandling {
    private static let maxBytes = 64 * 1024

    /// The real home folder (inside the sandbox NSHomeDirectory() is the container).
    private static var dataDir: URL {
        let home = getpwuid(getuid()).flatMap { $0.pointee.pw_dir }.map { String(cString: $0) } ?? NSHomeDirectory()
        return URL(fileURLWithPath: home).appendingPathComponent("Library/Application Support/Crucible Security")
    }

    private static func readJSON(_ url: URL) -> [String: Any]? {
        guard let attr = try? FileManager.default.attributesOfItem(atPath: url.path),
              attr[.type] as? FileAttributeType == .typeRegular,
              (attr[.size] as? Int ?? Int.max) <= maxBytes,
              let data = try? Data(contentsOf: url),
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return nil }
        return obj
    }

    func beginRequest(with context: NSExtensionContext) {
        let item = context.inputItems.first as? NSExtensionItem
        let msg = item?.userInfo?[SFExtensionMessageKey] as? [String: Any]
        let dir = Self.dataDir
        var reply: [String: Any] = [:]          // empty = "no app": the extension falls back to its own sign-in
        if let acct = Self.readJSON(dir.appendingPathComponent("account-status.json")) {
            let prot = Self.readJSON(dir.appendingPathComponent("protection.json")) ?? [:]
            let signedIn = acct["signed_in"] as? Bool == true
            let paid = signedIn && acct["paid"] as? Bool == true
            let enabled = prot["blocker_enabled"] as? Bool == true && acct["paid"] as? Bool == true
            let allow = (prot["allow_sites"] as? [Any] ?? []).compactMap { $0 as? String }
                .filter { $0.count <= 253 && $0.range(of: "^[a-z0-9.-]+$", options: .regularExpression) != nil }
            reply = [
                "app": "crucible-security",
                "signed_in": signedIn,
                "email": signedIn ? String((acct["email"] as? String ?? "").prefix(254)) : "",
                "enabled": enabled,
                "paid": paid,
                "allow": Array(allow.prefix(500)),
            ]
            if msg?["what"] as? String == "hello" {
                var rec: [String: Any] = [
                    "browser": "safari",
                    "last_seen": Int(Date().timeIntervalSince1970 * 1000),
                    "version": String((msg?["version"] as? String ?? "").prefix(32)),
                    "gate_open": signedIn && enabled,
                ]
                if let b = msg?["blocked"] as? Int, b >= 0 { rec["blocked"] = b } else { rec["blocked"] = NSNull() }
                let bdir = dir.appendingPathComponent("blocker")
                try? FileManager.default.createDirectory(at: bdir, withIntermediateDirectories: true,
                                                         attributes: [.posixPermissions: 0o700])
                if let data = try? JSONSerialization.data(withJSONObject: rec) {
                    let f = bdir.appendingPathComponent("safari.json")
                    try? data.write(to: f, options: .atomic)        // best-effort; the answer still goes back
                    try? FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: f.path)
                }
            }
        }
        let response = NSExtensionItem()
        response.userInfo = [SFExtensionMessageKey: reply]
        context.completeRequest(returningItems: [response], completionHandler: nil)
    }
}
