//! Account-scoped recovery files. The cursor is small and independent of the
//! potentially large sheet so pen ticks never rewrite thousands of drawing rows.
use crate::auth::AuthManager;
use serde_json::{json, Value};
use std::{
    fs,
    io::{self, BufRead, BufReader, Write},
    path::{Path, PathBuf},
};
use uuid::Uuid;

fn root(auth: &AuthManager, account: &str) -> Result<PathBuf, String> {
    let id = auth
        .current_session()
        .ok_or("Sign in to open Blueprint")?
        .user_id;
    if id != account {
        return Err("Blueprint account changed".into());
    }
    let owner = Uuid::parse_str(&id).map_err(|_| "Invalid Blueprint account")?;
    let home = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .ok_or("Missing home directory")?;
    Ok(PathBuf::from(home)
        .join(".Vox")
        .join("blueprints")
        .join(owner.to_string()))
}

fn atomic(dir: &Path, target: &Path, bytes: &[u8]) -> io::Result<()> {
    let mut dirs = fs::DirBuilder::new();
    dirs.recursive(true);
    let mut options = fs::OpenOptions::new();
    options.create_new(true).write(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt};
        dirs.mode(0o700);
        options.mode(0o600);
    }
    dirs.create(dir)?;
    let tmp = dir.join(format!(".{}.tmp", Uuid::new_v4()));
    let mut file = options.open(&tmp)?;
    let result = (|| {
        file.write_all(bytes)?;
        if target.extension().is_some_and(|ext| ext == "sheet") {
            file.sync_all()?;
        }
        drop(file);
        fs::rename(&tmp, target)
    })();
    if result.is_err() {
        let _ = fs::remove_file(tmp);
    }
    result
}

fn access(dir: &Path, op: &str, id: Uuid, value: Value) -> io::Result<Value> {
    // Serialize a delete with already-scheduled recovery writes.
    static ACCESS: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _guard = ACCESS
        .lock()
        .map_err(|_| io::Error::other("Recovery unavailable"))?;
    let doc = dir.join(format!("{id}.sheet"));
    let cursor = dir.join(format!("{id}.position"));
    let invalid = || io::Error::from(io::ErrorKind::InvalidData);
    let tombstone = dir.join(format!("{id}.deleted"));
    if matches!(op, "position" | "save") && tombstone.try_exists()? {
        return Err(invalid());
    }
    match op {
        "delete" => {
            if dir.try_exists()? {
                atomic(dir, &tombstone, b"")?;
                for path in [doc, cursor] {
                    if let Err(e) = fs::remove_file(path) {
                        if e.kind() != io::ErrorKind::NotFound {
                            return Err(e);
                        }
                    }
                }
            }
            Ok(Value::Null)
        }
        "list" => {
            let mut list = Vec::new();
            if !dir.try_exists()? {
                return Ok(json!(list));
            }
            for file in fs::read_dir(dir)? {
                let path = file?.path();
                if !path.extension().is_some_and(|ext| ext == "sheet") {
                    continue;
                }
                let Some(id) = path
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .and_then(|s| Uuid::parse_str(s).ok())
                else {
                    continue;
                };
                let mut line = String::new();
                BufReader::new(fs::File::open(path)?).read_line(&mut line)?;
                let header: Value = serde_json::from_str(&line).unwrap_or(Value::Null);
                list.push(json!({"id":id.to_string(),"title":header["title"].as_str().unwrap_or("Unreadable session"),"updated":header["updated"].as_u64().unwrap_or(0),"cloud":header["cloud"].as_str(),"synced":header["synced"].as_bool().unwrap_or(false)}));
            }
            Ok(json!(list))
        }
        "open" => {
            let raw = fs::read_to_string(doc)?;
            let data: Value = serde_json::from_str(raw.split_once('\n').ok_or_else(invalid)?.1)?;
            let position = fs::read(cursor)
                .ok()
                .and_then(|b| serde_json::from_slice::<Value>(&b).ok());
            Ok(json!({"data":data,"position":position}))
        }
        "save" => {
            let mut bytes = serde_json::to_vec(&value["header"])?;
            if bytes.len() > 4096 {
                return Err(invalid());
            }
            bytes.push(b'\n');
            serde_json::to_writer(&mut bytes, &value["data"])?;
            if bytes.len() > 64 * 1024 * 1024 {
                return Err(invalid());
            }
            atomic(dir, &doc, &bytes)?;
            Ok(Value::Null)
        }
        "position" => {
            let bytes = serde_json::to_vec(&value)?;
            if bytes.len() > 16384 {
                return Err(invalid());
            }
            atomic(dir, &cursor, &bytes)?;
            Ok(Value::Null)
        }
        _ => Err(invalid()),
    }
}

#[tauri::command]
pub async fn blueprint_recovery(
    auth: tauri::State<'_, AuthManager>,
    account: String,
    op: String,
    id: Option<String>,
    value: Option<Value>,
) -> Result<Value, String> {
    let dir = root(&auth, &account)?;
    let id = if op == "list" {
        Uuid::nil()
    } else {
        Uuid::parse_str(&id.unwrap_or_default()).map_err(|_| "Invalid session")?
    };
    tauri::async_runtime::spawn_blocking(move || access(&dir, &op, id, value.unwrap_or_default()))
        .await
        .map_err(|_| "Blueprint recovery unavailable")?
        .map_err(|_| "Couldn’t read or save this session on this Mac".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn loads_after_reopen_and_keeps_accounts_separate() {
        let parent = std::env::temp_dir().join(Uuid::new_v4().to_string());
        let dir = parent.join("one");
        let id = Uuid::new_v4();
        let data =
            json!({"drawing":{"title":"Math"},"messages":["question"],"checkpoint":"opaque"});
        access(
            &dir,
            "save",
            id,
            json!({"header":{"title":"Math","updated":12},"data":data}),
        )
        .unwrap();
        access(&dir, "position", id, json!({"elapsed":1089})).unwrap();
        assert_eq!(
            access(&dir, "list", id, Value::Null).unwrap()[0]["title"],
            "Math"
        );
        let reopened = access(&dir, "open", id, Value::Null).unwrap();
        assert_eq!(reopened["data"], data);
        assert_eq!(reopened["position"]["elapsed"], 1089);
        assert!(access(&parent.join("two"), "open", id, Value::Null).is_err());
        assert!(access(&dir, "position", id, json!("x".repeat(20000))).is_err());
        assert_eq!(access(&dir, "open", id, Value::Null).unwrap(), reopened);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(
                fs::metadata(dir.join(format!("{id}.sheet")))
                    .unwrap()
                    .permissions()
                    .mode()
                    & 0o777,
                0o600
            );
        }
        access(&dir, "delete", id, Value::Null).unwrap();
        assert!(access(&dir, "open", id, Value::Null).is_err());
        assert!(access(&dir, "save", id, Value::Null).is_err());
        assert_eq!(access(&dir, "list", id, Value::Null).unwrap(), json!([]));
        fs::remove_dir_all(parent).unwrap();
    }
}
