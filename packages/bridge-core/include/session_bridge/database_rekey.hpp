#pragma once

#include <array>
#include <cstddef>
#include <filesystem>
#include <stdexcept>
#include <string>
#include <variant>

namespace session_bridge {

/// What a database is opened with: the 32 random bytes kept in the OS keyring, or a password the
/// person types, which libsession hashes with Argon2id under the salt at the start of the file.
using DatabaseKey = std::variant<std::array<std::byte, 32>, std::string>;

/// Thrown when the key a rekey was asked to open with does not open the database. Nothing was
/// changed.
struct WrongDatabaseKey : std::runtime_error {
    using std::runtime_error::runtime_error;
};

/// Overwrites the key's bytes, for a holder about to let it go.
void wipe(DatabaseKey& key);

/// Whether `key` opens the database at `db_path`. False where there is none; never creates one.
///
/// For finding which key an interrupted rekey left in force. Opening with a password hashes it, so
/// this takes as long as an unlock.
bool database_opens_with(const std::filesystem::path& db_path, const DatabaseKey& key);

/// Changes the key of the database at `db_path` from `from` to `to`.
///
/// **Only while nothing else has the database open**: SQLite3MC rekeys through one connection, and
/// any other, the bridge's included, would go on holding the old key. The caller closes the bridge
/// first and opens a new one on `to` after.
///
/// A rekey cut off part way leaves the database opening with `from` only: SQLite rolls the hot
/// journal back with the key it was written under. The caller keeps `from` until this returns.
///
/// Throws `WrongDatabaseKey` if `from` does not open it, and std::invalid_argument for a password
/// on a database whose header is in plaintext, whose salt is not in the file to hash it with.
void rekey_database(
        const std::filesystem::path& db_path, const DatabaseKey& from, const DatabaseKey& to);

}  // namespace session_bridge
