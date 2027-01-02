//! Real desktop voice protocol with a synthetic caller and a wall-clock audio sink.
//! The browser driver supplies the actual editor context and every new receipt.
use super::*;
use std::{collections::VecDeque, io::BufRead};

fn prompt(dir: &std::path::Path, name: &str) -> Result<VecDeque<Vec<u8>>> {
    let mut reader = hound::WavReader::open(dir.join(format!("{name}.wav")))?;
    ensure!(
        reader.spec().sample_rate == 16000
            && reader.spec().channels == 1
            && reader.duration() < 16_000 * 16
    );
    let samples = reader
        .samples::<i16>()
        .collect::<std::result::Result<Vec<_>, _>>()?;
    Ok(samples
        .chunks(320)
        .map(|chunk| {
            let mut data: Vec<u8> = chunk
                .chunks_exact(2)
                .map(|p| codec::encode((p[0] as f32 + p[1] as f32) / 65536.))
                .collect();
            data.resize(160, 255);
            data
        })
        .collect())
}

fn save(dir: &std::path::Path, n: usize, pcm: &[i16]) -> Result<()> {
    if pcm.is_empty() {
        return Ok(());
    }
    let mut wav = hound::WavWriter::create(
        dir.join(format!("voice-{n}.wav")),
        hound::WavSpec {
            channels: 1,
            sample_rate: 8000,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        },
    )?;
    for value in pcm {
        wav.write_sample(*value)?;
    }
    wav.finalize()?;
    Ok(())
}

