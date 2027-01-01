// Reference text never needs to leave the renderer.
export function words(text: string) {
  return (
    text
      .normalize("NFKC")
      .toLowerCase()
      .replace(/['’]/gu, "")
      .match(/[\p{L}\p{N}\p{M}]+/gu) ?? []
  );
}

// Levenshtein distance over words. Insertions can push WER above 100%.
export function wordErrorRate(reference: string, hypothesis: string) {
  const expected = words(reference);
  if (!expected.length) return null;
  const row = Array.from({ length: expected.length + 1 }, (_, i) => i);
  for (const token of words(hypothesis)) {
    let diagonal = row[0]++;
    for (let j = 1; j < row.length; j++) {
      const above = row[j];
      row[j] =
        token === expected[j - 1]
          ? diagonal
          : 1 + Math.min(diagonal, above, row[j - 1]);
      diagonal = above;
    }
  }
  return row[expected.length] / expected.length;
}

// Google's blended Gemini Transcribe 1 estimate. Excludes translation, tax and hardware.
// https://ai.google.dev/gemini-api/docs/pricing#gemini-transcribe-1
export const blendedRate = 0.0032;
export const estimatedCost = (seconds: number, rate: number) =>
  (seconds * rate) / 60;

// Decode once and only send mono PCM16. File paths, headers and metadata stay out of IPC.
export async function clipAudio(file: File, min: number, max: number) {
  if (file.size > 16 * 1024 * 1024) throw Error("Choose a clip under 16 MB.");
  const rate = 16000;
  const ctx = new OfflineAudioContext(1, 1, rate);
  const clip = await ctx.decodeAudioData(await file.arrayBuffer()).catch(() => {
    throw Error("Couldn’t decode that audio. Try a WAV file.");
  });
  if (clip.duration < min || clip.duration > max)
    throw Error(`Choose a ${min}–${max} second clip.`);
  const pcm = new DataView(new ArrayBuffer(clip.length * 2));
  const channels = Array.from({ length: clip.numberOfChannels }, (_, i) =>
    clip.getChannelData(i),
  );
  for (let i = 0; i < clip.length; i++) {
    let value = 0;
    for (const channel of channels) value += channel[i];
    pcm.setInt16(
      i * 2,
      Math.max(
        -32768,
        Math.min(32767, Math.round((value * 32768) / channels.length)),
      ),
      true,
    );
  }
  const bytes = new Uint8Array(pcm.buffer);
  let data = "";
  for (let offset = 0; offset < bytes.length; offset += 8192)
    data += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  return btoa(data);
}
