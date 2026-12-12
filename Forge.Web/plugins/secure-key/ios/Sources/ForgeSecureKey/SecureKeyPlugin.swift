import Capacitor
import Foundation
import Security

/// Keeps one secret (your Claude API key) in the Keychain: readable after the phone's first unlock, never synced to
/// iCloud or restored to another device. get answers { value } (null when there's none); set and remove answer nothing.
@objc(SecureKeyPlugin)
public class SecureKeyPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SecureKeyPlugin"
    public let jsName = "SecureKey"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "get", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "remove", returnType: CAPPluginReturnPromise)
    ]

    private let item: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "forge",
        kSecAttrAccount as String: "claude-api-key"
    ]

    @objc func get(_ call: CAPPluginCall) {
        var query = item
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: AnyObject?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        if status == errSecSuccess, let data = result as? Data, let value = String(data: data, encoding: .utf8) {
            call.resolve(["value": value])
        } else if status == errSecItemNotFound {
            call.resolve(["value": NSNull()])
        } else {
            call.reject("Couldn't read your Claude API key from the Keychain.")
        }
    }

    // Replaces any key already saved.
    @objc func set(_ call: CAPPluginCall) {
        guard let value = call.getString("value") else {
            call.reject("No key to save.")
            return
        }
        SecItemDelete(item as CFDictionary)
        var add = item
        add[kSecValueData as String] = Data(value.utf8)
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        if SecItemAdd(add as CFDictionary, nil) == errSecSuccess {
            call.resolve()
        } else {
            call.reject("Couldn't save your Claude API key to the Keychain.")
        }
    }

    @objc func remove(_ call: CAPPluginCall) {
        let status = SecItemDelete(item as CFDictionary)
        if status == errSecSuccess || status == errSecItemNotFound {
            call.resolve()
        } else {
            call.reject("Couldn't remove your Claude API key from the Keychain.")
        }
    }
}
