#include "HybridSessionBridge.hpp"

#include "JsMediaSource.hpp"
#include "MediaSource.hpp"
// Both platforms carry out a notification's action on the running bridge, and Android hands it a
// push too. Only Android may open a Client of its own in this process, which `lock_database` keeps
// from opening beside this one: iOS's notification extension is another process.
#include "AppBridge.hpp"
#ifdef __ANDROID__
#include "PushTarget.hpp"
#endif

#include <NitroModules/JSICache.hpp>
#include <session_bridge/client_bridge.hpp>
#include <session_bridge/gen/jsi.hpp>

#include <array>
#include <cstddef>
#include <exception>
#include <mutex>
#include <stdexcept>
#include <string>
#include <utility>
#include <variant>
#include <vector>

namespace margelo::nitro::session::bridge::rn {

namespace {

    // InitOptions carries these as strings, because that is what the wire format and the addon
    // both hand it. JSI gets a closed enum instead, so an unknown value cannot reach the shim at
    // all, and this is the one place the two representations meet.
    //
    // The fallback below is unreachable - the enum is closed and every member is handled - and is
    // there for the compiler. It says `<INVALID>` rather than nothing because the two are not
    // equally harmless if it ever is reached: an empty string is a plausible option value and
    // would travel on looking like a deliberate one, while this cannot be mistaken for anything
    // and is greppable in a log.
    std::string netid_name(NetId id) {
        switch (id) {
            case NetId::NET_MAINNET: return "mainnet";
            case NetId::NET_TESTNET: return "testnet";
            case NetId::NET_DEVNET: return "devnet";
        }
        return "<INVALID>";
    }

    ::session_bridge::RouterKind router_of(RouterKind kind) {
        switch (kind) {
            case RouterKind::ROUTER_KIND_ONION_REQUESTS:
                return ::session_bridge::RouterKind::onion_requests;
            case RouterKind::ROUTER_KIND_SESSION_ROUTER:
                return ::session_bridge::RouterKind::session_router;
            case RouterKind::ROUTER_KIND_DIRECT: return ::session_bridge::RouterKind::direct;
        }
        return ::session_bridge::RouterKind::session_router;
    }

    ::session_bridge::UrlScheme scheme_of(UrlScheme scheme) {
        switch (scheme) {
            case UrlScheme::URL_SCHEME_HTTP: return ::session_bridge::UrlScheme::http;
            case UrlScheme::URL_SCHEME_HTTPS: return ::session_bridge::UrlScheme::https;
        }
        return ::session_bridge::UrlScheme::http;
    }

    std::string device_type_name(DeviceType type) {
        switch (type) {
            case DeviceType::DEVICE_IOS: return "ios";
            case DeviceType::DEVICE_ANDROID: return "android";
            case DeviceType::DEVICE_DESKTOP: return "desktop";
        }
        return "<INVALID>";
    }

    std::string log_level_name(LibsessionLogLevel level) {
        switch (level) {
            case LibsessionLogLevel::LEVEL_TRACE: return "trace";
            case LibsessionLogLevel::LEVEL_DEBUG: return "debug";
            case LibsessionLogLevel::LEVEL_INFO: return "info";
            case LibsessionLogLevel::LEVEL_WARN: return "warn";
            case LibsessionLogLevel::LEVEL_ERROR: return "error";
            case LibsessionLogLevel::LEVEL_CRITICAL: return "critical";
        }
        return "<INVALID>";
    }

    std::array<std::byte, 32> key_from_hex(const std::string& hex) {
        if (hex.size() != 64)
            throw std::invalid_argument{"rawKeyHex must be 64 hex characters"};
        std::array<std::byte, 32> key{};
        for (size_t i = 0; i < key.size(); i++) {
            auto digit = [&](char c) -> unsigned {
                if (c >= '0' && c <= '9')
                    return static_cast<unsigned>(c - '0');
                if (c >= 'a' && c <= 'f')
                    return static_cast<unsigned>(c - 'a' + 10);
                if (c >= 'A' && c <= 'F')
                    return static_cast<unsigned>(c - 'A' + 10);
                throw std::invalid_argument{"rawKeyHex is not hex"};
            };
            key[i] = static_cast<std::byte>(digit(hex[i * 2]) << 4 | digit(hex[i * 2 + 1]));
        }
        return key;
    }

