//! Local diagnostics. Keep untrusted payloads (including error strings) out
//! of this channel. The writer never blocks the audio callback or the UI.
use serde_json::{json, Value};
use std::{
    fs::{self, OpenOptions},
    io::{self, Write},
    path::{Path, PathBuf},
    sync::{
        mpsc::{sync_channel, SyncSender},
        OnceLock,
    },
    time::Duration,
};

const LIMIT: u64 = 2 * 1024 * 1024;
static LOG: OnceLock<SyncSender<Record>> = OnceLock::new();
struct Record {
    name: &'static str,
    fields: Value,
    flush: Option<SyncSender<()>>,
}
fn directory(home: &Path) -> io::Result<PathBuf> {
    let mut dir = home.to_owned();
    for name in [".Vox", "logs"] {
        dir.push(name);
        let mut b = fs::DirBuilder::new();
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt;
            b.mode(0o700);
        }
        if let Err(e) = b.create(&dir) {
            if e.kind() != io::ErrorKind::AlreadyExists {
                return Err(e);
            }
        }
        if !fs::symlink_metadata(&dir)?.is_dir() {
            return Err(io::Error::other("invalid log directory"));
        }
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&dir, fs::Permissions::from_mode(0o700))?;
    }
    Ok(dir)
}
fn append(dir: &Path, line: &[u8], limit: u64) -> io::Result<()> {
    let path = dir.join("desktop.jsonl");
    if let Ok(meta) = fs::symlink_metadata(&path) {
        if !meta.is_file() {
            return Err(io::Error::other("invalid log file"));
        }
        if meta.len() + line.len() as u64 > limit {
            for i in (1..=3).rev() {
                let old = if i == 1 {
                    path.clone()
                } else {
                    dir.join(format!("desktop.{}.jsonl", i - 1))
                };
                if let Err(e) = fs::rename(old, dir.join(format!("desktop.{i}.jsonl"))) {
                    if e.kind() != io::ErrorKind::NotFound {
                        return Err(e);
                    }
                }
            }
        }
    }
    let mut opts = OpenOptions::new();
    opts.create(true).append(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    opts.open(path)?.write_all(line)
}
pub fn init() {
    let Some(home) = std::env::home_dir() else {
        return;
    };
    let Ok(dir) = directory(&home) else { return };
    let (tx, rx) = sync_channel::<Record>(512);
    if LOG.set(tx).is_err() {
        return;
    }
    let _=std::thread::Builder::new().name("vox-diagnostics".into()).spawn(move||{
        let run=uuid::Uuid::new_v4().to_string();
        let marker=dir.join("active");
        for record in rx {
            let mut fields=record.fields;
            if record.name=="desktop_ready"{
                fields["previous_unclean_exit"]=json!(marker.exists());
                let _=OpenOptions::new().write(true).create_new(true).open(&marker);
            }
            let event=json!({"utc":chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis,true),
              "version":env!("CARGO_PKG_VERSION"),"run":run,"event":record.name,"fields":fields});
            let mut bytes=event.to_string().into_bytes();
            bytes.push(b'\n');
            let _=append(&dir,&bytes,LIMIT);
            if record.name=="desktop_exit" {let _=fs::remove_file(&marker);}
            if let Some(tx)=record.flush{let _=tx.try_send(());}
        }
    });
    let original = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let at=info.location().map(|loc|json!({"source":Path::new(loc.file()).file_name().and_then(|s|s.to_str()),"line":loc.line()}));
        critical("rust_panic", json!({"location":at}));
        original(info)
    }));
    log(
        "desktop_start",
        json!({"os":std::env::consts::OS,"arch":std::env::consts::ARCH}),
    );
}
pub fn log(name: &'static str, fields: Value) {
    if let Some(tx) = LOG.get() {
        let _ = tx.try_send(Record {
            name,
            fields,
            flush: None,
        });
    }
}
pub fn critical(name: &'static str, fields: Value) {
    if let Some(tx) = LOG.get() {
        let (done, rx) = sync_channel(1);
        if tx
            .try_send(Record {
                name,
                fields,
                flush: Some(done),
            })
            .is_ok()
        {
            let _ = rx.recv_timeout(Duration::from_millis(250));
        }
    }
}
#[tauri::command]
pub fn report_ui_fault(kind: &str) {
    let key = match kind {
        "render" => "render_failed",
        "promise" => "unhandled_rejection",
        "script" => "script_error",
        _ => return,
    };
    log(key, json!({}));
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn private_logs_rotate_and_bound_total_files() {
        let home = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        fs::create_dir(&home).unwrap();
        let dir = directory(&home).unwrap();
        for i in 0..8 {
            append(&dir, format!("{i}\n").as_bytes(), 2).unwrap();
        }
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 4);
        assert_eq!(
            fs::read_to_string(dir.join("desktop.3.jsonl")).unwrap(),
            "4\n"
        );
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            for p in [&dir, &dir.join("desktop.jsonl")] {
                assert_eq!(fs::metadata(p).unwrap().permissions().mode() & 0o077, 0);
            }
        }
        fs::remove_dir_all(home).unwrap();
    }
}
