mod codec;
mod control;
mod tutor;
mod output;
mod timing;
use crate::{
    app_control::AppControlState,
    audio::{AudioEngine, MicSender},
    auth::AuthManager,
    session_store::StoredSession,
};
use cpal::traits::{DeviceTrait, HostTrait};
use futures_util::{SinkExt, StreamExt};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    collections::VecDeque,
    sync::{
        atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering},
        Arc, Mutex,
    },
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::{mpsc, oneshot};
use tokio_tungstenite::{connect_async, tungstenite::Message};

#[derive(Default)]
pub struct BridgeVoiceState {
    generation: AtomicU64,
    muted: AtomicBool,
    blueprint_enabled: AtomicBool,
    microphone: Mutex<Option<String>>,
    microphone_switch:
        Mutex<Option<mpsc::Sender<(Option<String>, oneshot::Sender<Result<(), String>>)>>>,
    text: Mutex<Option<mpsc::Sender<String>>>,
}
#[tauri::command]
pub fn list_microphones() -> Result<Vec<String>, String> {
    let devices = cpal::default_host()
        .input_devices()
        .map_err(|e| e.to_string())?;
    Ok(devices.filter_map(|device| device.name().ok()).collect())
}

#[tauri::command]
pub async fn select_microphone(
    state: State<'_, BridgeVoiceState>,
    name: Option<String>,
) -> Result<(), String> {
    if let Some(ref name) = name {
        if !list_microphones()?.contains(name) {
            return Err("Microphone is no longer available".into());
        }
    }
    let sender = state
        .microphone_switch
        .lock()
        .map_err(|_| "Voice unavailable")?
        .clone();
    if let Some(sender) = sender {
        let (reply, response) = oneshot::channel();
        sender
            .send((name.clone(), reply))
            .await
            .map_err(|_| "Session ended")?;
        response.await.map_err(|_| "Session ended")??;
    }
    *state.microphone.lock().map_err(|_| "Voice unavailable")? = name;
    Ok(())
}

#[tauri::command]
pub fn set_call_muted(state: State<'_, BridgeVoiceState>, muted: bool) {
    state.muted.store(muted, Ordering::SeqCst);
}
#[tauri::command]
pub async fn send_desktop_text(
    state: State<'_, BridgeVoiceState>,
    text: String,
) -> Result<(), String> {
    let frame = control::text_frame(&text)?;
    let sender = state
        .text
        .lock()
        .map_err(|_| "Voice unavailable")?
        .clone()
        .ok_or("Start Talk to Vox before sending a message")?;
    sender.send(frame).await.map_err(|_| "Session ended".into())
}
#[tauri::command]
pub async fn set_blueprint_context(
    state: State<'_, BridgeVoiceState>,
    context: Option<Value>,
) -> Result<(), String> {
    if !state.blueprint_enabled.load(Ordering::SeqCst) {
        return Err("This call does not support Blueprint. Update Core and Bridge and reconnect.".into());
    }
    let sender = state.text.lock().map_err(|_| "Voice unavailable")?
        .clone().ok_or("Start Talk to Vox first")?;
    let frame = json!({"type":"blueprint_context","context":context}).to_string();
    if frame.len() > 900_000 {
        sender.send(json!({"type":"blueprint_context","context":null}).to_string()).await.map_err(|_|"Session ended")?;
        return Err("This drawing is too large for voice edits. Use the text box.".into());
    }
    sender.send(frame).await.map_err(|_| "Session ended".into())
}