#[tokio::test]
#[ignore = "Uses a live authenticated Vox call. Start through tests/blueprint-tutor-live.mjs"]
async fn live_tutor() -> Result<()> {
    let dir = PathBuf::from(std::env::var("VOX_TUTOR_DIR")?);
    ensure!(dir.is_absolute() && dir.is_dir() && !dir.join("part-99-0.wav").exists());
    crate::diagnostics::init();
    crate::diagnostics::log("benchmark_start", json!({"exercises":8}));
    let mut input = prompt(&dir, "start")?;
    let mut question = prompt(&dir, "question")?;
    let mut resume = prompt(&dir, "resume")?;
    let session = crate::session_store::load_session()
        .map_err(anyhow::Error::msg)?
        .context("Sign in to Vox Desktop")?;
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(32))
        .build()?;
    let t = Instant::now();
    let (mut socket, wide) = open(&client, &session.access_token).await?;
    ensure!(!wide, "This test requires an 8 kHz mu-law connection");
    emit(t, "connected", 99, json!(null));
    let (tx, mut rx) = tokio::sync::mpsc::channel::<Value>(5);
    std::thread::spawn(move || {
        for line in std::io::stdin().lock().lines().map_while(Result::ok) {
            let Ok(value) = serde_json::from_str::<Value>(&line) else {
                break;
            };
            if line.len() > 8100 || value["tutor"] != true || tx.blocking_send(value).is_err() {
                break;
            }
        }
    });
    receive_clip(&mut socket, false, t, 99, &dir).await?;
    let context = timeout(Duration::from_secs(8), rx.recv())
        .await?
        .context("No initial context")?;
    send(
        &mut socket,
        json!({"type":"blueprint_context","context":context}),
    )
    .await?;
    let mut tick = tokio::time::interval(Duration::from_millis(20));
    tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    let mut mark: Option<Value> = None;
    let mut started: Option<Instant> = None;
    let mut pcm = vec![];
    let mut expected_tail = vec![];
    let mut cutoff = 0;
    let mut interrupt_ms = 0;
    let mut continued = false;
    let mut writing = super::super::tutor::TutorAudio::default();
    let mut hold = None::<usize>;
    let mut exercise = 0;
    let mut steps = 0;
    let mut clip = 0;
    let mut asked = false;
    let mut cleared = false;
    let mut answered = false;
    let mut resumed = false;
    let mut finished = false;
    let mut resume_at = None;
    let mut last_progress = Instant::now();
    let mut acknowledged = 0;
    let mut question_id = None;
    emit(t, "start", 0, json!(null));
    loop {
        ensure!(
            t.elapsed().as_secs() < 1200 && last_progress.elapsed().as_secs() < 55,
            "Timed out waiting for the tutor"
        );
        tokio::select! {
            _=tick.tick()=>{
                if steps==2 && !asked && started.is_some_and(|at|at.elapsed()>=Duration::from_millis(interrupt_ms)){
                    input=std::mem::take(&mut question);asked=true;
                    emit(t,"interrupt",clip,json!(null));
                }
                if resume_at.is_some_and(|at|Instant::now()>=at) && !resumed{
                    ensure!(answered && acknowledged==2);
                    resumed=true;
                    input=std::mem::take(&mut resume);
                    emit(t,"resume",clip,json!(null));
                }
                let data=input.pop_front();
                if data.is_some() && input.is_empty(){emit(t,"speech_end",clip,json!(null));}
                let bytes=data.unwrap_or_else(||vec![255;160]);
                let now=std::time::Instant::now();
                let elapsed=started.map(|at|at.elapsed().as_millis() as usize).unwrap_or_default();
                if writing.observe(&bytes,false,now) {
                    hold=Some(elapsed);
                    emit(t,"held",clip,json!({"played_ms":elapsed}));
                }
                socket.send(Message::Binary(bytes.into())).await?;
                let played=hold.map_or(elapsed,|at|elapsed.min(at)+elapsed.saturating_sub(at+1250));
                let queued=(pcm.len()/8).saturating_sub(played);
                if let Some(event)=writing.progress(queued as u64,now){ emit(t,"ink",clip,event); }
                if mark.is_some() && started.is_some() && queued==0 {
                    ensure!(hold.is_none(),"Unconfirmed local pause");
                    let name=mark.take().unwrap();
                    send(&mut socket,json!({"type":"playback_finished","name":name})).await?;
                    save(&dir,clip,&pcm)?;
                    emit(t,"played",clip,json!({"duration_ms":pcm.len()/8}));
                    started=None;pcm.clear();
                    last_progress=Instant::now();
                    if answered && !resumed {resume_at=Some(Instant::now()+Duration::from_millis(1150));}
                    if finished {break;}
                }
            }
            context=rx.recv()=>{
                let c=context.context("Editor closed")?;
                ensure!(c["total"]==steps && Some(&c["selected"])==question_id.as_ref(),"Wrong step in editor receipt");
                acknowledged=steps;
                send(&mut socket,json!({"type":"blueprint_context","context":c})).await?;
                emit(t,"receipt",clip,json!(steps));
            }
            msg=socket.next()=>{
                match msg.context("Disconnected")??{
                    Message::Binary(bytes)=>{
                        let skip=writing.push(bytes.len(),8000);
                        if skip==bytes.len(){continue;}
                        if started.is_none(){started=Some(Instant::now());emit(t,"audio",clip,json!(null));}
                        pcm.extend(bytes[skip..].iter().map(|b|(codec::decode(*b)*32768.) as i16));
                        ensure!(pcm.len()<8000*60);
                    }
                    Message::Text(text)=>{
                        let mut frame:Value=serde_json::from_str(&text)?;
                        match frame["type"].as_str(){
                            Some("blueprint")=>{
                                ensure!(started.is_none()&&mark.is_none(),"Advanced before playback completed");
                                ensure!(acknowledged==steps,"Advanced before sheet receipt");
                                clip+=1;
                                writing.begin(&mut frame);
                                hold=None;
                                last_progress=Instant::now();
                                emit(t,"frame",clip,frame.clone());
                                let ops=frame["blueprint"]["operations"].as_array().context("Missing steps")?;
                                if frame["resume"].is_string(){
                                    ensure!(resumed && !continued && frame["offset"]==cutoff && Some(&frame["resume"])==question_id.as_ref() && ops.is_empty(),"Wrong resume target");
                                    continued=true;
                                }else if asked && !resumed{
                                    ensure!(cleared && ops.is_empty() && frame["tutor"]=="paused","Question changed lesson");
                                    answered=true;
                                }else{
                                    ensure!(ops.len()==1 && ops[0]["kind"]=="add" && ops[0]["note"]==frame["reply"],"Narration does not match the written step");
                                    let current=frame["lesson"]["exercise"].as_u64().context("No exercise counter")?;
                                    ensure!(frame["lesson"]["total"]==8 && (current==exercise+1 || current==exercise && exercise>0),"Skipped exercise or wrong lesson size");
                                    exercise=current;
                                    steps+=1;
                                    if steps==2{
                                        let cues=frame["cues"].as_array().context("No symbol map on line two")?;
                                        let word=cues[cues.len()/2][1].as_u64().context("No target word")?;
                                        interrupt_ms=frame["words"][word as usize][0].as_u64().context("No word timing on line two")?;
                                        ensure!(interrupt_ms>0);
                                    }
                                    question_id=Some(ops[0]["id"].clone());
                                    finished=frame["tutor"]=="done";
                                }
                            }
                            Some("clear")=>{
                                if asked && !answered && !cleared {
                                    cleared=true;
                                    ensure!(started.is_some(),"Speech failed to interrupt a playing step");
                                    let elapsed=hold.unwrap_or_else(||started.unwrap().elapsed().as_millis() as usize);
                                    ensure!(elapsed<=interrupt_ms as usize+1250,"Late speech detection");
                                    emit(t,"cleared",clip,json!({"played_ms":elapsed,"buffer_ms":pcm.len()/8}));
                                    ensure!(elapsed*8<pcm.len());
                                    cutoff=elapsed;
                                    expected_tail=pcm[elapsed*8..].to_vec();
                                    save(&dir,clip,&pcm[..elapsed*8])?;
                                }
                                if let Some(event)=writing.clear((pcm.len()/8).saturating_sub(cutoff) as u64){emit(t,"ink",clip,event);}
                                mark=None;pcm.clear();started=None;hold=None;
                            }
                            Some("mark")=>{
                                if continued && !expected_tail.is_empty(){
                                    ensure!(pcm==expected_tail,"Resumed audio is not the exact remaining waveform");
                                    emit(t,"tail_verified",clip,json!({"samples":pcm.len(),"offset_ms":cutoff}));
                                    expected_tail.clear();
                                }
                                writing.mark();
                                mark=Some(frame["name"].clone());
                                save(&dir,clip,&pcm)?;
                                emit(t,"buffered",clip,json!({"duration_ms":pcm.len()/8}));
                            }
                            Some("error")=>anyhow::bail!("Voice error"),
                            _=>{}
                        }
                    }
                    Message::Close(_)=>anyhow::bail!("Voice closed"),
                    _=>{}
                }
            }
        }
    }
    emit(
        t,
        "done",
        clip,
        json!({"exercises":exercise,"steps":steps,"acknowledged":acknowledged}),
    );
    crate::diagnostics::critical(
        "benchmark_complete",
        json!({"steps":steps,"exercises":exercise,"acknowledged":acknowledged}),
    );
    socket.close(None).await?;
    ensure!(
        cleared
            && answered
            && resumed
            && continued
            && exercise == 8
            && steps >= 8
            && acknowledged == steps
    );
    Ok(())
}

