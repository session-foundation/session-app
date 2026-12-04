import ExpoModulesCore
import UserNotifications
import notify

/// APNs registration, the notification settings, and what the notification extension shares with
/// the app, for JavaScript. The same names as the Android module's, where the two do the same.
public class SessionPushModule: Module {
  /// The registration for the extension's "stored" signal, while JavaScript listens for it.
  private var storedToken: Int32?

  public func definition() -> ModuleDefinition {
    Name("SessionPush")
    Events("onTokenChange", "onTap", "onAction", "onExtensionStored")

    /// Every iOS build has APNs behind it; whether a token comes is answered by `token`.
    Constant("available") { true }

    /// Asks to show notifications (iOS asks once and answers from then on), registers with APNs,
    /// and answers the token and its service, or null. A token is answered even when notifications
    /// may not be shown: the extension still runs, and they can be allowed later in Settings.
    // The APNs token and its service. Permission to show notifications is asked for separately,
    // whatever the delivery mode (`requestPermission`): a token is no use without it, but costs
    // nothing, and permission can be given later in Settings without registering again.
    AsyncFunction("token") { (promise: Promise) in
      PushToken.wait { token in
        promise.resolve(token.map { ["service": PushToken.service, "token": $0] })
      }
      DispatchQueue.main.async { UIApplication.shared.registerForRemoteNotifications() }
    }

    // Asks to show notifications, which iOS does only while nothing has been decided, and answers
    // whether they may be shown.
    AsyncFunction("requestPermission") { (promise: Promise) in
      UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .badge, .sound]) {
        granted, error in
        if let error {
          PushToken.log.error(
            "notification authorization failed: \(error.localizedDescription, privacy: .public)")
        }
        promise.resolve(granted)
      }
    }

    AsyncFunction("notificationsAllowed") { (promise: Promise) in
      UNUserNotificationCenter.current().getNotificationSettings { settings in
        let status = settings.authorizationStatus
        promise.resolve(status == .authorized || status == .provisional || status == .ephemeral)
      }
    }

    /// Whether Background App Refresh is on for the app, which Periodic, and Instant's backup
    /// checks, depend on. Off when the person turned it off or the phone is in Low Power Mode.
    AsyncFunction("backgroundRefreshOn") { () -> Bool in
      await MainActor.run { UIApplication.shared.backgroundRefreshStatus == .available }
    }

    /// The words the extension builds notifications from, in the app's language.
    Function("setStrings") { (strings: [String: String]) in
      AppGroup.defaults?.set(strings, forKey: AppGroup.wordsKey)
      // The actions' titles are words too.
      NotificationPresenter.registerCategories()
    }

    /// Carries out a notification's action that `onAction` handed over, on the app's Client, which
    /// JavaScript has opened for it (`BridgeAction`), and takes down what it made stale. Answers
    /// whether it is done; `finishAction` ends it after.
    AsyncFunction("act") { (token: String, deadlineMs: Int, promise: Promise) in
      NotificationPresenter.shared.action(token) { action in
        guard let action else {
          promise.resolve(false)
          return
        }
        DispatchQueue.global(qos: .userInitiated).async {
          let result = BridgeAction.run(
            conversation: action.conversation, reply: action.reply,
            markRead: action.markRead, deadlineMs: deadlineMs)
          if !result.stale.isEmpty { takeDown(result.stale) }
          promise.resolve(result.done)
        }
      }
    }

    /// Ends a notification's action that `onAction` handed over: see `NotificationPresenter`.
    Function("finishAction") { (token: String, done: Bool) in
      NotificationPresenter.shared.finishAction(token, done: done)
    }

    Function("setOpenConversation") { (id: String?) in
      NotificationPresenter.shared.openConversation = id
      AppGroup.setOpenConversation(id)
    }

    Function("setSoundWhenOpen") { (on: Bool) in
      NotificationPresenter.shared.soundWhenOpen = on
    }

    /// The sound notifications play, which the extension reads: see `AppGroup.setSound`.
    Function("setSound") { (name: String) in
      AppGroup.setSound(name)
    }

    /// A notification for a message that arrived while the app runs (`IncomingNotification`),
    /// written as the extension writes a push's, so the two look the same and a later removal
    /// finds either by its id.
    Function("post") { (notification: [String: Any]) in
      guard let id = notification["id"] as? String else { return }
      let request = notification["kind"] as? String == "request"
      let content = UNMutableNotificationContent()
      let said = NotificationText.titleAndBody(
        forKind: request ? "request" : "message",
        sender: notification["sender"] as? String,
        body: notification["body"] as? String,
        attachments: notification["attachments"] as? Int ?? 0,
        appName: AppGroup.word("appName"),
        generic: AppGroup.word("generic"),
        request: AppGroup.word("request"),
        attachmentsWord: AppGroup.word("attachments"),
        attachmentWord: (notification["attachment"] as? String).map(AppGroup.word))
      content.title = said[0]
      content.body = said[1]
      NotificationFields.fill(
        content, kind: request ? "message_request" : "message",
        thread: notification["thread"] as? String ?? "", id: id,
        message: (notification["messageId"] as? NSNumber).map { NSNumber(value: $0.int64Value) })
      DispatchQueue.main.async {
        content.sound = AppGroup.sound(
          inFront: UIApplication.shared.applicationState == .active)
        UNUserNotificationCenter.current().add(
          UNNotificationRequest(identifier: id, content: content, trigger: nil))
      }
    }

    /// Takes down notifications by id, the app's and the extension's: see `takeDown`.
    Function("remove") { (ids: [String]) in takeDown(ids) }

    /// The app icon's count.
    AsyncFunction("setBadgeCount") { (count: Int) in
      if #available(iOS 16.0, *) {
        try? await UNUserNotificationCenter.current().setBadgeCount(count)
      } else {
        await MainActor.run { UIApplication.shared.applicationIconBadgeNumber = count }
      }
    }

    /// A sample notification, now, replacing the previous one.
    AsyncFunction("preview") { (title: String, body: String, promise: Promise) in
      let content = UNMutableNotificationContent()
      content.title = title
      content.body = body
      content.sound = AppGroup.soundInFront()
      let request = UNNotificationRequest(identifier: "preview", content: content, trigger: nil)
      UNUserNotificationCenter.current().add(request) { error in
        if let error {
          promise.reject("ERR_PREVIEW", error.localizedDescription)
        } else {
          promise.resolve(nil)
        }
      }
    }

    // Each event is handed over once something listens for that event itself. A tap or an action
    // that launched the app is held by `NotificationPresenter` until then, and a listener for any
    // other event, which the store adds long before the shell listens for taps, would flush it
    // with nobody there to receive it.
    OnStartObserving("onTokenChange") {
      PushToken.onChange = { [weak self] in self?.sendEvent("onTokenChange") }
    }
    OnStopObserving("onTokenChange") { PushToken.onChange = nil }

    OnStartObserving("onAction") {
      NotificationPresenter.shared.onAction = { [weak self] action in
        self?.sendEvent("onAction", ["token": action.token])
      }
    }
    OnStopObserving("onAction") { NotificationPresenter.shared.onAction = nil }

    OnStartObserving("onTap") {
      NotificationPresenter.shared.onTap = { [weak self] tap in
        switch tap {
        case .conversation(let id, let message):
          let landOn: Any = message.map { NSNumber(value: $0) } ?? NSNull()
          self?.sendEvent("onTap", ["conversation": id, "message": landOn])
        case .requests: self?.sendEvent("onTap", ["conversation": NSNull(), "message": NSNull()])
        }
      }
    }
    OnStopObserving("onTap") { NotificationPresenter.shared.onTap = nil }

    // The notification extension stored a message, which the app's open Client will never be told
    // of: its own receive finds it already there.
    OnStartObserving("onExtensionStored") {
      guard let group = Bundle.main.object(forInfoDictionaryKey: "SessionAppGroup") as? String,
        self.storedToken == nil
      else { return }
      var token: Int32 = 0
      let status = notify_register_dispatch("\(group).stored", &token, .main) { [weak self] _ in
        self?.sendEvent("onExtensionStored")
      }
      if status == NOTIFY_STATUS_OK { self.storedToken = token }
    }
    OnStopObserving("onExtensionStored") {
      if let token = self.storedToken { notify_cancel(token) }
      self.storedToken = nil
    }
  }

}

/// Takes down notifications by id: the app's under their ids, and the extension's under the names
/// iOS gave them, found by the id in their userInfo.
private func takeDown(_ ids: [String]) {
  let center = UNUserNotificationCenter.current()
  center.removeDeliveredNotifications(withIdentifiers: ids)
  let stale = Set(ids)
  center.getDeliveredNotifications { shown in
    let names = shown.filter {
      guard let id = $0.request.content.userInfo[NotificationFields.idKey] as? String
      else { return false }
      return stale.contains(id)
    }.map { $0.request.identifier }
    if !names.isEmpty { center.removeDeliveredNotifications(withIdentifiers: names) }
  }
}
