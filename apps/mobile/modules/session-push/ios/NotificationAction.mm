#import "NotificationAction.h"

#import <os/log.h>

#include <chrono>
#include <optional>
#include <string>
#include <string_view>

// The bridge's registry of the app's running bridge, from the bridge's own pod, which the app
// links: libsession-free, as this pod has none of libsession's include paths.
#include "AppBridge.hpp"

namespace {

std::string utf8(NSString* s) {
    return s.UTF8String ? std::string{s.UTF8String} : std::string{};
}

NSString* ns(const std::string& s) {
    return [[NSString alloc] initWithBytes:s.data() length:s.size() encoding:NSUTF8StringEncoding]
               ?: @"";
}

void log_line(std::string_view line) {
    static os_log_t handle = os_log_create("org.getsession", "notification-action");
    os_log(handle, "%{public}.*s", static_cast<int>(line.size()), line.data());
}

}  // namespace

@interface SessionBridgeActionResult ()
- (instancetype)initWithDone:(BOOL)done stale:(NSArray<NSString*>*)stale;
@end

@implementation SessionBridgeActionResult

- (instancetype)initWithDone:(BOOL)done stale:(NSArray<NSString*>*)stale {
    if ((self = [super init])) {
        _done = done;
        _stale = stale;
    }
    return self;
}

@end

@implementation SessionBridgeAction

+ (SessionBridgeActionResult*)runInConversation:(NSString*)conversation
                                          reply:(NSString*)reply
                                       markRead:(BOOL)markRead
                                     deadlineMs:(NSInteger)deadlineMs {
    session_bridge::NotificationAction action{
            utf8(conversation),
            reply ? std::optional<std::string>{utf8(reply)} : std::nullopt,
            markRead == YES};
    auto result = session_bridge_rn::act_on_app_bridge(
            action, std::chrono::milliseconds{deadlineMs}, log_line);
    if (!result) {
        log_line("no Client open to act on");
        return [[SessionBridgeActionResult alloc] initWithDone:NO stale:@[]];
    }
    log_line((result->done ? "done: " : "not done: ") + result->why);
    NSMutableArray<NSString*>* stale = [NSMutableArray arrayWithCapacity:result->stale.size()];
    for (const auto& id : result->stale)
        [stale addObject:ns(id)];
    return [[SessionBridgeActionResult alloc] initWithDone:result->done ? YES : NO stale:stale];
}

@end
