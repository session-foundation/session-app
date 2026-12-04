#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

/// The bridge's notification rules (`session_bridge/notification_text.hpp`), which the extension
/// and Android's push handler follow too, for the Swift side of this module.
NS_SWIFT_NAME(NotificationText)
@interface SessionNotificationText : NSObject

/// What a notification says: its title, then its body. `kind` is `message`, `request` or
/// anything else.
+ (NSArray<NSString*>*)titleAndBodyForKind:(NSString*)kind
                                    sender:(nullable NSString*)sender
                                      body:(nullable NSString*)body
                               attachments:(NSInteger)attachments
                                   appName:(NSString*)appName
                                   generic:(NSString*)generic
                                   request:(NSString*)request
                           attachmentsWord:(NSString*)attachmentsWord
                            attachmentWord:(nullable NSString*)attachmentWord;

/// The catalogue's code for a device language among `codes`, or nil where it has none.
+ (nullable NSString*)catalogueCodeForLanguage:(NSString*)language
                                        region:(NSString*)region
                                        script:(NSString*)script
                                         codes:(NSArray<NSString*>*)codes
    NS_SWIFT_NAME(catalogueCode(language:region:script:codes:));

@end

NS_ASSUME_NONNULL_END
