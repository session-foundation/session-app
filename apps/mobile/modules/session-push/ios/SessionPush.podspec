Pod::Spec.new do |s|
  s.name           = "SessionPush"
  s.version        = "0.0.0"
  s.summary        = "APNs registration, the notification settings, and what the extension shares"
  s.license        = "GPL-3.0-only"
  s.authors        = "Session"
  s.homepage       = "https://getsession.org"
  s.platforms      = { :ios => "15.1" }
  s.swift_version  = "5.9"
  s.source         = { :path => "." }
  s.static_framework = true

  s.dependency "ExpoModulesCore"

  # The notification rules are the bridge's (`NotificationText.mm`): its headers from the repo, and
  # its code from the archive the bridge's own pod vendors, which the app links.
  repo = File.expand_path("../../../../..", __dir__)
  s.source_files = "*.{swift,h,mm}"
  s.public_header_files = "NotificationText.h"
  s.pod_target_xcconfig = {
    "DEFINES_MODULE" => "YES",
    "CLANG_CXX_LANGUAGE_STANDARD" => "c++20",
    "HEADER_SEARCH_PATHS" => "\"#{repo}/packages/bridge-core/include\"",
  }
end
