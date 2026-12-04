#include "PushTarget.hpp"

#include <mutex>

namespace session_bridge_rn {

namespace {
    std::mutex database_mutex;
}  // namespace

std::unique_lock<std::mutex> lock_database() {
    return std::unique_lock{database_mutex};
}

std::optional<::session_bridge::PushResult> handle_push_on_app_bridge(
        std::string_view enc_payload,
        std::string_view you,
        std::optional<std::string_view> open,
        std::chrono::milliseconds deadline,
        const ::session_bridge::PushLog& log) {
    std::optional<::session_bridge::PushResult> out;
    with_push_bridge([&](::session_bridge::ClientBridge& bridge) {
        out = bridge.handle_push(enc_payload, you, open, deadline, log);
    });
    return out;
}

}  // namespace session_bridge_rn
