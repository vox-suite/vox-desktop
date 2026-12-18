use vox_meeting_store::{Meeting,Source,Track,SavedSegment};
#[path="../src/dedup.rs"] mod dedup;
fn main(){
 use std::io::BufRead;
 for line in std::io::stdin().lock().lines(){
 let mut m: Meeting = serde_json::from_str(&line.unwrap()).unwrap();
 dedup::clean(&mut m.tracks);
 println!("{}",serde_json::to_string(&m.tracks).unwrap());
 }
}
