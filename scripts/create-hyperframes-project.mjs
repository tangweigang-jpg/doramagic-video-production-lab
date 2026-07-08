#!/usr/bin/env node
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HYPERFRAMES_VERSION = "0.5.4";
const GENERATED_MARKER = ".doramagic-video-generated";

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const item = argv[i];
    if (item === "--force") {
      args.force = true;
    } else if (item.startsWith("--")) {
      args[item.slice(2)] = argv[i + 1];
      i += 1;
    }
  }
  return args;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function escapeJsonForScript(value) {
  return JSON.stringify(value).replaceAll("</", "<\\/");
}

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function ensureGeneratedOutput(outDir, force) {
  try {
    readFileSync(resolve(outDir, GENERATED_MARKER), "utf8");
    if (!force) {
      throw new Error(`${outDir} already exists. Re-run with --force to regenerate it.`);
    }
    rmSync(outDir, { recursive: true, force: true });
  } catch (error) {
    if (error.code === "ENOENT") {
      try {
        mkdirSync(outDir, { recursive: false });
        rmSync(outDir, { recursive: true, force: true });
      } catch (mkdirError) {
        if (mkdirError.code !== "ENOENT" && mkdirError.code !== "EEXIST") {
          throw mkdirError;
        }
        if (mkdirError.code === "EEXIST") {
          throw new Error(
            `${outDir} exists but is not marked as generated. Refusing to overwrite it.`,
          );
        }
      }
      return;
    }
    throw error;
  }
}

function sourceManifest(brief) {
  return {
    video_slug: brief.slug,
    title: brief.title,
    source_files: brief.sourceFiles || [],
    claim_boundary: {
      allowed: [
        "Doramagic v-4 has a Discovery Agent and Project Pack Compiler path.",
        "Project Packs can expose Prompt Preview, Human Manual, AI Context Pack, Quick Start, and Boundary & Risk Card assets.",
        "Sandbox-validation gaps must remain visible when present.",
      ],
      blocked_without_artifact: [
        "installed",
        "sandbox verified",
        "publishable",
        "safe",
        "fully autonomous public marketplace",
      ],
    },
    generated_by: "v-4/video-production/scripts/create-hyperframes-project.mjs",
  };
}

function packageJson(brief) {
  return {
    name: brief.slug,
    private: true,
    type: "module",
    scripts: {
      dev: `npx --yes hyperframes@${HYPERFRAMES_VERSION} preview`,
      check: `npx --yes hyperframes@${HYPERFRAMES_VERSION} lint && npx --yes hyperframes@${HYPERFRAMES_VERSION} inspect`,
      snapshot: `npx --yes hyperframes@${HYPERFRAMES_VERSION} snapshot --frames 5 --output snapshots`,
      render: `npx --yes hyperframes@${HYPERFRAMES_VERSION} render --output renders/${brief.slug}.mp4`,
      "render:docker": `npx --yes hyperframes@${HYPERFRAMES_VERSION} render --docker --output renders/${brief.slug}.mp4`,
      "render:docker-local": `docker run --rm -v "$PWD:/project" --entrypoint hyperframes hyperframes-renderer:${HYPERFRAMES_VERSION} render --workers 1 --output renders/${brief.slug}.mp4`,
    },
  };
}

function videoBriefMarkdown(brief) {
  const sources = (brief.sourceFiles || []).map((item) => `- ${item}`).join("\n");
  const scenes = (brief.scenes || [])
    .map(
      (scene, index) =>
        `${index + 1}. ${scene.start}s-${scene.start + scene.duration}s: ${scene.headline}`,
    )
    .join("\n");
  return `# ${brief.slug} Video Brief

## Title

${brief.title}

## Subtitle

${brief.subtitle}

## Audience

${(brief.audience || []).map((item) => `- ${item}`).join("\n")}

## CTA

${brief.cta}

## Source Files

${sources}

## Scene Plan

${scenes}

## Claim Boundary

Do not claim install, sandbox verification, safety, or publishability unless a source artifact proves it.
`;
}

function hyperframesConfig() {
  return {
    $schema: "https://hyperframes.heygen.com/schema/hyperframes.json",
    registry: "https://raw.githubusercontent.com/heygen-com/hyperframes/main/registry",
    paths: {
      blocks: "compositions",
      components: "compositions/components",
      assets: "assets",
    },
  };
}

function metaJson(brief) {
  return {
    id: brief.slug,
    name: brief.slug,
    createdAt: "2026-05-08T00:00:00.000Z",
    doramagicSource: "v-4/video-production",
  };
}

