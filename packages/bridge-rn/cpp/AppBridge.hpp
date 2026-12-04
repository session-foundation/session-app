#pragma once

#include <chrono>
#include <functional>
#include <optional>
#include <session_bridge/client_bridge.hpp>
#include <session_bridge/notification_action.hpp>
#include <string_view>

namespace session_bridge_rn {

/// The bridge a push or a notification's action is handled on while the app is running, so that it
/// reuses the app's Client rather than opening a second one on the same database. One per process,
/// like the media source.
void set_push_bridge(::session_bridge::ClientBridge* bridge);

/// Unregisters `bridge` if it is the one registered, waiting for a push or an action being handled
/// on it.
void clear_push_bridge(const ::session_bridge::ClientBridge* bridge);

/// Runs `use` on the registered bridge, which stays registered meanwhile; false when there is
/// none.
bool with_push_bridge(const std::function<void(::session_bridge::ClientBridge&)>& use);

/// `ClientBridge::handle_action` on the registered bridge; nullopt when none is registered or it
/// has no Client open, which leaves the caller to act with a Client of its own or not at all.
std::optional<::session_bridge::ActionResult> act_on_app_bridge(
        const ::session_bridge::NotificationAction& action,
        std::chrono::milliseconds deadline,
        const std::function<void(std::string_view)>& log);

}  // namespace session_bridge_rn
