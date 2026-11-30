#include "session_bridge/notification_text.hpp"

#include <algorithm>

namespace session_bridge {

NotificationText notification_text(
        std::string_view kind,
        const std::optional<std::string>& sender,
        const std::optional<std::string>& body,
        int attachments,
        const NotificationWords& words) {
    if (kind == "request")
        return {words.app_name, words.request};
    if (kind != "message")
        return {words.app_name, words.generic};
    auto title = sender.value_or(words.app_name);
    if (body)
        return {std::move(title), *body};
    if (attachments > 1)
        return {std::move(title), words.attachments};
    return {std::move(title), words.attachment.value_or(words.generic)};
}

std::optional<std::string> catalogue_code(
        std::string_view language,
        std::string_view region,
        std::string_view script,
        const std::vector<std::string>& codes) {
    const std::string lang{language};
    std::vector<std::string> candidates;
    if (lang == "zh")
        candidates.push_back(
                script == "Hant" || region == "TW" || region == "HK" || region == "MO" ? "zh-TW"
                                                                                       : "zh-CN");
    if (!region.empty())
        candidates.push_back(lang + "-" + std::string{region});
    if (lang == "es" && !region.empty() && region != "ES")
        candidates.push_back("es-419");
    candidates.push_back(lang);
    for (const auto& candidate : candidates)
        if (std::find(codes.begin(), codes.end(), candidate) != codes.end())
            return candidate;

    const auto prefix = lang + "-";
    std::optional<std::string> only;
    for (const auto& code : codes) {
        if (code.rfind(prefix, 0) != 0)
            continue;
        if (only)
            return std::nullopt;
        only = code;
    }
    return only;
}

}  // namespace session_bridge
