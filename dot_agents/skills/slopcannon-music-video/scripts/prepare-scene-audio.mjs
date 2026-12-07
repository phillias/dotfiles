#!/usr/bin/env node

import {
  access,
  mkdir,
  mkdtemp,
  open,
  rename,
  rm,
  stat,
  unlink,
} from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
import {
  probeMedia,
  readAndValidateManifest,
  runMediaTool,
  sha256File,
} from "./assemble-master.mjs";
import { MASTER_MEASURE_TIMEOUT_MS, decodedAudioDurationMs, nativeAudioFormatOf, selfContainedInputArgs } from "./master-audio-measure.mjs";

const SAMPLE_RATE = 48_000;
const BITS_PER_SAMPLE = 16;
const SOURCE_DURATION_TOLERANCE_MS = 250;
const MAX_ERROR_TEXT = 2_000;

/**
 * The hosted scene-audio recipe. A generation accepts one complete source
 * asset per scene under a hard byte cap, so the hosted slice is mono at
 * 24 kHz: fifteen seconds of it is 720044 bytes, inside the cap with room to
 * spare, and the provider hears the same performance the master carries.
 */
export const SCENE_AUDIO_SAMPLE_RATE = 24_000;
export const SCENE_AUDIO_CHANNELS = 1;
export const SCENE_AUDIO_MAX_BYTES = 786_432;
export const SCENE_AUDIO_MIN_REQUEST_SECONDS = 5;
export const SCENE_AUDIO_MAX_REQUEST_SECONDS = 15;
const WAV_HEADER_BYTES = 44;

function usage() {
  return [
    "Usage:",
    "  node prepare-scene-audio.mjs --manifest <manifest.json> --song <master.mp3|wav>",
    "    --output-dir <new-directory>",
  ].join("\n");
}

function parseArgs(argv) {
  const values = new Map();
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (!flag?.startsWith("--") || value === undefined || value.startsWith("--")) throw new Error(usage());
    if (values.has(flag)) throw new Error(`Duplicate option: ${flag}`);
    values.set(flag, value);
  }
  const allowed = new Set(["--manifest", "--song", "--output-dir"]);
  for (const flag of values.keys()) if (!allowed.has(flag)) throw new Error(`Unknown option: ${flag}\n${usage()}`);
  for (const flag of allowed) if (!values.get(flag)) throw new Error(`Missing ${flag}.\n${usage()}`);
  return {
    manifestPath: path.resolve(values.get("--manifest")),
    songPath: path.resolve(values.get("--song")),
    outputDir: path.resolve(values.get("--output-dir")),
  };
}