    std::exception_ptr closed_error() {
        return std::make_exception_ptr(std::runtime_error{"the bridge is closed"});
    }

    /// Worded as call() words its own refusal, so a log says which way the caller is wrong.
    std::exception_ptr not_open_error(const char* method) {
        return std::make_exception_ptr(
                std::runtime_error{std::string{method} + "() before init()"});
    }

    /// The shim's vector, handed to JavaScript as the ArrayBuffer's own storage rather than copied.
    std::shared_ptr<ArrayBuffer> buffer_of(std::vector<std::byte>&& bytes) {
        // wrap() takes a _Nonnull pointer, and an empty vector's data() may be null.
        if (bytes.empty())
            return ArrayBuffer::allocate(0);
        auto* owned = new std::vector<std::byte>(std::move(bytes));
        return ArrayBuffer::wrap(
                reinterpret_cast<uint8_t*>(owned->data()),
                owned->size(),
                [owned] { delete owned; });
    }

    /// A promise for one answer from `source`, which answers every call exactly once.
    template <typename Native, typename Answer, typename Begin, typename Build>
    std::shared_ptr<Promise<Native>> promise_of(Begin begin, Build build) {
        auto promise = Promise<Native>::create();
        begin([promise, build](Answer answer) {
            if (answer.error)
                promise->reject(std::make_exception_ptr(std::runtime_error{*answer.error}));
            else
                promise->resolve(build(std::move(answer)));
        });
        return promise;
    }

    /// A JavaScript ArrayBuffer's bytes, copied. On the JS thread, the only one that may read them.
    std::vector<std::byte> copied(jsi::Runtime& runtime, const jsi::Object& value, const char* name) {
        if (!value.isArrayBuffer(runtime))
            throw std::invalid_argument{std::string{name} + " is not an ArrayBuffer"};
        jsi::ArrayBuffer buffer = value.getArrayBuffer(runtime);
        const auto* data = reinterpret_cast<const std::byte*>(buffer.data(runtime));
        return {data, data + buffer.size(runtime)};
    }

    std::vector<std::byte> copied_field(
            jsi::Runtime& runtime, const jsi::Object& owner, const char* name) {
        return copied(runtime, owner.getProperty(runtime, name).asObject(runtime), name);
    }

    std::string message_of(jsi::Runtime& runtime, const jsi::Value& error) {
        if (error.isObject()) {
            jsi::Value message = error.asObject(runtime).getProperty(runtime, "message");
            if (message.isString())
                return message.asString(runtime).utf8(runtime);
        }
        return "the fetch failed";
    }

