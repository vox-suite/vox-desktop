# Pending meeting capture jobs

The recorder uses per-account temporary files under `meeting-capture` for audio, checkpoints, and the retryable delivery of transcripts and summaries. The spool holds unfinished work only. The Database module in Core stores completed meetings and supplies the Meetings workspace and export commands.

Writes replace each capture job atomically. An OS file lock prevents recovery from taking over live capture. Recovery repairs checkpointed WAVs without restarting a call. Cleanup requires both transcripts and verified WAV lengths. After Core acknowledges the final revision, Desktop removes the pending job.

Local checks run with `cargo test -p vox-meeting-store -p vox-meeting-recorder --lib --locked`. The browser fixture uses fictional meeting records.
