import path from "node:path";

/**
 * How the server measures a master song: the one reading of its length that the native renderer holds a cut to (assemble-master.mjs
 * `validateInputs`) and that the media container's scene-audio job reports back to the application, so a length the application stores is
 * the length the renderer will measure. The file imports nothing from the assembler: the media image carries an older assembler than the
 * renderer's, and a measure both load has to run on either. The caller supplies its own `runMediaTool`.
 */

/** A frame listing costs about 40 bytes per audio frame: two hours of 20 ms frames is under 15 MB. */
const MAX_FRAME_LISTING_BYTES = 32 * 1024 * 1024;

/**
 * The longest one probe or measure of a master may run: the bound the renderer puts on any one tool (native-assembly-core.mjs
 * `NATIVE_ASSEMBLY_STANDARD_BUDGET.toolTimeoutMs`; a test pins the two equal), so a master the renderer would measure is never refused here for time.
 * A measure is a decode with no encode (two seconds for ten minutes of audio), so it is far inside the bound; one that is not has hung.
 */
export const MASTER_MEASURE_TIMEOUT_MS = 10 * 60 * 1000;

const NATIVE_AUDIO_FORMATS = Object.freeze({
  ".mp3": "mp3", ".wav": "wav", ".flac": "flac", ".aac": "aac",
  ".m4a": "mov", ".mp4": "mov", ".ogg": "ogg", ".oga": "ogg", ".opus": "ogg",
});

/** The demuxer the renderer opens a master of this filename with, or undefined when its extension is not one it accepts. */
export function nativeAudioFormatOf(filename) {
  return NATIVE_AUDIO_FORMATS[path.extname(filename).toLowerCase()];
}

export function nativeAudioInputFormat(filename) {
  const format = nativeAudioFormatOf(filename);
  if (!format) throw new Error("Native master audio must be MP3, WAV, FLAC, AAC, M4A, MP4, Ogg or Opus; playlists are not accepted.");
  return format;
}

export function selfContainedInputArgs(format) {
  if (!Object.values(NATIVE_AUDIO_FORMATS).includes(format)) throw new Error("Native input requires an approved self-contained media format.");
  // A file-only protocol allowlist alone still permits HLS/concat to open
  // other local files. Force the demuxer before parsing untrusted bytes and
  // disable MOV external track references even on builds with other defaults.
  return ["-f", format, "-format_whitelist", format, "-protocol_whitelist", "file",
    ...(format === "mov" ? ["-enable_drefs", "0", "-use_absolute_path", "0"] : [])];
}

/**
 * How long the master audio plays, measured the way the mux hears it: decoded through the same timestamp reset, to the end of
 * the last frame. A container's own duration is not that figure. For an MP3 with no Xing/Info header or a raw AAC stream it is an
 * estimate from file size and bit rate: a ripped MP3 whose frames carry no padding probed 192,132 ms and decoded to 192,340 ms
 * (production, 2026-10-19), and the muxed audio can never agree with the estimate. Nor is a count of the decoded samples that
 * figure: every packet the decoder rejects (each byte-splice, each damaged frame) yields no samples but still advances the
 * timestamps, 26 ms apart for each splice of an MP3. The frame listing (`framecrc`) is read for its last line, whose start and
 * length are in samples: `-progress` reports the start of the last frame on ffmpeg 6.1 and its end on 8.1, so it is not a measure.
 */
export async function decodedAudioDurationMs(runMediaTool, file, execution = {}, format) {
  const { stdout } = await runMediaTool("ffmpeg", [
    "-hide_banner", "-loglevel", "error", "-nostdin",
    ...(format ? selfContainedInputArgs(format) : []), "-i", file,
    "-filter_complex", "[0:a:0]asetpts=PTS-STARTPTS[a]", "-map", "[a]", "-f", "framecrc", "-",
  ], { ...execution, maxStdoutBytes: MAX_FRAME_LISTING_BYTES });
  const lines = stdout.toString("utf8").split(/\r?\n/);
  const timeBase = lines.map((line) => /^#tb 0: (\d+)\/(\d+)$/.exec(line)).find(Boolean);
  // A frame line reads: stream, dts, pts, duration, size, checksum (side data, if any, follows).
  const last = lines.filter((line) => line !== "" && !line.startsWith("#")).at(-1)?.split(",").map((field) => Number(field.trim()));
  const durationMs = timeBase && last?.length >= 6 ? Math.round((last[2] + last[3]) * Number(timeBase[1]) * 1000 / Number(timeBase[2])) : NaN;
  if (!Number.isSafeInteger(durationMs) || durationMs <= 0) throw new Error("Master audio duration could not be decoded.");
  return durationMs;
}
