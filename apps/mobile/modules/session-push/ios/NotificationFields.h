#import <UserNotifications/UserNotifications.h>

NS_ASSUME_NONNULL_BEGIN

/// What the app and the notification extension both put on a notification, for a tap and a
/// take-down to read. Compiled into each (plugins/withNotificationService.ts copies it into the
/// extension), so that a notification from either opens and is taken down the same way.
NS_SWIFT_NAME(NotificationFields)
@interface SessionNotificationFields : NSObject

/// The userInfo key a notification's id goes under, by which it is taken down: iOS names a push's
/// notification itself, and an extension cannot rename it.
@property(class, nonatomic, readonly) NSString* idKey;
/// The userInfo key the message a tap lands on goes under.
@property(class, nonatomic, readonly) NSString* messageKey;
/// The userInfo key a notification's kind goes under: `message`, `message_request` or `generic`.
@property(class, nonatomic, readonly) NSString* kindKey;
/// The category a message's notification is posted under, which carries Mark read and Reply
/// (registered in SessionPushAppDelegateSubscriber.swift).
@property(class, nonatomic, readonly) NSString* messageCategory;

/// Sets on `content` the thread it is grouped under, a message's category, and its kind, id and,
/// for a message, the message a tap lands on, beside whatever its userInfo already holds.
+ (void)fill:(UNMutableNotificationContent*)content
              kind:(NSString*)kind
            thread:(NSString*)thread
    notificationId:(NSString*)notificationId
         messageId:(nullable NSNumber*)messageId
    NS_SWIFT_NAME(fill(_:kind:thread:id:message:));

@end

NS_ASSUME_NONNULL_END
