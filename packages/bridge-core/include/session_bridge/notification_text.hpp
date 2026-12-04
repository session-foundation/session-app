#pragma once

#include <optional>
#include <string>
#include <string_view>
#include <vector>

namespace session_bridge {

/// The words a notification is made of, in the person's language, by their catalogue names
/// (`notificationWords` in @session/localization).
struct NotificationWords {
    std::string app_name;
    std::string generic;
    std::string request;
    std::string attachments;
    /// The word for the message's first attachment's kind, where it has one.
    std::optional<std::string> attachment;
};

struct NotificationText {
    std::string title;
    std::string body;
};

/// What a notification says, which every platform draws its notifications from, so that the app's
/// and the notification extension's for one message read alike:
/// - a message shows its sender, or the app's name where the content setting hides it. Its body
///   is its text, or else the first attachment's word, "Attachments" for several, or the generic
///   text;
/// - a request (`kind` "request") shows the app's name and the request word;
/// - anything else shows the app's name and the generic text.
NotificationText notification_text(
        std::string_view kind,
        const std::optional<std::string>& sender,
        const std::optional<std::string>& body,
        int attachments,
        const NotificationWords& words);

/// The catalogue's code for a device language among `codes`, or nullopt where it has none:
/// Chinese by its script, the language with its region where the catalogue has that (`pt-BR`),
/// Latin American Spanish as `es-419`, then the language alone, then the language's one regional
/// variant.
std::optional<std::string> catalogue_code(
        std::string_view language,
        std::string_view region,
        std::string_view script,
        const std::vector<std::string>& codes);

}  // namespace session_bridge
