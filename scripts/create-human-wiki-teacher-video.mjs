#!/usr/bin/env node
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";

const HYPERFRAMES_VERSION = "0.5.4";
const GENERATED_MARKER = ".doramagic-video-generated";
const TARGET_DURATION_SECONDS = 300;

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

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function tryReadJson(path) {
  try {
    return readJson(path);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

function unwrapContinueCheck(value) {
  return value?.continue_check ?? value;
}

function displayProjectName(projectSlug, rawName) {
  if (rawName && rawName !== projectSlug) return rawName;
  return String(projectSlug)
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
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

function normalizeText(value) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .replace(/\s+([，。！？；：、])/g, "$1")
    .trim();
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
        if (mkdirError.code === "EEXIST") {
          throw new Error(
            `${outDir} exists but is not marked as generated. Refusing to overwrite it.`,
          );
        }
        if (mkdirError.code !== "ENOENT") throw mkdirError;
      }
      return;
    }
    throw error;
  }
}

function formatSeconds(seconds) {
  return Number(seconds).toFixed(2).replace(/\.00$/, "");
}

function assignSceneTimings(scenes) {
  const weights = scenes.map((scene) => Math.max(80, normalizeText(scene.narration).length));
  const total = weights.reduce((sum, value) => sum + value, 0);
  let cursor = 0;
  return scenes.map((scene, index) => {
    const duration = (weights[index] / total) * TARGET_DURATION_SECONDS;
    const timed = {
      ...scene,
      start: Number(cursor.toFixed(3)),
      duration: Number(duration.toFixed(3)),
      end: Number((cursor + duration).toFixed(3)),
    };
    cursor += duration;
    return timed;
  });
}

