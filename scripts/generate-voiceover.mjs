#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

function parseArgs(argv) {
  const args = {
    voice: "Tingting",
    rate: "175",
  };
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

function parseAfinfoDuration(output) {
  const match =
    output.match(/estimated duration:\s*([0-9.]+)\s*sec/i) ??
    output.match(/duration:\s*([0-9.]+)/i);
  return match ? Number(match[1]) : null;
}

const args = parseArgs(process.argv.slice(2));
if (!args.project) {
  console.error("Usage: generate-voiceover.mjs --project <generated-video-dir> [--voice Tingting] [--rate 175]");
  process.exit(2);
}

const scriptDir = dirname(fileURLToPath(import.meta.url));
const videoRoot = resolve(scriptDir, "..");
const projectDir = resolve(videoRoot, args.project);
const narrationPath = resolve(projectDir, "narration", "narration.txt");
const audioPath = resolve(projectDir, "assets", "voiceover.aiff");
const manifestPath = resolve(projectDir, "voiceover", "voiceover-manifest.json");

if (!existsSync(narrationPath)) {
  throw new Error(`Missing narration file: ${narrationPath}`);
}

mkdirSync(resolve(projectDir, "assets"), { recursive: true });
mkdirSync(resolve(projectDir, "voiceover"), { recursive: true });

run("/usr/bin/say", [
  "-v",
  args.voice,
  "-r",
  String(args.rate),
  "-o",
  audioPath,
  "-f",
  narrationPath,
]);

let durationSeconds = null;
let afinfo = null;
if (existsSync("/usr/bin/afinfo")) {
  const afinfoResult = run("/usr/bin/afinfo", [audioPath], { capture: true });
  afinfo = afinfoResult.stdout;
  durationSeconds = parseAfinfoDuration(afinfo);
}

const narration = readFileSync(narrationPath, "utf8");
const manifest = {
  generated_at: new Date().toISOString(),
  command: {
    executable: "/usr/bin/say",
    voice: args.voice,
    rate: Number(args.rate),
  },
  narration_file: "narration/narration.txt",
  output_file: "assets/voiceover.aiff",
  duration_seconds: durationSeconds,
  character_count: narration.replace(/\s+/g, "").length,
};

writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
if (afinfo) {
  writeFileSync(resolve(projectDir, "voiceover", "afinfo.txt"), afinfo);
}

console.log(`Generated ${audioPath}`);
if (durationSeconds !== null) {
  console.log(`Voiceover duration: ${durationSeconds.toFixed(2)}s`);
}