function agentsMd() {
  return `# HyperFrames Project Rules

This generated project inherits the Doramagic v-4 video production contract.

Before editing, read:

- VIDEO_BRIEF.md
- VIDEO_SOURCE_MANIFEST.json
- index.html

Rules:

1. Keep source-backed claim boundaries visible.
2. Do not claim install, sandbox verification, safety, or publishability without artifact evidence.
3. Every visible timed element must use class="clip" with data-start, data-duration, and data-track-index.
4. GSAP timeline must stay paused and registered as window.__timelines["main"].
5. Run npm run check after editing.
`;
}

function projectReadme(brief) {
  return `# ${brief.slug}

Generated HyperFrames project for Doramagic v-4 video production.

## Commands

\`\`\`sh
npm run dev
npm run check
npm run snapshot
npm run render:docker
npm run render:docker-local
\`\`\`

Use \`npm run render\` only when local FFmpeg is installed.
`;
}

function renderSceneCards(scenes) {
  return scenes
    .map((scene, index) => {
      const chips = index === 1
        ? ["Source Signal", "Evidence", "Project Hit Packet", "Validation"]
        : index === 2
          ? ["Prompt Preview", "Human Manual", "AI Context Pack", "Risk Card"]
          : index === 3
            ? ["metadata-only", "sandbox gate", "no fake success"]
            : [scene.callout];
      const chipHtml = chips
        .map((chip) => `<span class="chip">${escapeHtml(chip)}</span>`)
        .join("");
      return `
    <section
      id="scene-${escapeHtml(scene.id)}"
      class="clip scene scene-${index + 1}"
      data-start="${scene.start}"
      data-duration="${scene.duration}"
      data-track-index="${index + 1}"
    >
      <div class="scene-grid">
        <div class="copy">
          <div class="eyebrow motion-item">${escapeHtml(scene.eyebrow)}</div>
          <h1 class="motion-item">${escapeHtml(scene.headline)}</h1>
          <p class="motion-item">${escapeHtml(scene.body)}</p>
        </div>
        <div class="proof-panel motion-item">
          <div class="panel-topline">
            <span>${String(index + 1).padStart(2, "0")}</span>
            <strong>${escapeHtml(scene.callout)}</strong>
          </div>
          <div class="chip-grid">${chipHtml}</div>
        </div>
      </div>
    </section>`;
    })
    .join("\n");
}

function indexHtml(brief) {
  const scenes = brief.scenes || [];
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${brief.width}, height=${brief.height}" />
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script>
    <style>
      * {
        box-sizing: border-box;
        margin: 0;
        padding: 0;
      }

      html,
      body {
        width: ${brief.width}px;
        height: ${brief.height}px;
        overflow: hidden;
        background: #101315;
        color: #f7f2e8;
        font-family:
          Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      }

      #root {
        position: relative;
        width: ${brief.width}px;
        height: ${brief.height}px;
        overflow: hidden;
        background: #101315;
      }

      .stage-frame {
        position: absolute;
        inset: 54px;
        border: 1px solid rgba(247, 242, 232, 0.18);
        pointer-events: none;
      }

      .brand-rail {
        position: absolute;
        left: 80px;
        right: 80px;
        top: 58px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        color: rgba(247, 242, 232, 0.72);
        font-size: 24px;
        font-weight: 650;
        text-transform: uppercase;
      }

      .brand-mark {
        color: #8ee1b5;
      }

      .scene {
        position: absolute;
        inset: 0;
        opacity: 0;
        padding: 150px 110px 112px;
      }

      .scene-grid {
        display: grid;
        grid-template-columns: minmax(0, 1.1fr) 620px;
        align-items: end;
        gap: 72px;
        width: 100%;
        height: 100%;
      }

      .copy {
        max-width: 1030px;
      }

      .eyebrow {
        margin-bottom: 30px;
        color: #8ee1b5;
        font-size: 30px;
        font-weight: 720;
        text-transform: uppercase;
      }

      h1 {
        max-width: 1040px;
        color: #fffaf0;
        font-size: 104px;
        line-height: 0.98;
        font-weight: 760;
        letter-spacing: 0;
      }

      p {
        max-width: 920px;
        margin-top: 34px;
        color: rgba(247, 242, 232, 0.82);
        font-size: 34px;
        line-height: 1.32;
      }

      .proof-panel {
        align-self: center;
        min-height: 450px;
        border: 1px solid rgba(247, 242, 232, 0.18);
        background: #191f22;
        padding: 34px;
        box-shadow: 0 22px 70px rgba(0, 0, 0, 0.32);
      }

      .panel-topline {
        display: flex;
        align-items: center;
        justify-content: space-between;
        border-bottom: 1px solid rgba(247, 242, 232, 0.16);
        padding-bottom: 24px;
        color: rgba(247, 242, 232, 0.72);
        font-size: 24px;
      }

      .panel-topline strong {
        max-width: 430px;
        color: #fffaf0;
        font-size: 30px;
        text-align: right;
      }

      .chip-grid {
        display: grid;
        grid-template-columns: 1fr;
        gap: 18px;
        margin-top: 34px;
      }

      .chip {
        display: block;
        border-left: 5px solid #8ee1b5;
        background: rgba(247, 242, 232, 0.06);
        padding: 20px 24px;
        color: #fffaf0;
        font-size: 28px;
        font-weight: 650;
      }

      .scene-1 .chip {
        border-left-color: #f4b860;
      }

      .scene-3 .chip {
        border-left-color: #76a9ff;
      }

      .scene-4 .chip {
        border-left-color: #ff7a7a;
      }

      .footer-note {
        position: absolute;
        left: 80px;
        bottom: 58px;
        color: rgba(247, 242, 232, 0.64);
        font-size: 23px;
      }
    </style>
  </head>
  <body>
    <div
      id="root"
      data-composition-id="main"
      data-start="0"
      data-duration="${brief.durationSeconds}"
      data-width="${brief.width}"
      data-height="${brief.height}"
    >
      <div class="stage-frame"></div>
      <div class="brand-rail">
        <span class="brand-mark">Doramagic</span>
        <span>Portable AI Capability Packs</span>
      </div>