    /// Calls `function(args...)` and settles `cb` from what it answers, reading the answer with
    /// `read`. On the JS thread, as is every callback JavaScript runs.
    template <typename Answer, typename Read, typename... Args>
    void ask(
            jsi::Runtime& runtime,
            const BorrowingReference<jsi::Function>& function,
            std::function<void(Answer)> cb,
            Read read,
            Args&&... args) {
        auto fail = [cb](std::string message) {
            Answer answer;
            answer.error = std::move(message);
            cb(std::move(answer));
        };
        auto settle = [cb, read, fail](jsi::Runtime& rt, const jsi::Value& value) {
            try {
                cb(read(rt, value.asObject(rt)));
            } catch (const std::exception& e) {
                fail(e.what());
            }
        };
        if (!function) {
            fail("the JavaScript that served media has gone");
            return;
        }
        try {
            jsi::Value result = function->call(runtime, std::forward<Args>(args)...);
            jsi::Value then = result.isObject()
                                    ? result.asObject(runtime).getProperty(runtime, "then")
                                    : jsi::Value::undefined();
            if (!then.isObject() || !then.asObject(runtime).isFunction(runtime)) {
                settle(runtime, result);
                return;
            }
            auto on_value = jsi::Function::createFromHostFunction(
                    runtime,
                    jsi::PropNameID::forAscii(runtime, "onServedMedia"),
                    1,
                    [settle](jsi::Runtime& rt, const jsi::Value&, const jsi::Value* args, size_t n) {
                        if (n > 0)
                            settle(rt, args[0]);
                        else
                            settle(rt, jsi::Value::undefined());
                        return jsi::Value::undefined();
                    });
            auto on_error = jsi::Function::createFromHostFunction(
                    runtime,
                    jsi::PropNameID::forAscii(runtime, "onServedMediaError"),
                    1,
                    [fail](jsi::Runtime& rt, const jsi::Value&, const jsi::Value* args, size_t n) {
                        fail(n > 0 ? message_of(rt, args[0]) : "the fetch failed");
                        return jsi::Value::undefined();
                    });
            then.asObject(runtime).asFunction(runtime).callWithThis(
                    runtime, result.asObject(runtime), on_value, on_error);
        } catch (const std::exception& e) {
            fail(e.what());
        }
    }

}  // namespace

// HybridObject is a virtual base, so the most-derived class is what constructs it - a defaulted
// constructor here compiles and then fails at the first createHybridObject with a message about
// forgetting this exact line.
HybridSessionBridge::HybridSessionBridge() : HybridObject(TAG) {}

HybridSessionBridge::~HybridSessionBridge() {
    close();
}

void HybridSessionBridge::loadHybridMethods() {
    HybridSessionBridgeSpec::loadHybridMethods();
    registerHybrids(this, [](Prototype& prototype) {
        prototype.registerRawHybridMethod("setSink", 1, &HybridSessionBridge::setSink);
        prototype.registerRawHybridMethod(
                "serveMediaFrom", 4, &HybridSessionBridge::serveMediaFrom);
    });
}

jsi::Value HybridSessionBridge::setSink(
        jsi::Runtime& runtime, const jsi::Value&, const jsi::Value* args, size_t count) {
    if (count < 1 || !args[0].isObject() || !args[0].getObject(runtime).isFunction(runtime))
        throw jsi::JSError(runtime, "setSink(onFrame) takes a function");

    auto sink = std::make_shared<Sink>();
    sink->runtime = &runtime;
    {
        // Owned by the runtime's cache, so the reference goes null rather than dangling if the
        // runtime is torn down first; the scope keeps the cache lock short, as Nitro does.
        JSICacheReference cache = JSICache::getOrCreateCache(runtime);
        sink->function = cache.makeShared(args[0].getObject(runtime).getFunction(runtime));
    }
    sink->dispatcher = Dispatcher::getRuntimeGlobalDispatcher(runtime);
    _sink = std::move(sink);
    return jsi::Value::undefined();
}

void HybridSessionBridge::init(const SessionBridgeOptions& options) {
    if (_bridge)
        throw std::runtime_error{"the bridge is already open"};
    // The registry's, not only this instance's: serveNativeMediaFrom holds its own HybridObject.
    if (_served
        || std::dynamic_pointer_cast<::session_bridge_rn::JsMediaSource>(
                ::session_bridge_rn::media_source()))
        throw std::runtime_error{"media is being served from JavaScript; close() first"};
    // React Native destroys a reloaded runtime, and the bridge it holds, before the next one runs.
    if (::session_bridge_rn::media_served_by_another(nullptr))
        throw std::runtime_error{"another bridge is serving media; close() it first"};
    // libsession publishes the state it already has while the Client is constructed, so a sink
    // installed afterwards has missed the first frames. Refused rather than allowed to lose them.
    if (!_sink)
        throw std::runtime_error{"setSink() before init()"};

    ::session_bridge::InitOptions init;
    init.db_path = options.dbPath;
    init.cache_dir = options.cacheDir;
    init.defer_account = options.deferAccount;
    if (options.netid)
        init.network.netid = netid_name(*options.netid);
    if (options.seedNodes)
        for (const auto& seed : *options.seedNodes)
            init.network.seed_nodes.push_back(
                    {seed.ed25519PubkeyHex, seed.ip, seed.httpsPort, seed.omqPort});
    if (options.fileServer)
        init.network.file_server = ::session_bridge::FileServerConfig{
                scheme_of(options.fileServer->scheme),
                options.fileServer->host,
                options.fileServer->port,
                options.fileServer->ed25519PubkeyHex};
    if (options.router)
        init.network.router = router_of(*options.router);
    if (options.deviceType)
        init.device_type = device_type_name(*options.deviceType);
    if (options.notificationYou)
        init.notification_you = *options.notificationYou;
    if (options.logLevel)
        init.log_level = log_level_name(*options.logLevel);
    init.thumbnail_edge_px = options.thumbnailEdgePx;
    if (options.logCategories)
        for (const auto& each : *options.logCategories)
            init.log_categories.push_back({each.category, log_level_name(each.level)});
    if (options.rawKeyHex)
        init.raw_key = key_from_hex(*options.rawKeyHex);
    else if (options.password)
        init.password = *options.password;
#if defined(__APPLE__)
    // The database is in the app group, which the notification extension shares.
    init.plaintext_header_when_new = true;
#endif
    init.on_database_replaced = ::session_bridge_rn::forget_media;

#ifdef __ANDROID__
    // A push or a reply from a notification may have a Client of its own open on this database,
    // and this one must not open beside it. Waited out on the JavaScript thread, which is not the
    // one Android watches for a hang, and the app has nothing to draw until its Client is open.
    // Held until the bridge is registered, so a push from then on is handled on it.
    auto database = ::session_bridge_rn::lock_database();
#endif
    _bridge = std::make_unique<::session_bridge::ClientBridge>(
            std::move(init), [sink = _sink](::session_bridge::Frame frame) {
                // This runs on Core's loop. The frame is moved into the job and becomes a
                // JavaScript object on the JS thread, through the JSIConverter generated beside
                // it; the dispatcher's queue is FIFO, which is the same ordering guarantee the
                // addon gets from a thread-safe function. Nothing between here and the converter
                // copies it - the reason setSink is a raw method.
                auto dispatcher = sink->dispatcher.lock();
                if (!dispatcher)
                    return;
                dispatcher->runAsync([sink, frame = std::move(frame)]() mutable {
                    if (!sink->function)
                        return;
                    auto& runtime = *sink->runtime;
                    sink->function->call(
                            runtime,
                            JSIConverter<::session_bridge::Frame>::toJSI(runtime, frame));
                });
            });
    _media = std::make_shared<::session_bridge_rn::BridgeMediaSource>(*_bridge);
    ::session_bridge_rn::set_media_source(_media);
    ::session_bridge_rn::set_push_bridge(_bridge.get());
    _opened = true;
}

void HybridSessionBridge::call(::session_bridge::Request request) {
    if (!_bridge)
        throw std::runtime_error{"call() before init()"};
#ifdef __ANDROID__
    // A discard deletes the database and opens a new one, so it holds the database lock as init()
    // and close() do. A push or action finds no Client on this bridge only when the app has none,
    // as after a database that would not open, and then opens its own under this lock: a discard
    // without it would delete the files under that Client and open beside it. Taken before call()
    // takes the bridge's own lock, the order a push takes them.
    std::unique_lock<std::mutex> database;
    if (std::holds_alternative<::session_bridge::DiscardAccountCommand>(request.command))
        database = ::session_bridge_rn::lock_database();
#endif
    _bridge->call(std::move(request));
}

std::shared_ptr<Promise<NativeMedia>> HybridSessionBridge::fetchMedia(
        double messageId, double index) {
    std::shared_ptr<::session_bridge_rn::MediaSource> source = _media;
    if (!source)
        return Promise<NativeMedia>::rejected(_opened ? closed_error() : not_open_error("fetchMedia"));
    return promise_of<NativeMedia, ::session_bridge::Media>(
            [&](::session_bridge::MediaHandler cb) {
                source->fetch_media(messageId, index, std::move(cb));
            },
            [](::session_bridge::Media media) {
                return NativeMedia{
                        std::move(media.content_type), buffer_of(std::move(media.bytes))};
            });
}

std::shared_ptr<Promise<NativeThumbhash>> HybridSessionBridge::fetchThumbhash(
        double messageId, double index) {
    std::shared_ptr<::session_bridge_rn::MediaSource> source = _media;
    if (!source)
        return Promise<NativeThumbhash>::rejected(_opened ? closed_error() : not_open_error("fetchThumbhash"));
    return promise_of<NativeThumbhash, ::session_bridge::Thumbhash>(
            [&](::session_bridge::ThumbhashHandler cb) {
                source->fetch_thumbhash(messageId, index, std::move(cb));
            },
            [](::session_bridge::Thumbhash thumbhash) {
                return NativeThumbhash{
                        thumbhash.width, thumbhash.height, buffer_of(std::move(thumbhash.rgba))};
            });
}

std::shared_ptr<Promise<std::shared_ptr<ArrayBuffer>>> HybridSessionBridge::fetchThumbnail(
        double messageId, double index) {
    std::shared_ptr<::session_bridge_rn::MediaSource> source = _media;
    if (!source)
        return Promise<std::shared_ptr<ArrayBuffer>>::rejected(
                _opened ? closed_error() : not_open_error("fetchThumbnail"));
    return promise_of<std::shared_ptr<ArrayBuffer>, ::session_bridge::Media>(
            [&](::session_bridge::MediaHandler cb) {
                source->fetch_thumbnail(messageId, index, std::move(cb));
            },
            [](::session_bridge::Media media) { return buffer_of(std::move(media.bytes)); });
}

std::shared_ptr<Promise<NativeMedia>> HybridSessionBridge::fetchRendition(
        double messageId, double index) {
    std::shared_ptr<::session_bridge_rn::MediaSource> source = _media;
    if (!source)
        return Promise<NativeMedia>::rejected(
                _opened ? closed_error() : not_open_error("fetchRendition"));
    return promise_of<NativeMedia, ::session_bridge::Media>(
            [&](::session_bridge::MediaHandler cb) {
                source->fetch_rendition(messageId, index, std::move(cb));
            },
            [](::session_bridge::Media media) {
                return NativeMedia{
                        std::move(media.content_type), buffer_of(std::move(media.bytes))};
            });
}

std::shared_ptr<Promise<std::shared_ptr<ArrayBuffer>>> HybridSessionBridge::fetchStagedThumbnail(
        const std::string& path) {
    std::shared_ptr<::session_bridge_rn::MediaSource> source = _media;
    if (!source)
        return Promise<std::shared_ptr<ArrayBuffer>>::rejected(
                _opened ? closed_error() : not_open_error("fetchStagedThumbnail"));
    return promise_of<std::shared_ptr<ArrayBuffer>, ::session_bridge::Media>(
            [&](::session_bridge::MediaHandler cb) {
                source->fetch_staged_thumbnail(path, std::move(cb));
            },
            [](::session_bridge::Media media) { return buffer_of(std::move(media.bytes)); });
}

jsi::Value HybridSessionBridge::serveMediaFrom(
        jsi::Runtime& runtime, const jsi::Value&, const jsi::Value* args, size_t count) {
    auto is_function = [&](size_t at) {
        return count > at && args[at].isObject() && args[at].getObject(runtime).isFunction(runtime);
    };
    if (!is_function(0) || !is_function(1) || !is_function(2) || !is_function(3) ||
        !is_function(4))
        throw jsi::JSError(
                runtime,
                "serveMediaFrom(fetchMedia, fetchThumbhash, fetchThumbnail, fetchRendition,"
                " fetchStagedThumbnail) takes five functions");
    if (_bridge)
        throw jsi::JSError(runtime, "the bridge is open, and answers the loaders itself");
    if (::session_bridge_rn::media_served_by_another(_served.get()))
        throw jsi::JSError(runtime, "another bridge is serving media; close() it first");

    BorrowingReference<jsi::Function> media;
    BorrowingReference<jsi::Function> thumbhash;
    BorrowingReference<jsi::Function> thumbnail;
    BorrowingReference<jsi::Function> rendition;
    BorrowingReference<jsi::Function> staged;
    {
        JSICacheReference cache = JSICache::getOrCreateCache(runtime);
        media = cache.makeShared(args[0].getObject(runtime).getFunction(runtime));
        thumbhash = cache.makeShared(args[1].getObject(runtime).getFunction(runtime));
        thumbnail = cache.makeShared(args[2].getObject(runtime).getFunction(runtime));
        rendition = cache.makeShared(args[3].getObject(runtime).getFunction(runtime));
        staged = cache.makeShared(args[4].getObject(runtime).getFunction(runtime));
    }
    std::weak_ptr<Dispatcher> dispatcher = Dispatcher::getRuntimeGlobalDispatcher(runtime);
    auto on_js = [dispatcher](std::function<void()> job) {
        auto running = dispatcher.lock();
        if (!running)
            return false;
        running->runAsync(std::move(job));
        return true;
    };
    jsi::Runtime* rt = &runtime;
    auto read_media = [](jsi::Runtime& r, const jsi::Object& o) {
        return ::session_bridge::Media{
                std::nullopt,
                o.getProperty(r, "contentType").asString(r).utf8(r),
                copied_field(r, o, "bytes")};
    };
    auto ask_media = [rt, media, read_media](
                             double id, double index, ::session_bridge::MediaHandler cb) {
        ask<::session_bridge::Media>(*rt, media, std::move(cb), read_media, id, index);
    };
    auto ask_rendition = [rt, rendition, read_media](
                                 double id, double index, ::session_bridge::MediaHandler cb) {
        ask<::session_bridge::Media>(*rt, rendition, std::move(cb), read_media, id, index);
    };
    auto ask_thumbhash = [rt, thumbhash](double id, double index, ::session_bridge::ThumbhashHandler cb) {
        ask<::session_bridge::Thumbhash>(
                *rt,
                thumbhash,
                std::move(cb),
                [](jsi::Runtime& r, const jsi::Object& o) {
                    return ::session_bridge::Thumbhash{
                            std::nullopt,
                            o.getProperty(r, "width").asNumber(),
                            o.getProperty(r, "height").asNumber(),
                            copied_field(r, o, "rgba")};
                },
                id,
                index);
    };

    // Both answered with the JPEG's own ArrayBuffer, so the type is said here rather than by
    // JavaScript.
    auto read_jpeg = [](jsi::Runtime& r, const jsi::Object& o) {
        return ::session_bridge::Media{std::nullopt, "image/jpeg", copied(r, o, "the thumbnail")};
    };
    auto ask_thumbnail = [rt, thumbnail, read_jpeg](
                                 double id, double index, ::session_bridge::MediaHandler cb) {
        ask<::session_bridge::Media>(*rt, thumbnail, std::move(cb), read_jpeg, id, index);
    };
    auto ask_staged = [rt, staged, read_jpeg](std::string path, ::session_bridge::MediaHandler cb) {
        ask<::session_bridge::Media>(
                *rt, staged, std::move(cb), read_jpeg, jsi::String::createFromUtf8(*rt, path));
    };

    if (_served) {
        ::session_bridge_rn::clear_media_source(_served.get());
        _served->close();
    }
    _served = std::make_shared<::session_bridge_rn::JsMediaSource>(
            std::move(on_js),
            std::move(ask_media),
            std::move(ask_thumbhash),
            std::move(ask_thumbnail),
            std::move(ask_rendition),
            std::move(ask_staged));
    ::session_bridge_rn::set_media_source(_served);
    return jsi::Value::undefined();
}

void HybridSessionBridge::close() {
    // In this order. Unregistered first, so no new load finds the bridge; detached before it is
    // destroyed, so a load holding the source cannot reach it; failed after, because destroying
    // joins Core's loop and so no dropped answer can still be on its way.
    if (_media) {
        ::session_bridge_rn::clear_media_source(_media.get());
        _media->detach();
    }
#ifdef __ANDROID__
    // Held until the Client is destroyed, so a push arriving now does not open its own beside it.
    auto database = _bridge ? ::session_bridge_rn::lock_database() : std::unique_lock<std::mutex>{};
#endif
    // Waits for a push or an action being handled on the bridge, which the bridge must outlive.
    if (_bridge)
        ::session_bridge_rn::clear_push_bridge(_bridge.get());
    // Destroy before dropping the sink: destroying joins Core's loop, so nothing can be
    // produced afterwards, and a frame in flight still has somewhere to go.
    _bridge.reset();
    if (_media) {
        _media->fail_pending();
        _media.reset();
    }
    // A job the JS dispatcher accepted and then dropped in a reload is answered only here, by the
    // destructor's close() of the old instance: fail_all is what keeps that load answered once.
    if (_served) {
        ::session_bridge_rn::clear_media_source(_served.get());
        _served->close();
        _served.reset();
    }
    _sink.reset();
}

}  // namespace margelo::nitro::session::bridge::rn
