#import "NotificationText.h"

#include <session_bridge/notification_text.hpp>

namespace {

std::string utf8(NSString* s) {
    return s.UTF8String ? std::string{s.UTF8String} : std::string{};
}

std::optional<std::string> optional_utf8(NSString* _Nullable s) {
    return s ? std::optional<std::string>{utf8(s)} : std::nullopt;
}

NSString* ns(const std::string& s) {
    return [[NSString alloc] initWithBytes:s.data() length:s.size() encoding:NSUTF8StringEncoding]
               ?: @"";
}

}  // namespace

@implementation SessionNotificationText

+ (NSArray<NSString*>*)titleAndBodyForKind:(NSString*)kind
                                    sender:(NSString*)sender
                                      body:(NSString*)body
                               attachments:(NSInteger)attachments
                                   appName:(NSString*)appName
                                   generic:(NSString*)generic
                                   request:(NSString*)request
                           attachmentsWord:(NSString*)attachmentsWord
                            attachmentWord:(NSString*)attachmentWord {
    session_bridge::NotificationWords words{
            utf8(appName),
            utf8(generic),
            utf8(request),
            utf8(attachmentsWord),
            optional_utf8(attachmentWord)};
    auto said = session_bridge::notification_text(
            utf8(kind),
            optional_utf8(sender),
            optional_utf8(body),
            static_cast<int>(attachments),
            words);
    return @[ ns(said.title), ns(said.body) ];
}

+ (NSString*)catalogueCodeForLanguage:(NSString*)language
                               region:(NSString*)region
                               script:(NSString*)script
                                codes:(NSArray<NSString*>*)codes {
    std::vector<std::string> list;
    for (NSString* code in codes)
        list.push_back(utf8(code));
    auto found = session_bridge::catalogue_code(utf8(language), utf8(region), utf8(script), list);
    return found ? ns(*found) : nil;
}

@end