${renderSceneCards(scenes)}

      <div class="footer-note">source-backed · pre-install preview · risk visible</div>
    </div>

    <script>
      window.__timelines = window.__timelines || {};
      const brief = ${escapeJsonForScript({ scenes })};
      const tl = gsap.timeline({ paused: true });

      for (const scene of brief.scenes) {
        const selector = "#scene-" + scene.id;
        const start = Number(scene.start);
        const duration = Number(scene.duration);
        tl.set(selector, { opacity: 1 }, start);
        tl.fromTo(
          selector + " .copy",
          { opacity: 0, y: 38 },
          { opacity: 1, y: 0, duration: 0.45, ease: "power2.out" },
          start + 0.05,
        );
        tl.fromTo(
          selector + " .proof-panel",
          { opacity: 0, x: 44 },
          { opacity: 1, x: 0, duration: 0.5, ease: "power2.out" },
          start + 0.2,
        );
        tl.fromTo(
          selector + " .chip",
          { opacity: 0, x: 22 },
          { opacity: 1, x: 0, stagger: 0.08, duration: 0.28, ease: "power2.out" },
          start + 0.55,
        );
        tl.to(selector, { opacity: 0, duration: 0.34, ease: "power1.in" }, start + duration - 0.38);
      }

      window.__timelines["main"] = tl;
    </script>
  </body>
</html>
`;
}

const args = parseArgs(process.argv.slice(2));
if (!args.brief || !args.out) {
  console.error("Usage: create-hyperframes-project.mjs --brief <brief.json> --out <output-dir> [--force]");
  process.exit(2);
}

const scriptDir = dirname(fileURLToPath(import.meta.url));
const briefPath = resolve(scriptDir, "..", args.brief);
const outDir = resolve(scriptDir, "..", args.out);
const brief = readJson(briefPath);

ensureGeneratedOutput(outDir, Boolean(args.force));
mkdirSync(outDir, { recursive: true });
mkdirSync(resolve(outDir, "assets"), { recursive: true });
mkdirSync(resolve(outDir, "compositions"), { recursive: true });
mkdirSync(resolve(outDir, "renders"), { recursive: true });
mkdirSync(resolve(outDir, "snapshots"), { recursive: true });

writeFileSync(resolve(outDir, GENERATED_MARKER), "generated by Doramagic video production\n");
writeFileSync(resolve(outDir, "package.json"), JSON.stringify(packageJson(brief), null, 2) + "\n");
writeFileSync(resolve(outDir, "hyperframes.json"), JSON.stringify(hyperframesConfig(), null, 2) + "\n");
writeFileSync(resolve(outDir, "meta.json"), JSON.stringify(metaJson(brief), null, 2) + "\n");
writeFileSync(resolve(outDir, "AGENTS.md"), agentsMd());
writeFileSync(resolve(outDir, "README.md"), projectReadme(brief));
writeFileSync(resolve(outDir, "VIDEO_BRIEF.md"), videoBriefMarkdown(brief));
writeFileSync(
  resolve(outDir, "VIDEO_SOURCE_MANIFEST.json"),
  JSON.stringify(sourceManifest(brief), null, 2) + "\n",
);
writeFileSync(resolve(outDir, "index.html"), indexHtml(brief));

console.log(`Generated ${outDir}`);
