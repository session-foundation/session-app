#import "NotificationFields.h"

@implementation SessionNotificationFields

+ (NSString*)idKey {
    return @"session_id";
}

+ (NSString*)messageKey {
    return @"session_message";
}

+ (NSString*)kindKey {
    return @"session_kind";
}

+ (NSString*)messageCategory {
    return @"session-message";
}

+ (void)fill:(UNMutableNotificationContent*)content
              kind:(NSString*)kind
            thread:(NSString*)thread
    notificationId:(NSString*)notificationId
         messageId:(NSNumber*)messageId {
    const BOOL message = [kind isEqualToString:@"message"];
    content.threadIdentifier = thread;
    if (message)
        content.categoryIdentifier = self.messageCategory;
    NSMutableDictionary* info =
            [content.userInfo mutableCopy] ?: [NSMutableDictionary dictionary];
    info[self.kindKey] = kind;
    info[self.idKey] = notificationId;
    if (message && messageId)
        info[self.messageKey] = messageId;
    content.userInfo = info;
}

@end
