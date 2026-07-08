#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HYPERFRAMES_VERSION = "0.5.4";

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const item = argv[i];
    if (item.startsWith("--")) {
      args[item.slice(2)] = argv[i + 1];
      i += 1;
    }
  }
  return args;
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    stdio: options.capture ? ["ignore", "pipe", "pipe"] : "inherit",
  });
  if (result.status !== 0) {
    const message = options.capture ? result.stderr || result.stdout : `${command} failed`;
    throw new Error(message.trim());
  }
  return result;
}

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

const args = parseArgs(process.argv.slice(2));
if (!args.project) {
  console.error("Usage: mux-voiceover.mjs --project <generated-video-dir> [--input silent.mp4] [--audio voiceover.aiff] [--output final.mp4]");
  process.exit(2);
}

const scriptDir = dirname(fileURLToPath(import.meta.url));
const videoRoot = resolve(scriptDir, "..");
const projectDir = resolve(videoRoot, args.project);
const meta = readJson(resolve(projectDir, "meta.json"));
const slug = meta.id;

const silentFile = args.input ?? `renders/${slug}-silent.mp4`;
const audioFile = args.audio ?? "assets/voiceover.aiff";
const outputFile = args.output ?? `renders/${slug}.mp4`;
const silentPath = resolve(projectDir, silentFile);
const audioPath = resolve(projectDir, audioFile);
const sourceManifestPath = resolve(projectDir, "VIDEO_SOURCE_MANIFEST.json");
const voiceoverManifestPath = resolve(projectDir, "voiceover", "voiceover-manifest.json");

if (!existsSync(silentPath)) {
  throw new Error(`Missing silent render: ${silentPath}`);
}
if (!existsSync(audioPath)) {
  throw new Error(`Missing voiceover audio: ${audioPath}`);
}

mkdirSync(resolve(projectDir, "renders"), { recursive: true });

const sourceManifest = existsSync(sourceManifestPath) ? readJson(sourceManifestPath) : {};
const voiceoverManifest = existsSync(voiceoverManifestPath) ? readJson(voiceoverManifestPath) : {};
const targetDurationSeconds = Number(args["target-duration"] ?? sourceManifest.duration_seconds ?? 0);
const audioDurationSeconds = Number(voiceoverManifest.duration_seconds ?? 0);
const tempo =
  targetDurationSeconds > 0 && audioDurationSeconds > 0
    ? audioDurationSeconds / targetDurationSeconds
    : 1;
const audioFilterArgs =
  Math.abs(tempo - 1) > 0.005 && tempo >= 0.5 && tempo <= 2
    ? ["-filter:a", `atempo=${tempo.toFixed(6)}`]
    : [];

run("docker", [
  "run",
  "--rm",
  "-v",
  `${projectDir}:/project`,
  "-w",
  "/project",
  "--entrypoint",
  "ffmpeg",
  `hyperframes-renderer:${HYPERFRAMES_VERSION}`,
  "-y",
  "-i",
  silentFile,
  "-i",
  audioFile,
  "-map",
  "0:v:0",
  "-map",
  "1:a:0",
  "-c:v",
  "copy",
  "-c:a",
  "aac",
  ...audioFilterArgs,
  "-b:a",
  "160k",
  "-shortest",
  outputFile,
]);

writeFileSync(
  resolve(projectDir, "renders", `${slug}.mux-manifest.json`),
  JSON.stringify(
    {
      generated_at: new Date().toISOString(),
      input_video: silentFile,
      input_audio: audioFile,
      output: outputFile,
      target_duration_seconds: targetDurationSeconds || null,
      source_audio_duration_seconds: audioDurationSeconds || null,
      audio_tempo: audioFilterArgs.length > 0 ? tempo : 1,
    },
    null,
    2,
  ) + "\n",
);

const ffprobe = run(
  "docker",
  [
    "run",
    "--rm",
    "-v",
    `${projectDir}:/project`,
    "-w",
    "/project",
    "--entrypoint",
    "ffprobe",
    `hyperframes-renderer:${HYPERFRAMES_VERSION}`,
    "-v",
    "error",
    "-print_format",
    "json",
    "-show_format",
    "-show_streams",
    outputFile,
  ],
  { capture: true },
);

writeFileSync(resolve(projectDir, "renders", `${slug}.ffprobe.json`), ffprobe.stdout);
console.log(`Generated ${resolve(projectDir, outputFile)}`);