function packageJson(slug) {
  return {
    name: slug,
    private: true,
    type: "module",
    scripts: {
      dev: `npx --yes hyperframes@${HYPERFRAMES_VERSION} preview`,
      check: `npx --yes hyperframes@${HYPERFRAMES_VERSION} lint && npx --yes hyperframes@${HYPERFRAMES_VERSION} inspect`,
      snapshot: `npx --yes hyperframes@${HYPERFRAMES_VERSION} snapshot --frames 6 --output snapshots`,
      "render:silent": `docker run --rm -v "$PWD:/project" --entrypoint hyperframes hyperframes-renderer:${HYPERFRAMES_VERSION} render --workers 1 --fps 24 --output renders/${slug}-silent.mp4`,
      render: `docker run --rm -v "$PWD:/project" --entrypoint hyperframes hyperframes-renderer:${HYPERFRAMES_VERSION} render --workers 1 --fps 24 --output renders/${slug}-silent.mp4`,
    },
  };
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

function agentsMd() {
  return `# Teacher-Style Human Wiki Video Rules

This generated project inherits the Doramagic v-4 video production contract.

Rules:

1. Ground every claim in the Human Wiki, Claim Graph, or Continue Check.
2. This version intentionally has no burned-in subtitles.
3. Use visible knowledge structures: maps, flows, layers, and risk gates.
4. Do not claim installation, production safety, or main-host verification.
5. Every visible timed scene must use class="clip" with data-start, data-duration, and data-track-index.
6. GSAP timeline must stay paused and registered as window.__timelines["main"].
`;
}

function projectReadme(projectName, slug) {
  return `# ${projectName} Teacher-Style Human Wiki Video

Generated five-minute HyperFrames project.

This version responds to draft feedback:

- slower voiceover;
- no burned-in subtitles;
- richer visual knowledge structure;
- teacher-style story instead of page-by-page summary.

## Outputs

- \`VIDEO_BRIEF.md\`
- \`VIDEO_SOURCE_MANIFEST.json\`
- \`narration/narration.txt\`
- \`renders/${slug}.mp4\`

## Commands

\`\`\`sh
npm run check
npm run render:silent
\`\`\`
`;
}

function buildScenes({ projectName, capabilityContract, continueCheck, validationReport }) {
  const repo =
    capabilityContract?.project?.repo ?? capabilityContract?.repo ?? "obra/superpowers";
  const continueLabel = continueCheck?.decision?.label ?? "先做流程沙盒试用";
  const validationOk = validationReport?.ok === true ? "Validation OK" : "Validation unknown";

  return assignSceneTimings([
    {
      id: "hook",
      type: "story",
      eyebrow: "问题从这里开始",
      title: "AI 会写代码，不等于会做项目",
      body: "真正的风险，是代理太快开始动手。",
      note: "direct coding → rework",
      nodes: ["一句需求", "直接改文件", "目标偏了", "返工"],
      narration:
        "先想一个熟悉的场景。你让 AI 帮你做一个功能，它很勤快，马上打开文件，马上写代码。但十分钟后你发现，它解决的是另一个问题。Superpowers 要处理的不是模型智商，而是工作顺序：让 coding agent 先像工程师一样理解任务，再像工程师一样交付结果。",
    },
    {
      id: "definition",
      type: "hub",
      eyebrow: projectName,
      title: "它不是一个提示词，而是一套开发方法论",
      body: "Human Wiki 的核心定义：方法论 + 初始指令 + 可组合技能。",
      note: repo,
      nodes: ["初始指令", "可组合技能", "开发流程", "多宿主适配"],
      narration:
        "Human Wiki 对 Superpowers 的定义很清楚：它是一套给 coding agents 用的软件开发生命周期方法论。你可以把它想成一本随身工程手册，加上一组可被宿主 AI 读取的技能。它的目标不是让 AI 多写代码，而是让 AI 每一步都知道现在应该问什么、产出什么、验证什么。",
    },
    {
      id: "wiki-map",
      type: "chapters",
      eyebrow: "Human Wiki 地图",
      title: "六个页面，其实讲了一个完整学习路线",
      body: "概述、流程、技能、安装、架构、贡献，分别回答六个问题。",
      note: "6 wiki pages",
      nodes: ["它是什么", "怎么工作", "技能怎么组织", "怎么接入宿主", "文档如何闭环", "如何继续贡献"],
      narration:
        "这份 Human Wiki 很丰富，但视频里不能照着页面念。我们要把它压缩成一条学习路线：先理解它是什么，再看它怎样约束代理工作，然后看技能库如何支撑流程，接着看它如何接入不同宿主，最后看它怎样通过文档和贡献流程持续演进。",
    },
    {
      id: "main-flow",
      type: "flow",
      eyebrow: "主流程",
      title: "Superpowers 的主线：先想清楚，再安全地做",
      body: "五阶段把一个模糊请求变成可验证分支。",
      note: "brainstorm → finish",
      nodes: ["Brainstorming", "Worktree", "Plan", "Execute / Subagents", "TDD + Review"],
      narration:
        "核心流程可以画成五步。第一，brainstorming，把粗糙想法变成清楚目标。第二，git worktree，把实验隔离到安全空间。第三，writing plans，把设计拆成可执行任务。第四，执行计划，复杂任务可以交给子代理。第五，用 TDD、review 和 finish branch 收尾。它不是快一点写代码，而是少一点乱改。",
    },
    {
      id: "stage-lens",
      type: "ladder",
      eyebrow: "每一步的产物",
      title: "老师式看法：每个阶段都要留下一个可检查物",
      body: "没有产物，就只是聊天；有产物，才进入工程流程。",
      note: "checkable outputs",
      nodes: ["设计说明", "隔离工作区", "实现计划", "代码变更", "测试与审查"],
      narration:
        "像老师带学生做项目一样，关键不是告诉他答案，而是让每一步都有作业。Brainstorming 的作业是设计说明；worktree 的作业是隔离环境；plan 的作业是任务清单；execute 的作业是代码变更；TDD 和 review 的作业，是证明这次变更真的满足目标。",
    },
    {
      id: "skills",
      type: "library",
      eyebrow: "技能库",
      title: "技能库是这套方法论的肌肉记忆",
      body: "技能不是一次性答案，而是可复用的工作方法。",
      note: "technique / pattern / reference",
      nodes: ["Brainstorming", "Writing Plans", "Subagent Development", "TDD", "Code Review", "Debugging"],
      narration:
        "再看技能库。Human Wiki 强调，技能不是某次问题的解决记录，而是可重复调用的方法。比如 brainstorming 负责澄清需求，writing plans 负责拆任务，subagent-driven-development 负责复杂实现，test-driven-development 负责反馈，code review 负责质量门。技能让代理不靠临场发挥，而是调用已经沉淀过的工程动作。",
    },
    {
      id: "docs",
      type: "pipeline",
      eyebrow: "文档架构",
      title: "从想法到代码，中间必须有桥",
      body: "Spec 和 Plan 把“我要做”翻译成“怎么做”。",
      note: "idea → spec → plan → code → review",
      nodes: ["Idea", "Spec", "Plan", "Code", "Review", "Feedback"],
      narration:
        "架构页最值得抓住的一点，是文档链路。想法不能直接跳到代码，中间要经过 spec 和 plan。Spec 说明我们为什么这样做，plan 说明我们怎么做，code 才是执行结果，review 和 feedback 再把结果拉回目标。这条桥，是 Superpowers 区别于普通提示词合集的地方。",
    },
    {
      id: "hosts",
      type: "hosts",
      eyebrow: "跨宿主",
      title: "同一套方法，给不同 coding agent 使用",
      body: "Human Wiki 提到多个宿主入口，但接入方式各不相同。",
      note: "portable method",
      nodes: ["Claude Code", "Codex", "Cursor", "Gemini CLI", "OpenCode", "Copilot CLI"],
      narration:
        "安装页告诉我们，它不是只绑定一个宿主。Human Wiki 提到 Claude Code、Codex、Cursor、Gemini CLI、OpenCode、GitHub Copilot CLI 等入口。这里要注意，跨宿主不等于每个环境都已经适合你。它说明方法论有迁移意图，但真正使用前仍然要做隔离验证。",
    },
    {
      id: "risk",
      type: "gate",
      eyebrow: "Doramagic 边界",
      title: continueLabel,
      body: "它会改变代理工作规则，所以先沙盒试用。",
      note: validationOk,
      nodes: ["可以相信：项目包含技能与宿主入口", "还不能假设：已适合你的主力环境", "建议动作：临时宿主或隔离目录试用"],
      narration:
        "Doramagic 的判断必须克制。Claim Graph 支持它包含技能和宿主入口，validation report 当前通过；但 Continue Check 的建议仍然是先做流程沙盒试用。原因很简单：Superpowers 会改变宿主 AI 的工作规则。这样的项目值得试，但不应该一上来装进主力环境。",
    },
    {
      id: "takeaway",
      type: "summary",
      eyebrow: "一句话带走",
      title: "Superpowers 教 AI 像工程师一样工作",
      body: "先理解，后计划；先隔离，后实现；先验证，再说完成。",
      note: "sandbox first",
      nodes: ["读懂 Human Wiki", "看清流程图", "沙盒试用", "再决定迁移"],
      narration:
        "所以这一版视频的结论是：Superpowers 的价值，不是让 AI 写得更多，而是让 AI 工作得更有秩序。它把模糊请求放进流程，把流程变成技能，把技能接入不同宿主，再用测试和审查形成反馈。对普通用户，下一步不是盲目安装，而是拿这张知识地图，去沙盒里验证它是否真的适合你的开发方式。",
    },
  ]);
}

function videoBriefMarkdown({ projectName, humanWiki, continueCheck, validationReport, scenes }) {
  const sceneLines = scenes
    .map(
      (scene, index) =>
        `${index + 1}. ${formatSeconds(scene.start)}s-${formatSeconds(scene.end)}s: ${scene.title}`,
    )
    .join("\n");
  return `# ${projectName} Teacher-Style Human Wiki Video Brief

## Revision Intent

This is the second five-minute test video for ${projectName}. It responds to feedback on the first draft:

- voiceover should be slower;
- no burned-in subtitles;
- the video should visibly explain project knowledge with diagrams;
- the story should feel like a teacher summarizing the project, not a file-by-file wiki recap.

## Core Message

${humanWiki.wiki_structure?.description ?? "Human Wiki description unavailable."}

## Structure

${sceneLines}

## Continue Check

- Action: ${continueCheck?.decision?.action ?? "unknown"}
- Label: ${continueCheck?.decision?.label ?? "unknown"}
- Summary: ${continueCheck?.decision?.summary ?? "unknown"}

## Validation Snapshot

- Validation ok: ${String(validationReport?.ok ?? "unknown")}
- Warnings: ${(validationReport?.warnings ?? []).length}
- Errors: ${(validationReport?.errors ?? []).length}

## Subtitle Decision

No burned-in subtitles in this version. The narration script is kept as a production artifact.

## Claim Boundary

This video may explain what the Human Wiki and Project Pack say. It must not claim installation, main-host verification, production safety, or publishability.
`;
}

function sourceManifest({
  projectName,
  slug,
  v4Root,
  sourceRoot,
  humanWiki,
  capabilityContract,
  continueCheck,
  validationReport,
  hostConsumption,
  scenes,
}) {
  const sourceFiles = [
    "HUMAN_WIKI_CLEAN.json",
    "HUMAN_WIKI_BRIEF.md",
    "CLAIM_GRAPH.json",
    "CAPABILITY_CONTRACT.json",
    "CONTINUE_CHECK.json",
    "validation_report.json",
    "HOST_CONSUMPTION_REPORT.json",
  ].map((file) => relative(v4Root, resolve(sourceRoot, file)));

  return {
    video_slug: slug,
    project_name: projectName,
    generated_by: "v-4/video-production/scripts/create-human-wiki-teacher-video.mjs",
    generated_at: new Date().toISOString(),
    duration_seconds: TARGET_DURATION_SECONDS,
    subtitle_policy: "no_burned_in_subtitles",
    source_files: sourceFiles,
    human_wiki: {
      available: humanWiki.available,
      source_path: humanWiki.source_path,
      page_count: humanWiki.pages?.length ?? 0,
      authority_policy: humanWiki.authority_policy,
      wiki_description: humanWiki.wiki_structure?.description ?? null,
    },
    capability_contract: capabilityContract
      ? {
          repo: capabilityContract.project?.repo ?? capabilityContract.repo ?? null,
          source_url: capabilityContract.project?.source_url ?? capabilityContract.source_url ?? null,
          compiled_at: capabilityContract.compiled_at ?? null,
          summary: capabilityContract.project?.summary ?? capabilityContract.summary ?? null,
        }
      : null,
    continue_check: continueCheck?.decision ?? null,
    validation: validationReport
      ? {
          ok: validationReport.ok,
          warnings: validationReport.warnings ?? [],
          errors: validationReport.errors ?? [],
          stats: validationReport.stats ?? {},
        }
      : null,
    host_consumption: hostConsumption
      ? {
          status: hostConsumption.status,
          score: hostConsumption.score,
        }
      : null,
    claim_boundary: {
      allowed: [
        "Human Wiki says Superpowers is a software development methodology for coding agents.",
        "Human Wiki says it uses composable skills and initial instructions.",
        "Human Wiki describes a five-stage workflow and skill library.",
        "Continue Check recommends sandbox trial before main-host installation.",
      ],
      blocked_without_artifact: [
        "already installed locally",
        "verified inside the user's main host",
        "safe for production",
        "publishable without additional checks",
      ],
    },
    scene_count: scenes.length,
  };
}

function renderNodes(nodes, className = "node") {
  return nodes.map((node, index) => `<div class="${className} n-${index + 1}">${escapeHtml(node)}</div>`).join("");
}

function sceneVisual(scene) {
  if (scene.type === "flow") {
    return `<div class="flowline">${renderNodes(scene.nodes, "step")}</div>`;
  }
  if (scene.type === "hub") {
    return `<div class="hub-grid"><div class="hub-title">Superpowers</div>${renderNodes(scene.nodes, "spoke")}</div>`;
  }
  if (scene.type === "chapters") {
    return `<div class="chapter-grid">${renderNodes(scene.nodes, "chapter")}</div>`;
  }
  if (scene.type === "ladder") {
    return `<div class="ladder">${renderNodes(scene.nodes, "rung")}</div>`;
  }
  if (scene.type === "library") {
    return `<div class="library">${renderNodes(scene.nodes, "book")}</div>`;
  }
  if (scene.type === "pipeline") {
    return `<div class="pipeline">${renderNodes(scene.nodes, "pipe")}</div>`;
  }
  if (scene.type === "hosts") {
    return `<div class="hosts">${renderNodes(scene.nodes, "host")}</div>`;
  }
  if (scene.type === "gate") {
    return `<div class="gate-list">${renderNodes(scene.nodes, "gate-item")}</div>`;
  }
  if (scene.type === "summary") {
    return `<div class="summary-map">${renderNodes(scene.nodes, "summary-card")}</div>`;
  }
  return `<div class="story-path">${renderNodes(scene.nodes, "story-node")}</div>`;
}

function renderScenes(scenes) {
  return scenes
    .map(
      (scene, index) => `
      <section
        id="${escapeHtml(scene.id)}"
        class="clip scene scene-${escapeHtml(scene.type)}"
        data-start="${formatSeconds(scene.start)}"
        data-duration="${formatSeconds(scene.duration)}"
        data-track-index="${index + 1}"
      >
        <div class="copy">
          <div class="eyebrow">${escapeHtml(scene.eyebrow)}</div>
          <h1>${escapeHtml(scene.title)}</h1>
          <p>${escapeHtml(scene.body)}</p>
          <div class="note">${escapeHtml(scene.note)}</div>
        </div>
        <div class="visual">${sceneVisual(scene)}</div>
      </section>`,
    )
    .join("\n");
}

function indexHtml({ projectName, scenes }) {
  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=1920, height=1080" />
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script>
    <style>
      * { box-sizing: border-box; margin: 0; padding: 0; }
      html, body {
        width: 1920px;
        height: 1080px;
        overflow: hidden;
        background: #0f1114;
        color: #fffaf0;
        font-family: "Noto Sans JP", "Noto Sans Japanese", Inter, ui-sans-serif, system-ui, sans-serif;
      }
      #root {
        position: relative;
        width: 1920px;
        height: 1080px;
        overflow: hidden;
        background:
          linear-gradient(115deg, rgba(81, 145, 255, 0.13), transparent 34%),
          linear-gradient(300deg, rgba(255, 200, 105, 0.13), transparent 38%),
          #0f1114;
      }
      .grid {
        position: absolute;
        inset: 0;
        background-image:
          linear-gradient(rgba(255,255,255,0.045) 1px, transparent 1px),
          linear-gradient(90deg, rgba(255,255,255,0.045) 1px, transparent 1px);
        background-size: 80px 80px;
      }
      .brand-rail {
        position: absolute;
        z-index: 20;
        left: 72px;
        right: 72px;
        top: 54px;
        display: flex;
        justify-content: space-between;
        color: rgba(255,250,240,0.68);
        font-size: 25px;
        font-weight: 720;
      }
      .brand { color: #94e4ba; }
      .project { color: #ffd18a; }
      .scene {
        position: absolute;
        inset: 0;
        opacity: 0;
        display: grid;
        grid-template-columns: 760px 1fr;
        gap: 70px;
        align-items: center;
        padding: 140px 92px 90px;
      }
      .copy { max-width: 760px; }
      .eyebrow {
        color: #94e4ba;
        font-size: 30px;
        font-weight: 800;
        margin-bottom: 26px;
        text-transform: uppercase;
      }
      h1 {
        font-size: 74px;
        line-height: 1.08;
        letter-spacing: 0;
        font-weight: 820;
      }
      p {
        margin-top: 30px;
        color: rgba(255,250,240,0.77);
        font-size: 34px;
        line-height: 1.42;
      }
      .note {
        display: inline-block;
        margin-top: 36px;
        border-left: 5px solid #ffd18a;
        background: rgba(255,250,240,0.07);
        padding: 17px 22px;
        color: #fffaf0;
        font-size: 27px;
        font-weight: 760;
        max-width: 680px;
        overflow-wrap: anywhere;
      }
      .visual {
        min-height: 650px;
        border: 1px solid rgba(255,250,240,0.18);
        background: rgba(18, 22, 24, 0.82);
        padding: 50px;
        box-shadow: 0 28px 86px rgba(0,0,0,0.38);
      }
      .story-path, .pipeline {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 18px;
        height: 100%;
      }
      .flowline {
        display: grid;
        grid-template-columns: repeat(5, minmax(0, 1fr));
        align-items: center;
        gap: 12px;
        height: 100%;
      }
      .story-node, .step, .pipe {
        position: relative;
        flex: 1;
        min-height: 170px;
        display: flex;
        align-items: center;
        justify-content: center;
        border: 1px solid rgba(255,250,240,0.22);
        background: rgba(255,250,240,0.075);
        padding: 22px;
        color: #fffaf0;
        font-size: 29px;
        font-weight: 780;
        line-height: 1.22;
        text-align: center;
      }
      .step {
        min-width: 0;
        min-height: 150px;
        padding: 14px 12px;
        font-size: 21px;
        line-height: 1.18;
      }
      .story-node:not(:last-child)::after,
      .pipe:not(:last-child)::after {
        content: "→";
        position: absolute;
        right: -28px;
        top: 50%;
        transform: translateY(-50%);
        color: #ffd18a;
        font-size: 36px;
        z-index: 4;
      }
      .hub-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        grid-template-rows: 150px 1fr 1fr;
        gap: 22px;
        height: 100%;
      }
      .hub-title {
        grid-column: 1 / -1;
        display: flex;
        align-items: center;
        justify-content: center;
        border: 1px solid rgba(148, 228, 186, 0.6);
        background: #94e4ba;
        color: #0f1114;
        font-size: 36px;
        font-weight: 860;
      }
      .spoke {
        display: flex;
        align-items: center;
        justify-content: center;
        border: 1px solid rgba(255,250,240,0.2);
        background: rgba(255,250,240,0.08);
        padding: 18px;
        font-size: 29px;
        font-weight: 780;
        text-align: center;
      }
      .chapter-grid, .library, .hosts, .summary-map {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 22px;
        height: 100%;
      }
      .chapter, .book, .host, .summary-card, .gate-item, .rung {
        display: flex;
        align-items: center;
        border-left: 7px solid #94e4ba;
        background: rgba(255,250,240,0.075);
        padding: 20px 24px;
        color: #fffaf0;
        font-size: 30px;
        font-weight: 790;
        line-height: 1.24;
      }
      .chapter:nth-child(2n), .book:nth-child(2n), .host:nth-child(2n) { border-left-color: #7fb5ff; }
      .chapter:nth-child(3n), .book:nth-child(3n), .summary-card:nth-child(3n) { border-left-color: #ffd18a; }
      .ladder, .gate-list {
        display: grid;
        grid-template-columns: 1fr;
        gap: 24px;
        height: 100%;
      }
      .rung {
        min-height: 92px;
        border-left-color: #ffd18a;
      }
      .gate-item {
        border-left-color: #ff8a7a;
        font-size: 31px;
      }
      .scene-gate .visual {
        border-color: rgba(255, 138, 122, 0.44);
      }
      .footer {
        position: absolute;
        left: 72px;
        bottom: 50px;
        z-index: 20;
        color: rgba(255,250,240,0.48);
        font-size: 22px;
      }
    </style>
  </head>
  <body>
    <div
      id="root"
      data-composition-id="main"
      data-start="0"
      data-duration="${TARGET_DURATION_SECONDS}"
      data-width="1920"
      data-height="1080"
    >
      <div class="grid"></div>
      <div class="brand-rail">
        <span><span class="brand">Doramagic v-4</span> · Teacher-Style Human Wiki</span>
        <span class="project">${escapeHtml(projectName)}</span>
      </div>
      ${renderScenes(scenes)}
      <div class="footer">source-backed · no subtitles · sandbox-first</div>
    </div>
    <script>
      window.__timelines = window.__timelines || {};
      const scenes = ${escapeJsonForScript(scenes)};
      const tl = gsap.timeline({ paused: true });
      for (const scene of scenes) {
        const selector = "#" + scene.id;
        const start = Number(scene.start);
        const duration = Number(scene.duration);
        tl.set(selector, { opacity: 1 }, start);
        tl.fromTo(selector + " .copy", { opacity: 0, y: 34 }, { opacity: 1, y: 0, duration: 0.48, ease: "power2.out" }, start + 0.08);
        tl.fromTo(selector + " .visual", { opacity: 0, x: 46 }, { opacity: 1, x: 0, duration: 0.52, ease: "power2.out" }, start + 0.2);
        tl.fromTo(selector + " .visual > * > *", { opacity: 0, y: 18 }, { opacity: 1, y: 0, duration: 0.3, stagger: 0.08, ease: "power2.out" }, start + 0.72);
        tl.to(selector, { opacity: 0, duration: 0.34, ease: "power1.in" }, start + duration - 0.38);
      }
      window.__timelines["main"] = tl;
    </script>
  </body>
</html>
`;
}

function metaJson(slug, projectName) {
  return {
    id: slug,
    name: `${projectName} Teacher-Style Human Wiki Intro Video`,
    createdAt: new Date().toISOString(),
    doramagicSource: "v-4/video-production",
  };
}

const args = parseArgs(process.argv.slice(2));
if (!args.project || !args.out) {
  console.error("Usage: create-human-wiki-teacher-video.mjs --project <project-slug> --out <output-dir> [--force]");
  process.exit(2);
}

const scriptDir = dirname(fileURLToPath(import.meta.url));
const videoRoot = resolve(scriptDir, "..");
const v4Root = resolve(videoRoot, "..");
const sourceRoot = resolve(v4Root, "artifacts", "ai-context-pack", args.project);
const outDir = resolve(videoRoot, args.out);
const slug = `${args.project}-human-wiki-teacher-5min`;

const humanWiki = readJson(resolve(sourceRoot, "HUMAN_WIKI_CLEAN.json"));
if (humanWiki.available !== true) {
  throw new Error(`${args.project} Human Wiki is not available.`);
}

const capabilityContract = tryReadJson(resolve(sourceRoot, "CAPABILITY_CONTRACT.json"));
const continueCheck = unwrapContinueCheck(tryReadJson(resolve(sourceRoot, "CONTINUE_CHECK.json")));
const validationReport = tryReadJson(resolve(sourceRoot, "validation_report.json"));
const hostConsumption = tryReadJson(resolve(sourceRoot, "HOST_CONSUMPTION_REPORT.json"));
const projectName = displayProjectName(
  args.project,
  capabilityContract?.project?.name ?? capabilityContract?.project_name,
);
const scenes = buildScenes({ projectName, capabilityContract, continueCheck, validationReport });
const narration = scenes.map((scene) => normalizeText(scene.narration)).join("\n\n") + "\n";

ensureGeneratedOutput(outDir, Boolean(args.force));
mkdirSync(outDir, { recursive: true });
mkdirSync(resolve(outDir, "assets"), { recursive: true });
mkdirSync(resolve(outDir, "compositions"), { recursive: true });
mkdirSync(resolve(outDir, "narration"), { recursive: true });
mkdirSync(resolve(outDir, "renders"), { recursive: true });
mkdirSync(resolve(outDir, "snapshots"), { recursive: true });
mkdirSync(resolve(outDir, "voiceover"), { recursive: true });

writeFileSync(resolve(outDir, GENERATED_MARKER), "generated by Doramagic video production\n");
writeFileSync(resolve(outDir, "package.json"), JSON.stringify(packageJson(slug), null, 2) + "\n");
writeFileSync(resolve(outDir, "hyperframes.json"), JSON.stringify(hyperframesConfig(), null, 2) + "\n");
writeFileSync(resolve(outDir, "meta.json"), JSON.stringify(metaJson(slug, projectName), null, 2) + "\n");
writeFileSync(resolve(outDir, "AGENTS.md"), agentsMd());
writeFileSync(resolve(outDir, "README.md"), projectReadme(projectName, slug));
writeFileSync(
  resolve(outDir, "VIDEO_BRIEF.md"),
  videoBriefMarkdown({ projectName, humanWiki, continueCheck, validationReport, scenes }),
);
writeFileSync(
  resolve(outDir, "VIDEO_SOURCE_MANIFEST.json"),
  JSON.stringify(
    sourceManifest({
      projectName,
      slug,
      v4Root,
      sourceRoot,
      humanWiki,
      capabilityContract,
      continueCheck,
      validationReport,
      hostConsumption,
      scenes,
    }),
    null,
    2,
  ) + "\n",
);
writeFileSync(resolve(outDir, "narration", "narration.txt"), narration);
writeFileSync(resolve(outDir, "index.html"), indexHtml({ projectName, scenes }));

console.log(`Generated ${outDir}`);
console.log(`Scenes: ${scenes.length}`);
console.log(`Narration characters: ${narration.replace(/\s+/g, "").length}`);
