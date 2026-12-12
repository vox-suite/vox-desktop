//! Authenticated upload and polling for temporary AssemblyAI meeting jobs.
use crate::{auth::AuthManager, meetings, sync_client::connector_endpoint};
use anyhow::{anyhow, bail, ensure, Result};
use serde::Deserialize;
use std::{
    future::Future,
    path::Path,
    sync::{
        atomic::{AtomicBool, Ordering},
        OnceLock,
    },
    time::Duration,
};
use tauri::{AppHandle, Manager};
use tokio::io::AsyncReadExt;
use vox_meeting_store::Segment;

const TRANSCRIPTIONS: &str = "/v1/connector-accounts/meetings/transcriptions";

#[derive(Deserialize)]
struct Submitted {
    ticket: String,
}

#[derive(Deserialize)]
#[serde(tag = "status", rename_all = "snake_case")]
enum Progress {
    Pending,
    Complete { segments: Vec<Segment> },
    Failed,
    Expired,
}

async fn cancelable<F: Future>(stop: &AtomicBool, work: F) -> Result<F::Output> {
    tokio::select! {
        biased;
        _ = async {
            while !stop.load(Ordering::SeqCst) {
                tokio::time::sleep(Duration::from_millis(200)).await;
            }
        } => bail!("Transcription stopped; temporary audio was kept"),
        result = work => Ok(result),
    }
}

async fn upload(auth: &AuthManager, owner: &str, audio: &Path) -> Result<String> {
    static CLIENT: OnceLock<Result<reqwest::Client, reqwest::Error>> = OnceLock::new();
    let client = CLIENT
        .get_or_init(|| {
            reqwest::Client::builder()
                .connect_timeout(Duration::from_secs(12))
                .redirect(reqwest::redirect::Policy::none())
                .build()
        })
        .as_ref()
        .map_err(|_| anyhow!("Could not start the transcription client"))?;
    let jwt = auth
        .connector_access_token_for(Some(owner))
        .await
        .map_err(anyhow::Error::msg)?;
    let url = connector_endpoint(&auth.config().connector_api_url, TRANSCRIPTIONS)
        .map_err(anyhow::Error::msg)?;
    let file = tokio::fs::File::open(audio).await?;
    let length = file.metadata().await?.len();
    let chunks = futures_util::stream::try_unfold(file, |mut file| async move {
        let mut bytes = vec![0; 64 * 1024];
        let read = file.read(&mut bytes).await?;
        bytes.truncate(read);
        Ok::<_, std::io::Error>((read != 0).then_some((bytes, file)))
    });
    let response = client
        .post(url)
        .bearer_auth(jwt)
        .header(reqwest::header::CONTENT_LENGTH, length)
        .header(reqwest::header::CONTENT_TYPE, "audio/wav")
        .timeout(Duration::from_secs(330))
        .body(reqwest::Body::wrap_stream(chunks))
        .send()
        .await
        .map_err(|_| anyhow!("Could not upload meeting audio to Vox"))?;
    ensure!(
        response.status().is_success(),
        "Meeting audio upload failed ({})",
        response.status()
    );
    let result: Submitted = response
        .json()
        .await
        .map_err(|_| anyhow!("Invalid transcription receipt"))?;
    Ok(result.ticket)
}

async fn remember(path: &Path, ticket: &str) -> Result<()> {
    let temporary = path.with_extension(format!("{}.tmp", uuid::Uuid::new_v4()));
    tokio::fs::write(&temporary, ticket).await?;
    if let Err(error) = tokio::fs::rename(&temporary, path).await {
        let _ = tokio::fs::remove_file(&temporary).await;
        return Err(error.into());
    }
    Ok(())
}

async fn infer_inner(app: &AppHandle, owner: &str, audio: &Path) -> Result<(Vec<Segment>, String)> {
    let auth = app.state::<AuthManager>();
    let receipt = audio.with_extension("assemblyai-ticket");
    let ticket = match tokio::fs::read_to_string(&receipt).await {
        Ok(ticket) if ticket == "provider_failed" => {
            bail!("AssemblyAI could not transcribe the track; Vox kept the original audio");
        }
        Ok(ticket) => ticket,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            let ticket = upload(&auth, owner, audio).await?;
            remember(&receipt, &ticket).await?;
            ticket
        }
        Err(error) => return Err(error.into()),
    };
    let input = serde_json::json!({ "ticket": &ticket });
    let until = tokio::time::Instant::now() + Duration::from_secs(30 * 60);
    loop {
        ensure!(
            tokio::time::Instant::now() < until,
            "Transcription is still processing; Vox will resume checking"
        );
        let progress = meetings::request(
            &auth,
            owner,
            reqwest::Method::POST,
            "/transcriptions/status",
            &[],
            Some(input.clone()),
        )
        .await
        .map_err(anyhow::Error::msg)?;
        match serde_json::from_value(progress)
            .map_err(|_| anyhow!("Unexpected transcription status"))?
        {
            Progress::Complete { segments } => return Ok((segments, ticket)),
            Progress::Pending => tokio::time::sleep(Duration::from_secs(3)).await,
            Progress::Expired => {
                tokio::fs::remove_file(&receipt).await?;
                bail!("The transcription job expired; Vox will submit the retained audio again");
            }
            Progress::Failed => {
                if remove(app, owner, &ticket).await {
                    remember(&receipt, "provider_failed").await?;
                }
                bail!("AssemblyAI could not transcribe the track; Vox kept the original audio");
            }
        }
    }
}

pub(crate) async fn infer(
    app: &AppHandle,
    owner: &str,
    audio: &Path,
    stop: &AtomicBool,
) -> Result<(Vec<Segment>, String)> {
    cancelable(stop, infer_inner(app, owner, audio)).await?
}

pub(crate) async fn remove(app: &AppHandle, owner: &str, ticket: &str) -> bool {
    meetings::request(
        &app.state::<AuthManager>(),
        owner,
        reqwest::Method::DELETE,
        "/transcriptions",
        &[],
        Some(serde_json::json!({ "ticket": ticket })),
    )
    .await
    .is_ok()
}
