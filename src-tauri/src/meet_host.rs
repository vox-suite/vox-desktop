// Chrome starts a new process for this port. Never initialize Tauri or capture audio here.
use anyhow::{ensure, Result};
use std::{
    io::{ErrorKind, Read},
    path::PathBuf,
};
use vox_meeting_recorder::signals::Frame;
const ORIGIN: &str = "chrome-extension://efkkoicifdflgnobefgkpblemkcilefa/";
pub fn directory() -> PathBuf {
    PathBuf::from(std::env::var_os("HOME").unwrap_or_default())
        .join("Library/Application Support/com.voxagent.desktop/call-state")
}
pub fn register() -> Result<()> {
    let home =
        PathBuf::from(std::env::var_os("HOME").ok_or_else(|| anyhow::anyhow!("missing home"))?);
    let location = home.join("Library/Application Support/Google/Chrome/NativeMessagingHosts");
    std::fs::create_dir_all(&location)?;
    let manifest = serde_json::json!({"name":"in.callvox.meeting","description":"Vox meeting state","path":std::env::current_exe()?,"type":"stdio","allowed_origins":[ORIGIN]});
    std::fs::write(
        location.join("in.callvox.meeting.json"),
        serde_json::to_vec(&manifest)?,
    )?;
    Ok(())
}
pub fn dispatch() -> bool {
    if std::env::args_os().nth(1).as_deref() != Some(std::ffi::OsStr::new(ORIGIN)) {
        return false;
    }
    if let Err(e) = listen() {
        eprintln!("Vox Meet bridge: {e}");
    }
    true
}
fn listen() -> Result<()> {
    let dir = directory();
    vox_meeting_store::private_dir(&dir)?;
    let mut input = std::io::stdin().lock();
    loop {
        let mut len = [0; 4];
        match input.read_exact(&mut len) {
            Err(e) if e.kind() == ErrorKind::UnexpectedEof => break,
            r => r?,
        }
        let size = u32::from_ne_bytes(len) as usize;
        ensure!((1..=2048).contains(&size), "invalid frame size");
        let mut data = vec![0; size];
        input.read_exact(&mut data)?;
        let frame: Frame = serde_json::from_slice(&data)?;
        frame.write(&dir.join("meet"))?;
    }
    let _ = std::fs::remove_file(dir.join("meet"));
    Ok(())
}
