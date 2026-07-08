#!/usr/bin/env node
import { spawnSync } from "node:child_process";

function run(command, args, options = {}) {
  return spawnSync(command, args, {
    encoding: "utf8",
    timeout: options.timeout ?? 7000,
  });
}

function commandVersion(command, args = ["--version"]) {
  const result = run(command, args);
  if (result.error) {
    return { ok: false, value: result.error.code || result.error.message };
  }
  if (result.status !== 0) {
    return { ok: false, value: (result.stderr || result.stdout || "").trim() };
  }
  return { ok: true, value: (result.stdout || result.stderr || "").trim().split("\n")[0] };
}

function nodeMajor(version) {
  return Number.parseInt(String(version).replace(/^v/, "").split(".")[0] || "0", 10);
}

function dockerRunning() {
  const docker = commandVersion("docker", ["--version"]);
  if (!docker.ok) {
    return { ok: false, value: docker.value };
  }
  const info = run("docker", ["info"], { timeout: 7000 });
  if (info.status !== 0) {
    return { ok: false, value: "installed but not running" };
  }
  return { ok: true, value: docker.value };
}

const checks = [];

const nodeVersion = process.versions.node;
checks.push({
  name: "Node.js >= 22",
  ok: nodeMajor(nodeVersion) >= 22,
  value: `v${nodeVersion}`,
  required: true,
});

const npm = commandVersion("npm");
checks.push({ name: "npm", ok: npm.ok, value: npm.value, required: true });

const npx = commandVersion("npx");
checks.push({ name: "npx", ok: npx.ok, value: npx.value, required: true });

const ffmpeg = commandVersion("ffmpeg", ["-version"]);
checks.push({ name: "FFmpeg", ok: ffmpeg.ok, value: ffmpeg.value, required: false });

const ffprobe = commandVersion("ffprobe", ["-version"]);
checks.push({ name: "FFprobe", ok: ffprobe.ok, value: ffprobe.value, required: false });

const docker = dockerRunning();
checks.push({ name: "Docker render fallback", ok: docker.ok, value: docker.value, required: false });

const localRenderReady = ffmpeg.ok && ffprobe.ok;
const dockerRenderReady = docker.ok;
const renderReady = localRenderReady || dockerRenderReady;

console.log("Doramagic v-4 video production environment\n");
for (const check of checks) {
  const mark = check.ok ? "OK " : check.required ? "BAD" : "WARN";
  console.log(`${mark} ${check.name}: ${check.value || "not found"}`);
}

console.log("\nRender paths:");
console.log(`- local render: ${localRenderReady ? "ready" : "blocked, install ffmpeg"}`);
console.log(`- docker render: ${dockerRenderReady ? "ready" : "blocked, start Docker"}`);

if (!renderReady) {
  console.log("\nInstall hint for local rendering:");
  console.log("brew install ffmpeg");
}

const hardFailure = checks.some((check) => check.required && !check.ok) || !renderReady;
process.exit(hardFailure ? 1 : 0);