#[derive(Deserialize)]
struct Bootstrap {
    session_id: String,
    ticket: String,
    media_path: Option<String>,
}
#[allow(clippy::too_many_arguments)]
pub async fn run_session_loop(
    app: AppHandle,
    api_url: String,
    session: StoredSession,
    is_running: Arc<AtomicBool>,
    ready_tx: oneshot::Sender<Result<(), String>>,
    mut stop_rx: oneshot::Receiver<()>,
    mic_level: Arc<AtomicU32>,
    vox_playing: Arc<AtomicBool>,
) -> Result<(), String> {
    let session_started = std::time::Instant::now();
    let mut ready = Some(ready_tx);
    let session_generation = app
        .state::<BridgeVoiceState>()
        .generation
        .fetch_add(1, Ordering::SeqCst)
        + 1;
    let record = |stage: &'static str, metrics: Value| {
        crate::diagnostics::log(stage,json!({"call":session_generation,"elapsed_ms":session_started.elapsed().as_millis(),"metrics":metrics}));
    };
    record("voice_start",json!({}));
    let result=control::until_stopped(&mut stop_rx, async {
        let auth = app.state::<AuthManager>();
        let config = auth.config();
        let (base, token) = if config.supabase_auth {
            (config.connector_api_url.as_str(), auth.connector_access_token().await?)
        } else {
            (api_url.as_str(), session.vox_token.clone())
        };
        let bootstrap_url = crate::sync_client::connector_endpoint(base, "/v1/me/desktop-voice/sessions")?;
        let device_id = app.state::<AppControlState>().device_id();
        record("voice_authorized",json!({}));
        // The endpoint is fixed by the authenticated app configuration. Start TLS
        // while minting the ticket. Do not transmit it until the response matches.
        let media_path=if config.supabase_auth {"/twilio/media?transport=desktop"}else{"/bridge/desktop/voice"};
        let mut url=crate::sync_client::connector_endpoint(&config.bridge_url,media_path)?;
        let scheme=if url.scheme()=="https"{"wss"}else{"ws"};
        url.set_scheme(scheme).map_err(|_|"Invalid voice connection URL")?;
        let clock=||session_started.elapsed().as_millis() as u64;
        let ticket=async {
            let response=reqwest::Client::builder()
                .redirect(reqwest::redirect::Policy::none())
                .timeout(Duration::from_secs(10))
                .build().map_err(|_|"Vox could not start a voice session")?
                .post(bootstrap_url).bearer_auth(token).json(&json!({"device_id": device_id}))
                .send().await.map_err(|_| "Vox could not start a voice session")?;
            if !response.status().is_success() {
                return Err(format!("Vox voice unavailable ({})", response.status()));
            }
            let bootstrap:Bootstrap=response.json().await.map_err(|_|"Invalid voice session")?;
            if config.supabase_auth && bootstrap.media_path.as_deref()!=Some(media_path){
                return Err("Invalid Desktop voice endpoint".into());
            }
            let at=clock();
            record("bootstrap_received",json!({"since_start_ms":at}));
            Ok((bootstrap,at))
        };
        let open=||async {
            let(socket,_)=tokio::time::timeout(Duration::from_secs(10),connect_async(url.as_str())).await.map_err(|_|"Voice connection timed out")?.map_err(|_|"Could not connect to Vox Bridge")?;
            let at=clock();
            record("socket_connected",json!({"since_start_ms":at}));
            Ok::<_,String>((socket,at))
        };
        let ((bootstrap,bootstrap_received_ms),(socket,socket_connected_ms))=tokio::try_join!(ticket,open())?;
        // Bridge closes unauthenticated connections after five seconds.
        let (socket,socket_connected_ms)=if clock().saturating_sub(socket_connected_ms)>3500 {open().await?}else{(socket,socket_connected_ms)};
        let handshake=clock();
        let(mut sender,mut receiver)=socket.split();
        send_frame(&mut sender,Message::Text(json!({"type":"start","ticket":bootstrap.ticket,"client_metrics":true,"workspace_v1":true,"blueprint_v1":true,"tutor_sync":true,"audio_formats":["pcm_s16le_16000","mulaw"]}).to_string().into())).await.map_err(|_|"Voice connection closed")?;
        let first=tokio::time::timeout(Duration::from_secs(15),receiver.next()).await.map_err(|_|"Voice session timed out")?;
        let blueprint_enabled;
        let wideband=match first {Some(Ok(Message::Text(raw)))=>{let frame:Value=serde_json::from_str(&raw).map_err(|_|"Invalid voice handshake")?;if frame["type"]!="connected" || frame["input_mode"]!="stream"{return Err("Voice session rejected".into());}blueprint_enabled=frame["blueprint_v1"]==true;match (frame["audio_format"].as_str(),frame["sample_rate"].as_u64()){(Some("pcm_s16le"),Some(16000))=>true,(Some("mulaw"),Some(8000))=>false,_=>return Err("Voice session rejected".into())}},_=>return Err("Voice session rejected".into())};
        record("bridge_ready",json!({"handshake_ms":clock()-handshake}));
        let(frame_bytes,playback_rate)=if wideband{(640,16000)}else{(160,8000)};
        let mut playback_carry:Option<u8>=None;
        if app.state::<AuthManager>().current_session().as_ref().map(|s|&s.user_id)!=Some(&session.user_id){return Err("Signed out".into());}
        let(mic_tx,mut mic_rx)=mpsc::channel(32);
        let capture_overflow=Arc::new(AtomicBool::new(false));
        let selected_microphone=app.state::<BridgeVoiceState>().microphone.lock().unwrap().clone();
        #[cfg(target_os="macos")]
        let permission=crate::permissions::microphone_state();
        #[cfg(not(target_os="macos"))]
        let permission="unknown";
        record("audio_setup_started",json!({"permission":permission}));
        let mut audio_started_ms = clock();
        let input_sender=MicSender::Bounded(mic_tx.clone(),capture_overflow.clone());
        let level=mic_level.clone();
        let mut engine=tokio::task::spawn_blocking(move || AudioEngine::start_with_device(input_sender,level,selected_microphone))
            .await.map_err(|_|"Microphone unavailable: device setup failed")?.map_err(|e|format!("Microphone unavailable: {e}"))?;
        record("microphone_ready",json!({"since_start_ms":clock(),"setup_ms":clock()-audio_started_ms,"sample_rate":playback_rate,"permission_before":permission}));
        let (microphone_tx, mut microphone_rx)=mpsc::channel::<(Option<String>, oneshot::Sender<Result<(), String>>)>(1);
        let(text_tx,mut text_rx)=mpsc::channel(8);
        if app.state::<AuthManager>().current_session().as_ref().map(|s|&s.user_id)!=Some(&session.user_id){return Err("Signed out".into());}
        app.state::<crate::session::SessionManager>().activate_current(&is_running, || {
            let state=app.state::<BridgeVoiceState>();
            state.blueprint_enabled.store(blueprint_enabled, Ordering::SeqCst);
            state.muted.store(false,Ordering::SeqCst);
            *state.microphone_switch.lock().unwrap()=Some(microphone_tx);
            *state.text.lock().unwrap()=Some(text_tx);
            let _=app.emit("vox-voice-status","active");
            let _=app.emit("vox-voice-session",&bootstrap.session_id);
            if let Some(tx)=ready.take(){let _=tx.send(Ok(()));}
        })?;
        for (stage,elapsed_ms) in [("bootstrap_received",bootstrap_received_ms),("socket_connected",socket_connected_ms),("microphone_ready",session_started.elapsed().as_millis() as u64)] {

            send_frame(&mut sender,Message::Text(json!({"type":"client_metric","stage":stage,"elapsed_ms":elapsed_ms,"generation":0,"buffered_ms":0}).to_string().into())).await?;
        }
        send_frame(&mut sender,Message::Text(json!({"type":"client_metric","stage":"session_ready","elapsed_ms":session_started.elapsed().as_millis() as u64,"generation":0,"buffered_ms":0}).to_string().into())).await?;
        let mut turns=timing::Turns::default();
        let mut generation = 1u64;
        let mut received_audio = false;
        let mut tutor_audio = false;
        let mut writing=tutor::TutorAudio::default();
        let mut output=output::Output::default();
        let mut audio_received=None::<std::time::Instant>;
        let mut last_finished=None::<std::time::Instant>;
        let mut held_at=None::<std::time::Instant>;
        let mut stats=tokio::time::interval(Duration::from_secs(5));
        let mut packets=0u64;
        let mut peak_ms=0u64;
        let mut interruptions=0u64;
        let mut reported_playback = false;
        let mut auth_tick=tokio::time::interval(Duration::from_secs(1));
        let mut tick=tokio::time::interval(Duration::from_millis(10));
        let mut input=VecDeque::<f32>::new();let mut frames=VecDeque::<u8>::new();let mut marks=VecDeque::<String>::new();
        loop {
            tokio::select! {
                _=stats.tick()=>{
                    record("voice_health",json!({"generation":generation,"tutor":tutor_audio,"received_packets":packets,"queued_ms":output.queued(engine.queued_playback_ms(),playback_rate),"peak_ms":peak_ms,"device_ms":engine.queued_playback_ms().round() as u64,"marks":marks.len(),"holds":interruptions}));
                    peak_ms=0;
                },
                _=auth_tick.tick()=>{if app.state::<AuthManager>().current_session().as_ref().map(|s|&s.user_id)!=Some(&session.user_id){break;}},
                selection=microphone_rx.recv()=>{
                    if let Some((name, reply))=selection {
                        let switched_at_ms=session_started.elapsed().as_millis() as u64;
                        let result=AudioEngine::start_with_device(MicSender::Bounded(mic_tx.clone(),capture_overflow.clone()),mic_level.clone(),name);
                        while mic_rx.try_recv().is_ok() {}
                        capture_overflow.store(false,Ordering::Relaxed);
                        record("microphone_switch",json!({"ok":result.is_ok()}));
                        match result {
                            Ok(next)=>{engine=next;audio_started_ms=switched_at_ms;reported_playback=false;input.clear();frames.clear();while mic_rx.try_recv().is_ok() {} mic_level.store(0f32.to_bits(),Ordering::Relaxed);let _=reply.send(Ok(()));},
                            Err(error)=>{let _=reply.send(Err(error));}
                        }
                    }
                },
                samples=mic_rx.recv()=>{
                    let Some(samples)=samples else{break};
                    if capture_overflow.load(Ordering::Relaxed){return Err("Voice input stalled; reconnect".into());}
                    if app.state::<BridgeVoiceState>().muted.load(Ordering::SeqCst){input.clear();frames.clear();continue;}
                    if frames.len()>8000 || input.len()+samples.len()>16000 {return Err("Voice input stalled; reconnect".into());}
                    turns.observe(&samples,clock());
                    input.extend(samples);
                    if wideband{frames.extend(input.drain(..).flat_map(codec::encode_s16le));}else{while input.len()>=2{let a=input.pop_front().unwrap();let b=input.pop_front().unwrap();frames.push_back(codec::encode((a+b)*0.5));}}
                    while frames.len()>=frame_bytes {let bytes:Vec<u8>=frames.drain(..frame_bytes).collect();
                        if writing.observe(&bytes,wideband,std::time::Instant::now()) {
                            engine.hold_tutor_playback(true);
                            held_at=Some(std::time::Instant::now());
                            interruptions+=1;
                            record("voice_hold",json!({"generation":generation,"queued_ms":output.queued(engine.queued_playback_ms(),playback_rate)}));
                        }
                        send_frame(&mut sender,Message::Binary(bytes.into())).await.map_err(|_|"Voice disconnected")?;}
                },
                text=text_rx.recv()=>{if let Some(frame)=text{send_frame(&mut sender,Message::Text(frame.into())).await.map_err(|_|"Voice disconnected")?;}},
                frame=receiver.next()=>match frame {
                    Some(Ok(Message::Binary(bytes)))=>{
                        if bytes.len()>8192 {
                            record("invalid_audio_packet",json!({"bytes":bytes.len()}));
                            return Err("Invalid voice packet".into());
                        }
                        packets+=1;
                        let first_received_ms = (!received_audio).then(|| session_started.elapsed().as_millis() as u64);
                        received_audio = true;
                        let pcm:Vec<f32>=if wideband{codec::decode_s16le(&mut playback_carry,&bytes)}else{bytes.iter().map(|&b|codec::decode(b)).collect()};let skip=writing.push(pcm.len(),playback_rate);if skip<pcm.len(){output.push(&pcm[skip..],playback_rate)?;
                            output.pump(&engine,playback_rate);
                            peak_ms=peak_ms.max(output.queued(engine.queued_playback_ms(),playback_rate));}
                        if let Some(elapsed_ms) = first_received_ms {
                            audio_received=Some(std::time::Instant::now());
                            record("first_audio_received",json!({"generation":generation,"turn":turns.turn,"since_estimated_end_ms":turns.since_end(elapsed_ms),"since_final_ms":turns.since_final(elapsed_ms),"gap_since_last_playback_ms":last_finished.take().map(|v|v.elapsed().as_millis())}));
                            send_frame(&mut sender,Message::Text(json!({"type":"client_metric","stage":"first_audio_received","elapsed_ms":elapsed_ms,"generation":generation,"buffered_ms":engine.queued_playback_ms() as u64}).to_string().into())).await?;
                        }
                    },
                    Some(Ok(Message::Text(raw)))=>{
                        let mut frame:Value=serde_json::from_str(&raw).map_err(|_|"Invalid voice message")?;
                        if frame["type"]=="voice_timing" {
                            if let Some(data)=turns.event(&frame,clock()){record("voice_timing",data);}
                            continue;
                        }
                        if frame["type"]=="workspace" && raw.len()<=4096 {
                            if app.state::<BridgeVoiceState>().generation.load(Ordering::SeqCst)==session_generation {
                                let _=app.emit_to("main","vox-workspace",frame);
                            }
                            continue;
                        }
                        if matches!(frame["type"].as_str(),Some("blueprint_transcript"|"blueprint_restore_failed"|"blueprint_review")) && raw.len()<=16384 {
                            if app.state::<BridgeVoiceState>().generation.load(Ordering::SeqCst)==session_generation {
                                let _=app.emit_to("main","vox-blueprint",frame);
                            }
                            continue;
                        }
                        if frame["type"]=="blueprint" && raw.len()<=900_000 &&
                            app.state::<BridgeVoiceState>().generation.load(Ordering::SeqCst)==session_generation {
                            tutor_audio=frame["tutor"].is_string();
                            writing.begin(&mut frame);
                            record("blueprint_frame",json!({"generation":generation,"tutor":tutor_audio,"prefetched":frame["prefetched"].as_bool(),"timed_words":frame["words"].as_array().map(Vec::len),"duration_ms":frame["duration"].as_u64(),"resume_offset_ms":frame["offset"].as_u64()}));
                            let _=app.emit_to("main","vox-blueprint",frame);
                            continue;
                        }
                        if matches!(frame["type"].as_str(),Some("clear"|"audio_start")){
                            if let Some(event)=writing.clear(output.queued(engine.queued_playback_ms(),playback_rate)){let _=app.emit_to("main","vox-blueprint",event);}
                            if frame["type"]=="audio_start"{engine.hold_tutor_playback(false);}
                        }
                        match frame["type"].as_str(){Some("audio_start")=>{tutor_audio=false;let next=frame["generation"].as_u64().unwrap_or(generation);if next!=generation{engine.reset_playback_measurement();reported_playback=false;}generation=next;received_audio=false;},Some("clear")=>{
                            record("playback_clear",json!({"generation":generation,"after_hold_ms":held_at.take().map(|v|v.elapsed().as_millis()),"discarded_ms":output.queued(engine.queued_playback_ms(),playback_rate)}));
                            output.clear();engine.clear_playback();playback_carry=None;marks.clear();generation=frame["generation"].as_u64().unwrap_or(generation);received_audio=false;reported_playback=false;},Some("mark")=>{if let Some(name)=frame["name"].as_str(){writing.mark();marks.push_back(name.into());}},Some("error")=>return Err("Voice session failed".into()),_=>{}}
                    },
                    Some(Ok(Message::Ping(bytes)))=>{send_frame(&mut sender,Message::Pong(bytes)).await.map_err(|_|"Voice disconnected")?;},
                    Some(Ok(Message::Close(frame)))=>{record("socket_close",json!({"code":frame.map(|f|u16::from(f.code))}));break;},
                    None=>{record("socket_eof",json!({}));break;},Some(Err(_))=>return Err("Voice disconnected".into()),_=>{}
                },
                _=tick.tick()=>{
                    let now=std::time::Instant::now();
                    let device=engine.queued_playback_ms();
                    if output.stalled(device,tutor_audio && writing.held(now),now){
                        record("playback_stalled",json!({"generation":generation,"device_ms":device,"queued_ms":output.queued(device,playback_rate)}));
                        return Err("Voice output stopped responding; reconnect".into());
                    }
                    output.pump(&engine,playback_rate);
                    if tutor_audio {
                        engine.hold_tutor_playback(writing.held(now));
                        if let Some(event)=writing.progress(output.queued(engine.queued_playback_ms(),playback_rate),now){
                            let _=app.emit_to("main","vox-blueprint",event);
                        }
                    }
                    if !reported_playback {
                        if let Some(elapsed) = engine.playback_started_after_ms() {
                            reported_playback = true;
                            record("playback_started",json!({"generation":generation,"turn":turns.turn,"since_estimated_end_ms":turns.since_end(clock()),"since_final_ms":turns.since_final(clock()),"from_audio_ms":audio_received.take().map(|v|v.elapsed().as_millis()),"queued_ms":output.queued(engine.queued_playback_ms(),playback_rate)}));
                            send_frame(&mut sender,Message::Text(json!({"type":"client_metric","stage":"first_playback_started","elapsed_ms":audio_started_ms+elapsed,"generation":generation,"buffered_ms":engine.queued_playback_ms() as u64}).to_string().into())).await?;
                        }
                    }
                    let playing=engine.is_playing() || output.queued(0.0,playback_rate)>0;vox_playing.store(playing,Ordering::Relaxed);
                    if !playing {while let Some(name)=marks.pop_front(){
                        last_finished=Some(std::time::Instant::now());
                        record("playback_finished",json!({"generation":generation}));
                        send_frame(&mut sender,Message::Text(json!({"type":"playback_finished","name":name}).to_string().into())).await.map_err(|_|"Voice disconnected")?;}}
                }
            }
        }
        engine.clear_playback();let _=tokio::time::timeout(Duration::from_secs(1),sender.close()).await;Ok(())
    }).await;
    let cause = result.as_ref().err().map(|s|match s.as_str(){
        "Voice session cancelled"=>"cancelled",
        "Voice input stalled; reconnect"=>"capture_stalled",
        "Voice output stopped responding; reconnect"=>"output_stalled",
        "Voice reply exceeded the buffer limit"=>"output_limit",
        "Invalid voice packet"=>"invalid_packet",
        "Voice session failed"=>"server_error",
        "Voice disconnected" | "Voice connection closed"=>"disconnected",
        s if s.starts_with("Microphone unavailable")=>"audio_device",
        s if s.contains("timed out")=>"timeout",
        s if s.starts_with("Vox voice unavailable")=>"bootstrap",
        "Signed out"=>"sign_out",
        _=>"session_error",
    });
    record("voice_end",json!({"reason":cause.unwrap_or("closed")}));
    is_running.store(false, Ordering::SeqCst);
    vox_playing.store(false, Ordering::SeqCst);
    let state = app.state::<BridgeVoiceState>();
    if state.generation.load(Ordering::SeqCst) == session_generation {
        state.blueprint_enabled.store(false, Ordering::SeqCst);
        *state.text.lock().unwrap() = None;
        *app.state::<BridgeVoiceState>()
            .microphone_switch
            .lock()
            .unwrap() = None;
    }
    if let Some(tx) = ready.take() {
        let _ = tx.send(result.clone());
    }
    if state.generation.load(Ordering::SeqCst) != session_generation {
        return result;
    }
    let _ = app.emit("vox-voice-status", "ended");
    if let Err(error) = &result {
        if error != "Voice session cancelled" {
            let _ = app.emit("vox-voice-error", error);
        }
    }
    result
}

async fn send_frame<S>(sender: &mut S, message: Message) -> Result<(), String>
where
    S: futures_util::Sink<Message> + Unpin,
{
    tokio::time::timeout(Duration::from_secs(1), sender.send(message))
        .await
        .map_err(|_| "Voice connection stalled".to_string())?
        .map_err(|_| "Voice disconnected".to_string())
}

#[cfg(test)]
mod lesson_test;
