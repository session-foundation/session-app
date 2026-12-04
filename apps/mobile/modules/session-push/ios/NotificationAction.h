#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

/// What came of a notification's action.
NS_SWIFT_NAME(BridgeActionResult)
@interface SessionBridgeActionResult : NSObject

/// Marked read, and for a reply, the reply accepted by the swarm.
@property(nonatomic, readonly) BOOL done;
/// The notifications it made stale, by id, to take down.
@property(nonatomic, readonly) NSArray<NSString*>* stale;

@end

/// A notification's Mark read or Reply, carried out by the bridge on the app's own Client
/// (`session_bridge::handle_action`), as Android's buttons are.
NS_SWIFT_NAME(BridgeAction)
@interface SessionBridgeAction : NSObject

/// Blocks until the conversation is marked read and a reply has reached the swarm, or until
/// `deadlineMs` has passed, so never on the main thread. Not done when the app's Client is not
/// open: the action is not carried out with one of its own beside it.
+ (SessionBridgeActionResult*)runInConversation:(NSString*)conversation
                                          reply:(nullable NSString*)reply
                                       markRead:(BOOL)markRead
                                     deadlineMs:(NSInteger)deadlineMs
    NS_SWIFT_NAME(run(conversation:reply:markRead:deadlineMs:));

@end

NS_ASSUME_NONNULL_END
