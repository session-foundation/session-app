#pragma once

// A notification's Mark read or Reply and what came of it. Free of libsession's headers, like
// client_bridge.hpp, so that an app's native code can hand one to `ClientBridge::handle_action`
// without the include paths libsession's own headers need.

#include <optional>
#include <string>
#include <vector>

namespace session_bridge {

/// What a notification's button asks for: its conversation marked read, or a reply sent there.
struct NotificationAction {
    /// The conversation, as its string id: a message notification's thread.
    std::string conversation;
    /// The reply to send, or nullopt to mark read only.
    std::optional<std::string> reply;
    /// Whether to mark the conversation read: always for Mark read, and for a reply unless a newer
    /// notification of the conversation is still up, so that the rest can be answered one by one.
    bool mark_read = true;
};

struct ActionResult {
    /// Done: marked read, and for a reply, the reply accepted by the swarm.
    bool done = false;
    /// What happened, in words for the log: never message content.
    std::string why;
    /// Notifications to take down now that the conversation is read: the one acted on and any
    /// other of its messages', as `Notifications::stale` reports them.
    std::vector<std::string> stale;
};

}  // namespace session_bridge