function finiteNumber(value) {
  const parsed = typeof value === "number" ? value : Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function mediaDuration(probe, stream) {
  return finiteNumber(stream?.duration) ?? finiteNumber(probe?.format?.duration);
}

function wavHeader({ channels, dataBytes, sampleRate = SAMPLE_RATE }) {
  if (!Number.isSafeInteger(channels) || channels <= 0 || channels > 32) throw new Error("Master audio channel count is unsupported.");
  if (!Number.isSafeInteger(dataBytes) || dataBytes < 0 || dataBytes > 0xffffffff - 36) {
    throw new Error("One prepared scene exceeds the PCM WAV size limit.");
  }
  const blockAlign = channels * (BITS_PER_SAMPLE / 8);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(dataBytes + 36, 4);
  header.write("WAVE", 8, "ascii");
  header.write("fmt ", 12, "ascii");
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * blockAlign, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(BITS_PER_SAMPLE, 34);
  header.write("data", 36, "ascii");
  header.writeUInt32LE(dataBytes, 40);
  return header;
}

async function readExactly(file, buffer, position) {
  let offset = 0;
  while (offset < buffer.byteLength) {
    const { bytesRead } = await file.read(buffer, offset, buffer.byteLength - offset, position + offset);
    if (bytesRead === 0) throw new Error("Decoded master PCM ended before a scene boundary.");
    offset += bytesRead;
  }
}

async function writeAll(file, bytes) {
  let offset = 0;
  while (offset < bytes.length) {
    const result = await file.write(bytes, offset, bytes.length - offset);
    if (!result.bytesWritten) throw new Error("Prepared audio write made no progress.");
    offset += result.bytesWritten;
  }
}

export async function writePreparedWav({ decodedFile, outputFile, channels, startSample, activeSamples, requestSamples, sampleRate = SAMPLE_RATE }) {
  const blockAlign = channels * (BITS_PER_SAMPLE / 8);
  const activeBytes = activeSamples * blockAlign;
  const totalBytes = requestSamples * blockAlign;
  const source = await open(decodedFile, "r");
  const destination = await open(outputFile, "wx");
  try {
    await writeAll(destination, wavHeader({ channels, dataBytes: totalBytes, sampleRate }));
    const chunk = Buffer.alloc(Math.min(activeBytes, 1024 * 1024));
    let copied = 0;
    while (copied < activeBytes) {
      const length = Math.min(chunk.byteLength, activeBytes - copied);
      const view = chunk.subarray(0, length);
      await readExactly(source, view, startSample * blockAlign + copied);
      await writeAll(destination, view);
      copied += length;
    }
    const silence = Buffer.alloc(Math.min(Math.max(totalBytes - activeBytes, 1), 1024 * 1024));
    let padded = activeBytes;
    while (padded < totalBytes) {
      const length = Math.min(silence.byteLength, totalBytes - padded);
      await writeAll(destination, silence.subarray(0, length));
      padded += length;
    }
  } finally {
    await Promise.allSettled([source.close(), destination.close()]);
  }
}

async function ensureNewDirectory(outputDir) {
  try {
    await access(outputDir);
    throw new Error("--output-dir already exists; refusing to overwrite it.");
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  await mkdir(path.dirname(outputDir), { recursive: true });
}

function preparedFilename(clipFilename) {
  const extension = path.extname(clipFilename);
  return `${extension ? clipFilename.slice(0, -extension.length) : clipFilename}.audio.wav`;
}

export async function prepareSceneAudio(options) {
  const manifest = await readAndValidateManifest(options.manifestPath);
  await ensureNewDirectory(options.outputDir);
  const songStatus = await stat(options.songPath);
  if (!songStatus.isFile() || songStatus.size === 0) throw new Error("--song must be a non-empty file.");
  const songHash = await sha256File(options.songPath);
  if (manifest.masterAudio.sha256 && songHash !== manifest.masterAudio.sha256.toLowerCase()) {
    throw new Error("Master audio SHA-256 does not match the manifest.");
  }
  const probe = await probeMedia(options.songPath);
  const audioStreams = probe.streams.filter((stream) => stream.codec_type === "audio");
  if (audioStreams.length !== 1) throw new Error("Master audio must contain exactly one audio stream.");
  const sourceChannels = audioStreams[0].channels;
  if (!Number.isSafeInteger(sourceChannels) || sourceChannels <= 0 || sourceChannels > 32) throw new Error("Master audio channel count is unsupported.");
  const channels = Math.min(2, sourceChannels);
  const duration = mediaDuration(probe, audioStreams[0]);
  if (!(duration > 0)) throw new Error("Master audio duration could not be decoded.");
  const sourceDurationDeltaMs = Math.round(duration * 1000) - manifest.durationMs;
  if (Math.abs(sourceDurationDeltaMs) > SOURCE_DURATION_TOLERANCE_MS) {
    throw new Error(`Master audio duration differs from manifest duration by ${sourceDurationDeltaMs} ms.`);
  }

  const tempRoot = await mkdtemp(path.join(path.dirname(options.outputDir), ".slopcannon-audio-"));
  const stagingDir = path.join(tempRoot, "prepared");
  const decodedFile = path.join(tempRoot, "master-48000-s16le.pcm");
  try {
    await mkdir(stagingDir);
    await runMediaTool("ffmpeg", [
      "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
      "-i", options.songPath,
      "-map", "0:a:0", "-vn",
      "-ar", String(SAMPLE_RATE),
      "-ac", String(channels),
      "-c:a", "pcm_s16le",
      "-f", "s16le",
      decodedFile,
    ]);
    const decodedStatus = await stat(decodedFile);
    const blockAlign = channels * (BITS_PER_SAMPLE / 8);
    if (!decodedStatus.isFile() || decodedStatus.size % blockAlign !== 0) throw new Error("Decoded master PCM is incomplete.");
    const decodedSamples = decodedStatus.size / blockAlign;
    const requiredSamples = manifest.durationMs * (SAMPLE_RATE / 1000);
    if (decodedSamples < requiredSamples) {
      throw new Error(`Decoded master PCM is ${requiredSamples - decodedSamples} samples shorter than the manifest timeline.`);
    }

    const files = [];
    for (const scene of manifest.scenes) {
      const filename = preparedFilename(scene.clip.filename);
      const startSample = scene.startMs * (SAMPLE_RATE / 1000);
      const activeSamples = (scene.endMs - scene.startMs) * (SAMPLE_RATE / 1000);
      const requestSamples = scene.requestSeconds * SAMPLE_RATE;
      await writePreparedWav({
        decodedFile,
        outputFile: path.join(stagingDir, filename),
        channels,
        startSample,
        activeSamples,
        requestSamples,
      });
      files.push({
        sceneId: scene.id,
        filename,
        startSample,
        activeSamples,
        silencePaddingSamples: requestSamples - activeSamples,
        totalSamples: requestSamples,
      });
    }
    await unlink(decodedFile);
    await rename(stagingDir, options.outputDir);
    return {
      ok: true,
      schemaVersion: 1,
      outputDirectory: path.basename(options.outputDir),
      sceneCount: manifest.scenes.length,
      sampleRate: SAMPLE_RATE,
      sourceChannels,
      channels,
      bitsPerSample: BITS_PER_SAMPLE,
      decodedMasterOnce: true,
      masterAudioSha256Verified: Boolean(manifest.masterAudio.sha256),
      sourceDurationDeltaMs,
      files,
    };
  } finally {
    const canonicalTemp = path.resolve(tempRoot);
    const expectedParent = path.resolve(path.dirname(options.outputDir));
    if (path.dirname(canonicalTemp) === expectedParent && path.basename(canonicalTemp).startsWith(".slopcannon-audio-")) {
      await rm(canonicalTemp, { recursive: true, force: true });
    }
  }
}

function sceneSliceFilename(index) {
  return `scene-${String(index + 1).padStart(4, "0")}.wav`;
}

function validateSlicePlan(scenes) {
  if (!Array.isArray(scenes) || scenes.length === 0) throw new Error("scenes must be a non-empty array.");
  let cursor = 0;
  return scenes.map((scene, index) => {
    const label = `scenes[${index}]`;
    if (!scene || typeof scene !== "object") throw new Error(`${label} must be an object.`);
    const { id, startMs, endMs, requestSeconds } = scene;
    if (!Number.isSafeInteger(id) || id < 0 || id > 100_000) throw new Error(`${label}.id must be a whole number from 0 through 100000.`);
    if (!Number.isSafeInteger(startMs) || startMs !== cursor) throw new Error(`${label}.startMs must equal ${cursor}; scene audio is contiguous from 0.`);
    if (!Number.isSafeInteger(endMs) || endMs <= startMs) throw new Error(`${label}.endMs must be a whole number after startMs.`);
    const durationMs = endMs - startMs;
    if (durationMs < 5_000 || durationMs > 15_000) throw new Error(`${label} must be 5000-15000 ms long.`);
    const seconds = requestSeconds ?? Math.ceil(durationMs / 1_000);
    if (!Number.isSafeInteger(seconds) || seconds < SCENE_AUDIO_MIN_REQUEST_SECONDS || seconds > SCENE_AUDIO_MAX_REQUEST_SECONDS) {
      throw new Error(`${label}.requestSeconds must be a whole number from ${SCENE_AUDIO_MIN_REQUEST_SECONDS} through ${SCENE_AUDIO_MAX_REQUEST_SECONDS}.`);
    }
    if (seconds * 1_000 < durationMs) throw new Error(`${label}.requestSeconds must cover the whole scene.`);
    cursor = endMs;
    return { id, startMs, endMs, requestSeconds: seconds };
  });
}

/** A refusal of a timeline that does not fit the song. `details` carries the lengths the job measured, which is what the caller needs to plan another. */
export class SceneAudioRefusal extends Error {
  constructor(message, details) {
    super(message);
    this.name = "SceneAudioRefusal";
    this.details = details;
  }
}

/** A probe or measure of the master outlived its bound. That says nothing about whether the renderer can open the master, so it is never answered as if it did. */
class MasterMeasureTimeout extends Error {
  constructor() {
    super("The master audio took too long to measure, so no scene audio was cut. Try again, and if it fails again upload a shorter or cleaner copy of the song.");
    this.name = "MasterMeasureTimeout";
  }
}

/** Runs one probe or measure under the bound; a run that outlives it is a MasterMeasureTimeout, whatever the tool said as it was stopped. */
async function withinMeasureBound(timeoutMs, run) {
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    return await run({ signal });
  } catch (error) {
    if (signal.aborted) throw new MasterMeasureTimeout();
    throw error;
  }
}

/** The demuxers ffprobe finds for the bytes of a file, whatever it is named (one file can answer several: `mov,mp4,m4a,...`); none when it cannot tell. */
async function formatsOfBytes(songPath, execution) {
  try {
    const { stdout } = await runMediaTool("ffprobe", ["-v", "error", "-show_entries", "format=format_name", "-of", "default=nw=1:nk=1", songPath], execution);
    return stdout.toString("utf8").trim().split(",").filter(Boolean);
  } catch (error) {
    if (execution.signal?.aborted) throw error;
    return [];
  }
}

/** Whether a file begins with an ID3v2 tag. */
async function startsWithId3(songPath) {
  const handle = await open(songPath, "r");
  try {
    const { bytesRead, buffer } = await handle.read(Buffer.alloc(3), 0, 3, 0);
    return bytesRead === 3 && buffer.toString("latin1") === "ID3";
  } finally {
    await handle.close();
  }
}

/** The master's length as the renderer's own function measures it (master-audio-measure.mjs), opened by the demuxer given (none: by what its bytes are), under the bound every measure has. */
function measuredLengthMs(songPath, demuxer, measureTimeoutMs) {
  return withinMeasureBound(measureTimeoutMs, (execution) => decodedAudioDurationMs(runMediaTool, songPath, execution, demuxer));
}

/**
 * Whether the renderer takes a format ffprobe names for a master's bytes: one of the demuxers it opens masters with (master-audio-measure.mjs). Any other
 * (WebM, AIFF, CAF, W64, LATM) is a format it does not take at all, whatever the file is called.
 */
function formatTakenByRenderer(demuxer) {
  try {
    selfContainedInputArgs(demuxer);
    return true;
  } catch {
    return false;
  }
}

/**
 * Opens a master the way the renderer opens it and measures it the way the renderer measures it (master-audio-measure.mjs): by the demuxer its file
 * name asks for, the probe first and then the frame listing. `rendererOpens` is whether that worked, and is undefined for a name that asks for no
 * demuxer (an application released before the renderer opened masters by name sends `master.audio` for every song).
 *
 * A master the renderer cannot open can still be cut: its name does not match its bytes, and the demuxer is found by what the bytes are, which is how a
 * song is opened on the agent's own machine. It is opened that way, with no measure and `rendererOpens: false`: the renderer never measures such a file,
 * so no length is answered as the renderer's. A measure that cannot be taken of a master whose name asks for no demuxer is left out the same way: the cut
 * does not depend on it. A probe or measure that outlives the bound the renderer puts on a tool is refused instead (MasterMeasureTimeout).
 *
 * A demuxer forced onto bytes of another format does not always fail: the MP3 demuxer finds a frame's sync word in a WAV's samples and answers a
 * master 36 ms long. So the bytes are read for what they are first, and a master they say is another format than its name is one the renderer
 * cannot open, whatever the forced demuxer makes of it. Bytes that cannot be told are left to the name: it opens them or it does not.
 *
 * One such answer is a guess. ffprobe names a file that begins with an ID3v2 tag MP3 when the tag runs to within 16 bytes of the 1 MiB it reads to tell a format:
 * it has seen nothing past the tag, so a FLAC or AAC song with such a tag is "MP3 under another name". Bytes named MP3 under another name that begin with an ID3
 * tag therefore confirm nothing: the forced open is tried before the finding is made, and a forced open that fails there (an MP3 that really is misnamed) is the finding.
 *
 * `rendererOpens: false` is the finding the application keeps with the song and refuses a paid finish on, so it is made only on that evidence. A forced
 * open that fails on bytes that confirm the name is none: the failure may be the tool's (one that failed once) or this image's FFmpeg's (a 32-bit FLAC
 * its decoder lacks and the renderer's has). The master is then cut by its bytes, as a name that asks for no demuxer is, and the answer carries no
 * `rendererOpens`, which the application reads as no finding.
 *
 * Where the bytes can be told and are none of the formats the renderer takes at all (WebM, AIFF, CAF, W64, LATM), no file name would open them: the finding
 * carries `rendererTakesFormat: false` as well, and the customer is told to convert the song rather than to rename it.
 */
export async function openMaster(songPath, { measureTimeoutMs = MASTER_MEASURE_TIMEOUT_MS } = {}) {
  const format = nativeAudioFormatOf(path.basename(songPath));
  const probeBy = (demuxer) => withinMeasureBound(measureTimeoutMs, (execution) => probeMedia(songPath, execution, demuxer));
  const measureBy = (demuxer) => measuredLengthMs(songPath, demuxer, measureTimeoutMs);
  if (format) {
    const formats = await withinMeasureBound(measureTimeoutMs, (execution) => formatsOfBytes(songPath, execution));
    const refused = async () => ({
      probe: await probeBy(undefined), format: undefined, decodedDurationMs: undefined, rendererOpens: false,
      ...(formats.length && !formats.some(formatTakenByRenderer) ? { rendererTakesFormat: false } : {}),
    });
    // ffprobe's answer for a file whose ID3v2 tag ends in the last 16 bytes of its probe is a guess (above), not a reading of the bytes: the forced open decides it.
    const taggedGuess = formats.includes("mp3") && !formats.includes(format) && await startsWithId3(songPath);
    if (formats.length && !formats.includes(format) && !taggedGuess) return refused();
    try {
      const probe = await probeBy(format);
      return { probe, format, decodedDurationMs: await measureBy(format), rendererOpens: true };
    } catch (error) {
      if (error instanceof MasterMeasureTimeout) throw error;
    }
    // Nothing confirms the name and the forced open failed: the renderer is taken not to open it. Bytes that confirm the name give no such reason.
    if (formats.length === 0 || taggedGuess) return refused();
    return { probe: await probeBy(undefined), format: undefined, decodedDurationMs: undefined, rendererOpens: undefined };
  }
  const probe = await probeBy(undefined);
  try {
    return { probe, format: undefined, decodedDurationMs: await measureBy(undefined), rendererOpens: undefined };
  } catch (error) {
    if (error instanceof MasterMeasureTimeout) throw error;
    return { probe, format: undefined, decodedDurationMs: undefined, rendererOpens: undefined };
  }
}

/**
 * The length of a master the renderer cannot open, measured by what its bytes are: the renderer's own function with no demuxer forced, which is how the song is opened
 * on an agent's own machine. It is not the renderer's measure (the renderer never opens such a file) and is never answered as `decodedDurationMs`; it is what the timeline
 * is judged by in place of the header's figure, which for an MP3 with no Xing/Info header is an estimate from the file's size that can sit seconds from the song.
 * Undefined when it cannot be taken, and the header's figure then judges as before. A measure that outlives the bound is refused (MasterMeasureTimeout), as every measure is.
 */
async function measuredByBytesMs(songPath, measureTimeoutMs = MASTER_MEASURE_TIMEOUT_MS) {
  try {
    return await measuredLengthMs(songPath, undefined, measureTimeoutMs);
  } catch (error) {
    if (error instanceof MasterMeasureTimeout) throw error;
    return undefined;
  }
}

/**
 * Cuts the master into one complete source asset per scene at the hosted
 * recipe: mono 24 kHz 16-bit PCM WAV, zero-padded to the requested generation
 * length. The master is decoded once and every scene is an exact PCM range
 * copy out of that decode, so the slices carry the sample-accurate audio of
 * the master rather than a re-encode per scene.
 *
 * The master is opened and measured as the renderer does (openMaster) before anything is cut, and the timeline is held to that measure. Neither the
 * header's figure nor a count of the decoded samples is it: for an MP3 with no Xing/Info header the first is an estimate from the file's size that can sit seconds
 * from the song on either side, and every packet the decoder rejects yields no samples but advances the timestamps the renderer reads. The 250 ms
 * is the room a last scene has past the measure (its tail is silence), as the renderer allows a cut. A header with no length is no reason to
 * refuse a master that can be measured: `sourceDurationMs` is then the measure, so it is a number whatever the file. A refusal carries both figures.
 *
 * A master the renderer cannot open has no measure of the renderer's: the answer carries no `decodedDurationMs` and says `rendererOpens: false`. Its timeline is judged by
 * what its bytes measure (measuredByBytesMs), not by the header's figure, which can sit seconds from the song; the header's figure judges only when that cannot be taken. The length its bytes measure is answered as
 * `bytesDurationMs`, in the answer and in a refusal's details beside `rendererOpens: false`, so that the application can plan to it.
 */
export async function prepareSceneAudioSlices(options) {
  const scenes = validateSlicePlan(options.scenes);
  await ensureNewDirectory(options.outputDir);
  const songStatus = await stat(options.songPath);
  if (!songStatus.isFile() || songStatus.size === 0) throw new Error("The master audio must be a non-empty file.");
  const { probe, format, decodedDurationMs, rendererOpens, rendererTakesFormat } = await openMaster(options.songPath, { measureTimeoutMs: options.measureTimeoutMs });
  const audioStreams = probe.streams.filter((stream) => stream.codec_type === "audio");
  if (audioStreams.length !== 1) throw new Error("Master audio must contain exactly one audio stream.");
  const sourceChannels = audioStreams[0].channels;
  const header = mediaDuration(probe, audioStreams[0]);
  const bytesMs = rendererOpens === false ? await measuredByBytesMs(options.songPath, options.measureTimeoutMs) : undefined;
  const sourceDurationMs = header > 0 ? Math.round(header * 1_000) : (decodedDurationMs ?? bytesMs);
  if (!(sourceDurationMs > 0)) throw new Error("Master audio duration could not be decoded.");
  const judgedMs = decodedDurationMs ?? bytesMs ?? sourceDurationMs;
  // What the answer says of a master the renderer cannot open besides the finding: whether its bytes are none of the formats the renderer takes, and the length they
  // measure, under its own key and never as `decodedDurationMs`.
  const unopenable = {
    ...(rendererTakesFormat === false ? { rendererTakesFormat: false } : {}),
    ...(bytesMs === undefined ? {} : { bytesDurationMs: bytesMs }),
  };
  const timelineEndMs = scenes.at(-1).endMs;
  if (timelineEndMs > judgedMs + SOURCE_DURATION_TOLERANCE_MS) {
    throw new SceneAudioRefusal(`The scene timeline ends at ${timelineEndMs} ms, past the ${judgedMs} ms master.`, { sourceDurationMs, ...(decodedDurationMs === undefined ? {} : { decodedDurationMs }), ...(rendererOpens === false ? { rendererOpens: false } : {}), ...unopenable });
  }

  const tempRoot = await mkdtemp(path.join(path.dirname(options.outputDir), ".slopcannon-audio-"));
  const stagingDir = path.join(tempRoot, "prepared");
  const decodedFile = path.join(tempRoot, `master-${SCENE_AUDIO_SAMPLE_RATE}-s16le.pcm`);
  try {
    await mkdir(stagingDir);
    await runMediaTool("ffmpeg", [
      "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
      ...(format ? selfContainedInputArgs(format) : []),
      "-i", options.songPath,
      "-map", "0:a:0", "-vn",
      "-ar", String(SCENE_AUDIO_SAMPLE_RATE),
      "-ac", String(SCENE_AUDIO_CHANNELS),
      "-c:a", "pcm_s16le",
      "-f", "s16le",
      decodedFile,
    ]);
    const blockAlign = SCENE_AUDIO_CHANNELS * (BITS_PER_SAMPLE / 8);
    const decodedStatus = await stat(decodedFile);
    if (!decodedStatus.isFile() || decodedStatus.size % blockAlign !== 0) throw new Error("Decoded master PCM is incomplete.");
    const decodedSamples = decodedStatus.size / blockAlign;
    const samplesPerMs = SCENE_AUDIO_SAMPLE_RATE / 1_000;

    const files = [];
    for (const [index, scene] of scenes.entries()) {
      const filename = sceneSliceFilename(index);
      const startSample = Math.round(scene.startMs * samplesPerMs);
      const requestSamples = scene.requestSeconds * SCENE_AUDIO_SAMPLE_RATE;
      const totalBytes = WAV_HEADER_BYTES + requestSamples * blockAlign;
      if (totalBytes > SCENE_AUDIO_MAX_BYTES) {
        throw new Error(`Scene ${scene.id} would be ${totalBytes} bytes, over the ${SCENE_AUDIO_MAX_BYTES} byte source-asset cap.`);
      }
      // The last scene may end on the final partial millisecond of the decode;
      // the padding that follows it is the same silence the cap already allows.
      const activeSamples = Math.max(0, Math.min(Math.round((scene.endMs - scene.startMs) * samplesPerMs), decodedSamples - startSample));
      if (activeSamples <= 0) throw new Error(`Scene ${scene.id} starts past the end of the decoded master.`);
      await writePreparedWav({
        decodedFile,
        outputFile: path.join(stagingDir, filename),
        channels: SCENE_AUDIO_CHANNELS,
        sampleRate: SCENE_AUDIO_SAMPLE_RATE,
        startSample,
        activeSamples,
        requestSamples,
      });
      files.push({
        sceneId: scene.id,
        filename,
        startMs: scene.startMs,
        endMs: scene.endMs,
        requestSeconds: scene.requestSeconds,
        durationMs: scene.endMs - scene.startMs,
        startSample,
        activeSamples,
        silencePaddingSamples: requestSamples - activeSamples,
        totalSamples: requestSamples,
      });
    }
    await unlink(decodedFile);
    await rename(stagingDir, options.outputDir);
    return {
      ok: true,
      schemaVersion: 1,
      outputDirectory: path.basename(options.outputDir),
      sceneCount: files.length,
      sampleRate: SCENE_AUDIO_SAMPLE_RATE,
      channels: SCENE_AUDIO_CHANNELS,
      sourceChannels,
      bitsPerSample: BITS_PER_SAMPLE,
      decodedMasterOnce: true,
      // The figure the file's header gives (the measure when it gives none), and the length the native renderer measures: the two can sit seconds apart.
      // A master the renderer cannot open has no measure and says so, and the length its bytes measure is `bytesDurationMs`, never `decodedDurationMs`; `rendererOpens` is not there for a master whose name asks for no demuxer.
      sourceDurationMs,
      ...(decodedDurationMs === undefined ? {} : { decodedDurationMs }),
      ...(rendererOpens === undefined ? {} : { rendererOpens }),
      ...unopenable,
      files,
    };
  } finally {
    const canonicalTemp = path.resolve(tempRoot);
    const expectedParent = path.resolve(path.dirname(options.outputDir));
    if (path.dirname(canonicalTemp) === expectedParent && path.basename(canonicalTemp).startsWith(".slopcannon-audio-")) {
      await rm(canonicalTemp, { recursive: true, force: true });
    }
  }
}

async function main() {
  try {
    const result = await prepareSceneAudio(parseArgs(process.argv.slice(2)));
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${JSON.stringify({ ok: false, error: message.slice(0, MAX_ERROR_TEXT) })}\n`);
    process.exitCode = 1;
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) await main();
