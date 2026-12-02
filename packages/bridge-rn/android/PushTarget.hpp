#pragma once

#include <chrono>
#include <mutex>
#include <optional>
#include <session_bridge/client_bridge.hpp>
#include <session_bridge/push_handler.hpp>
#include <string_view>

namespace session_bridge_rn {

/// One Client on the app's database at a time in this process. Held by a push or a reply from a
/// notification for as long as it has a Client of its own open, and by the app's bridge while it
/// builds, destroys or replaces its Client (on a discard), so that neither opens beside the other:
/// the app's Client runs startup recovery, which would mark a reply the other is still sending as
/// interrupted. Waits for whoever holds it, which is bounded by the push and action deadlines.
[[nodiscard]] std::unique_lock<std::mutex> lock_database();

/// The bridge a push is handled on while the app is running, so that it reuses the app's Client
/// rather than opening a second one on the same database. One per process, like the media source.
void set_push_bridge(::session_bridge::ClientBridge* bridge);

/// Unregisters `bridge` if it is the one registered, waiting for a push being handled on it.
void clear_push_bridge(const ::session_bridge::ClientBridge* bridge);

/// `ClientBridge::handle_push` on the registered bridge; nullopt when none is registered or it has
/// no Client open, which leaves the caller to handle the push with a Client of its own.
std::optional<::session_bridge::PushResult> handle_push_on_app_bridge(
        std::string_view enc_payload,
        std::string_view you,
        std::optional<std::string_view> open,
        std::chrono::milliseconds deadline,
        const ::session_bridge::PushLog& log);

/// `ClientBridge::handle_action` on the registered bridge; nullopt when none is registered or it
/// has no Client open, which leaves the caller to act with a Client of its own.
std::optional<::session_bridge::ActionResult> act_on_app_bridge(
        const ::session_bridge::NotificationAction& action,
        std::chrono::milliseconds deadline,
        const ::session_bridge::PushLog& log);

}  // namespace session_bridge_rn