// Opt-in production transport check. Only synthetic caller audio and the test
// renderer's context cross this socket. No library writes on the real account.
#[tokio::test]
#[ignore = "Uses a live authenticated Vox call and a browser test document"]
async fn live_workspace() -> Result<()> {
    let dir = PathBuf::from(std::env::var("VOX_WORKSPACE_DIR")?);
    ensure!(dir.is_absolute() && dir.is_dir() && !dir.join("part-99-0.wav").exists());
    let mut audio = prompt(&dir, "start")?;
    let account = crate::session_store::load_session()
        .map_err(anyhow::Error::msg)?
        .context("Sign in to Vox Desktop")?;
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(32))
        .build()?;
    let info: Bootstrap = client
        .post(format!("{API}/v1/me/desktop-voice/sessions"))
        .bearer_auth(account.access_token)
        .json(&json!({"device_id":null}))
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;
    let (mut socket, _) =
        connect_async("wss://api.callvox.in/twilio/media?transport=desktop").await?;
    send(&mut socket,json!({"type":"start","ticket":info.ticket,"workspace_v1":true,"blueprint_v1":true,"tutor_sync":true,"audio_formats":["mulaw"]})).await?;
    let hello: Value = serde_json::from_str(
        timeout(Duration::from_secs(15), socket.next())
            .await?
            .context("no handshake")??
            .to_text()?,
    )?;
    ensure!(
        hello["type"] == "connected"
            && hello["audio_format"] == "mulaw"
            && hello["blueprint_v1"] == true
    );
    let t = Instant::now();
    emit(t, "tts", 0, hello["tts"].clone());
    receive_clip(&mut socket, false, t, 99, &dir).await?;
    let (tx, mut rx) = tokio::sync::mpsc::channel::<Value>(8);
    std::thread::spawn(move || {
        for line in std::io::stdin().lock().lines().map_while(Result::ok) {
            let Ok(ctx) = serde_json::from_str::<Value>(&line) else {
                break;
            };
            if line.len() > 8192
                || !(ctx.is_null() || ctx["tutor"] == true || ctx["declined"] == true)
                || tx.blocking_send(ctx).is_err()
            {
                break;
            }
        }
    });
    let mut clock = tokio::time::interval(Duration::from_millis(20));
    clock.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    let mut writing = super::super::tutor::TutorAudio::default();
    let mut pcm = vec![];
    let mut mark: Option<Value> = None;
    let mut start: Option<Instant> = None;
    let mut clip = 1;
    let mut done = false;
    let mut frames = 0;
    let mut opened = false;
    emit(t, "caller", 0, json!(null));
    loop {
        ensure!(t.elapsed().as_secs() < 150, "Voice test timed out");
        tokio::select! {
            _=clock.tick()=>{
                let bytes=audio.pop_front();
                if bytes.is_some() && audio.is_empty(){emit(t,"speech_end",0,json!(null));}
                socket.send(Message::Binary(bytes.unwrap_or_else(||vec![255;160]).into())).await?;
                if let Some(at)=start{
                    let queued=(pcm.len()/8).saturating_sub(at.elapsed().as_millis() as usize);
                    if let Some(ink)=writing.progress(queued as u64,std::time::Instant::now()){emit(t,"ink",clip,ink);}
                    if let Some(name)=mark.take_if(|_|queued==0){
                        save(&dir,clip,&pcm)?;
                        emit(t,"played",clip,json!({"ms":pcm.len()/8}));
                        send(&mut socket,json!({"type":"playback_finished","name":name})).await?;
                        if done || (!opened && t.elapsed().as_secs()>15) {break}
                        clip+=1;pcm.clear();start=None;
                    }
                }
            }
            ctx=rx.recv()=>{
                let ctx=ctx.context("renderer stopped")?;
                emit(t,"receipt",clip,json!({"lines":ctx["total"],"handoff":ctx["handoff"].is_string()}));
                send(&mut socket,json!({"type":"blueprint_context","context":ctx})).await?;
            }
            msg=socket.next()=>match msg.context("Voice ended")??{
                Message::Binary(data)=>{
                    writing.push(data.len(),8000);
                    if start.is_none(){start=Some(Instant::now());emit(t,"audio",clip,json!(null));}
                    pcm.extend(data.iter().map(|b|(codec::decode(*b)*32768.) as i16));
                }
                Message::Text(raw)=>{
                    let mut frame:Value=serde_json::from_str(&raw)?;
                    match frame["type"].as_str(){
                        Some("workspace")=>{opened=true;emit(t,"workspace",clip,frame);}
                        Some("blueprint_transcript")=>emit(t,"transcript",clip,frame),
                        Some("blueprint")=>{
                            writing.begin(&mut frame);
                            done=frame["tutor"]=="done"||frame["tutor"]=="paused"||frame["tutor"].is_null();
                            frame.as_object_mut().unwrap().remove("checkpoint");
                            emit(t,"frame",clip,frame);frames+=1;
                        }
                        Some("clear")=>{mark=None;start=None;pcm.clear();writing=Default::default();}
                        Some("mark")=>{mark=Some(frame["name"].clone());writing.mark();}
                        Some("error")=>anyhow::bail!("Voice error"),
                        _=>{}
                    }
                }
                Message::Close(_)=>anyhow::bail!("Voice ended"),
                _=>{}
            }
        }
    }
    socket.close(None).await?;
    ensure!(opened && frames > 0, "No drawing delivered");
    Ok(())
}
