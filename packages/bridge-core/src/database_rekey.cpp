#include "session_bridge/database_rekey.hpp"

#include "session_bridge/database_header.hpp"

#include <session/sqlite.hpp>
#include <sodium/utils.h>
#include <sqlite3.h>

#include <fstream>
#include <optional>
#include <span>

namespace session_bridge {

using namespace std::literals;

namespace {

    namespace sqlite = session::sqlite;

    /// SQLite3MC's number for AEGIS-256 among its AEGIS variants, as session-sqlite selects it.
    constexpr int AEGIS_256 = 4;

    /// Wipes what it holds when it goes, so a key's text does not stay in freed memory.
    struct WipedString {
        std::string text;
        WipedString() = default;
        WipedString(const WipedString&) = delete;
        WipedString& operator=(const WipedString&) = delete;
        ~WipedString() { sodium_memzero(text.data(), text.size()); }
    };

    /// The salt SQLite3MC keeps in a file's first 16 bytes, which libsession's Argon2id hash of a
    /// password is taken under. A rekey keeps it, so the hash taken here is the one an open with
    /// the password takes after.
    std::array<std::byte, 16> file_salt(const std::filesystem::path& db_path) {
        std::array<std::byte, 16> salt{};
        std::ifstream file{db_path, std::ios::binary};
        if (!file.read(reinterpret_cast<char*>(salt.data()), salt.size()))
            throw std::runtime_error{"the database is too short to hold a salt"};
        return salt;
    }

    /// The raw key `key` comes to: itself, or the password's Argon2id hash under the file's salt.
    void raw_key_of(
            const DatabaseKey& key,
            const std::filesystem::path& db_path,
            std::span<std::byte, 32> out) {
        if (const auto* raw = std::get_if<std::array<std::byte, 32>>(&key)) {
            std::copy(raw->begin(), raw->end(), out.begin());
            return;
        }
        // The same defaults libsession opens with, or the two hashes differ.
        sqlite::argon2id_password{std::get<std::string>(key)}.compute(out, file_salt(db_path));
    }

    /// A raw key in the x'...' form session-sqlite hands `sqlite3_key`, which SQLite3MC takes as
    /// the key itself rather than a passphrase to hash.
    void write_raw_key(std::span<const std::byte, 32> key, WipedString& out) {
        static constexpr char HEX[] = "0123456789abcdef";
        out.text = "x'";
        for (auto b : key) {
            out.text += HEX[static_cast<unsigned>(b) >> 4];
            out.text += HEX[static_cast<unsigned>(b) & 0xf];
        }
        out.text += '\'';
    }

    /// The database alone, opened with `key`, never created.
    std::optional<sqlite::Database> open_with(
            const std::filesystem::path& db_path, const DatabaseKey& key, bool plaintext_header) {
        const sqlite::open_create never_create{false};
        try {
            if (const auto* raw = std::get_if<std::array<std::byte, 32>>(&key)) {
                const sqlite::raw_key raw_key{*raw};
                if (plaintext_header)
                    return std::make_optional<sqlite::Database>(
                            db_path, raw_key, sqlite::plaintext_header, never_create);
                return std::make_optional<sqlite::Database>(db_path, raw_key, never_create);
            }
            return std::make_optional<sqlite::Database>(
                    db_path, sqlite::argon2id_password{std::get<std::string>(key)}, never_create);
        } catch (const std::exception&) {
            return std::nullopt;
        }
    }

}  // namespace

void wipe(DatabaseKey& key) {
    std::visit([](auto& k) { sodium_memzero(k.data(), k.size()); }, key);
}

bool database_opens_with(const std::filesystem::path& db_path, const DatabaseKey& key) {
    std::error_code ec;
    if (!std::filesystem::exists(db_path, ec))
        return false;
    const bool plaintext_header = opens_with_plaintext_header(db_path, false);
    if (plaintext_header && std::holds_alternative<std::string>(key))
        return false;
    return open_with(db_path, key, plaintext_header).has_value();
}

void rekey_database(
        const std::filesystem::path& db_path, const DatabaseKey& from, const DatabaseKey& to) {
    std::error_code ec;
    if (!std::filesystem::exists(db_path, ec))
        throw WrongDatabaseKey{"there is no database to rekey"};

    const bool plaintext_header = opens_with_plaintext_header(db_path, false);
    if (plaintext_header && (std::holds_alternative<std::string>(from) ||
                             std::holds_alternative<std::string>(to)))
        throw std::invalid_argument{
                "a database with its header in plaintext keeps no salt to hash a password with"};

    auto db = open_with(db_path, from, plaintext_header);
    if (!db)
        throw WrongDatabaseKey{"the key given does not open the database"};

    std::array<std::byte, 32> key{};
    raw_key_of(to, db_path, key);
    WipedString raw;
    write_raw_key(key, raw);
    sodium_memzero(key.data(), key.size());

    auto conn = db->unique_conn();
    auto* handle = conn.sql.getHandle();
    // SQLite3MC applies a connection's cipher settings to its next key operation and then goes
    // back to its defaults, so session-sqlite's choice was spent on the open. Unset, the rekey
    // writes every page under the default cipher, and nothing opens the database after.
    // libsession opens with session-sqlite's default, AEGIS-256.
    if (int aegis = sqlite3mc_cipher_index("aegis");
        aegis == -1 || sqlite3mc_config(handle, "cipher", aegis) == -1 ||
        sqlite3mc_config_cipher(handle, "aegis", "algorithm", AEGIS_256) == -1)
        throw std::runtime_error{"SQLite3MC would not select AEGIS-256 for the rekey"};

    // In WAL mode, where SQLite3MC reuses the salt rather than drawing a new one (this version
    // draws one in any other mode), and a password's hash is taken under it. The rekey is one
    // transaction: cut off before its commit, the WAL's frames are ignored and `from` still opens.
    if (int rc = sqlite3_rekey(
                conn.sql.getHandle(), raw.text.data(), static_cast<int>(raw.text.size()));
        rc != SQLITE_OK)
        throw std::runtime_error{"the database could not be rekeyed: "s + sqlite3_errstr(rc)};
    // Not checked: the rekey has committed, and a checkpoint that cannot run now runs later.
    conn.sql.tryExec("PRAGMA wal_checkpoint(TRUNCATE)");
}

}  // namespace session_bridge
