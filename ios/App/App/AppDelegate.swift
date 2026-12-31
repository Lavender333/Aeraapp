import UIKit
import Capacitor
import AuthenticationServices
import CryptoKit
import StoreKit

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // Override point for customization after application launch.
        return true
    }

    func applicationWillResignActive(_ application: UIApplication) {
        // Sent when the application is about to move from active to inactive state. This can occur for certain types of temporary interruptions (such as an incoming phone call or SMS message) or when the user quits the application and it begins the transition to the background state.
        // Use this method to pause ongoing tasks, disable timers, and invalidate graphics rendering callbacks. Games should use this method to pause the game.
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        // Use this method to release shared resources, save user data, invalidate timers, and store enough application state information to restore your application to its current state in case it is terminated later.
        // If your application supports background execution, this method is called instead of applicationWillTerminate: when the user quits.
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        // Called as part of the transition from the background to the active state; here you can undo many of the changes made on entering the background.
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        // Restart any tasks that were paused (or not yet started) while the application was inactive. If the application was previously in the background, optionally refresh the user interface.
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        NotificationCenter.default.post(name: .capacitorDidRegisterForRemoteNotifications, object: deviceToken)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        NotificationCenter.default.post(name: .capacitorDidFailToRegisterForRemoteNotifications, object: error)
    }

    func applicationWillTerminate(_ application: UIApplication) {
        // Called when the application is about to terminate. Save data if appropriate. See also applicationDidEnterBackground:.
    }

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        // Called when the app was launched with a url. Feel free to add additional processing here,
        // but if you want the App API to support tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        // Called when the app was launched with an activity, including Universal Links.
        // Feel free to add additional processing here, but if you want the App API to support
        // tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
    }

}


// Local Capacitor bridge for native authentication and StoreKit eligibility.
class AeraBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(AeraApplePlugin())
    }
}

@objc(AeraApplePlugin)
public class AeraApplePlugin: CAPPlugin, CAPBridgedPlugin,
    ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
    public let identifier = "AeraApplePlugin"
    public let jsName = "AeraApple"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "signIn", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "trialEligibility", returnType: CAPPluginReturnPromise)
    ]
    private var pendingCall: CAPPluginCall?
    private var rawNonce: String?
    private var authorizationController: ASAuthorizationController?
    private var presentationWindow: UIWindow?

    @objc func signIn(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.pendingCall == nil else {
                call.reject("Apple sign-in is already in progress.")
                return
            }
            guard let window = self.bridge?.viewController?.view.window else {
                call.reject("Apple sign-in is unavailable at the moment.")
                return
            }
            // UUIDs use secure system randomness; a fresh nonce prevents replay.
            let nonce = UUID().uuidString + UUID().uuidString
            let hash = SHA256.hash(data: Data(nonce.utf8)).map { String(format: "%02x", $0) }.joined()
            self.pendingCall = call
            self.rawNonce = nonce
            self.presentationWindow = window
            let request = ASAuthorizationAppleIDProvider().createRequest()
            request.requestedScopes = [.fullName, .email]
            request.nonce = hash
            let controller = ASAuthorizationController(authorizationRequests: [request])
            controller.delegate = self
            controller.presentationContextProvider = self
            self.authorizationController = controller
            controller.performRequests()
        }
    }

    public func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        presentationWindow ?? ASPresentationAnchor()
    }

    private func clearAuthorization() {
        pendingCall = nil
        rawNonce = nil
        authorizationController = nil
        presentationWindow = nil
    }

    public func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        guard let call = pendingCall else { return }
        defer { clearAuthorization() }
        guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
              let tokenData = credential.identityToken,
              let token = String(data: tokenData, encoding: .utf8),
              let nonce = rawNonce else {
            call.reject("Apple did not return a valid identity token.")
            return
        }
        var result: [String: Any] = ["identityToken": token, "nonce": nonce]
        if let name = credential.fullName {
            let fullName = PersonNameComponentsFormatter().string(from: name)
            if !fullName.isEmpty { result["fullName"] = fullName }
        }
        call.resolve(result)
    }

    public func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        guard let call = pendingCall else { return }
        defer { clearAuthorization() }
        if (error as? ASAuthorizationError)?.code == .canceled {
            call.reject("Apple sign-in was canceled.", "APPLE_CANCELLED")
        } else {
            call.reject("Apple sign-in is unavailable. Please try again.", "APPLE_SIGN_IN_FAILED")
        }
    }

    @objc func trialEligibility(_ call: CAPPluginCall) {
        guard let id = call.getString("productId") else {
            call.reject("Missing subscription product identifier.")
            return
        }
        Task {
            do {
                let products = try await Product.products(for: [id])
                guard let subscription = products.first(where: { $0.id == id })?.subscription else {
                    call.resolve(["eligible": false])
                    return
                }
                let eligible = await subscription.isEligibleForIntroOffer
                call.resolve(["eligible": eligible])
            } catch {
                call.reject("Unable to check trial eligibility.")
            }
        }
    }
}
