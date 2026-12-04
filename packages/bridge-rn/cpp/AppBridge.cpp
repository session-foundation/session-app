#include "AppBridge.hpp"

#include <shared_mutex>

namespace session_bridge_rn {

namespace {
    std::shared_mutex push_mutex;
    ::session_bridge::ClientBridge* push_bridge = nullptr;
}  // namespace

void set_push_bridge(::session_bridge::ClientBridge* bridge) {
    std::unique_lock lock{push_mutex};
    push_bridge = bridge;
}

void clear_push_bridge(const ::session_bridge::ClientBridge* bridge) {
    std::unique_lock lock{push_mutex};
    if (push_bridge == bridge)
        push_bridge = nullptr;
}

bool with_push_bridge(const std::function<void(::session_bridge::ClientBridge&)>& use) {
    // Shared for the whole of `use`, so that the bridge cannot be destroyed under it.
    std::shared_lock lock{push_mutex};
    if (!push_bridge)
        return false;
    use(*push_bridge);
    return true;
}

std::optional<::session_bridge::ActionResult> act_on_app_bridge(
        const ::session_bridge::NotificationAction& action,
        std::chrono::milliseconds deadline,
        const std::function<void(std::string_view)>& log) {
    std::optional<::session_bridge::ActionResult> out;
    with_push_bridge([&](::session_bridge::ClientBridge& bridge) {
        out = bridge.handle_action(action, deadline, log);
    });
    return out;
}

}  // namespace session_bridge_rn
