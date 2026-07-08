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
        if (mkdirError.code !== "ENOENT") {
          throw mkdirError;
        }
      }
      return;
    }
    throw error;
  }
}

function normalizeText(value) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .replace(/\s+([，。！？；：、])/g, "$1")
    .trim();
}

function formatSeconds(seconds) {
  return Number(seconds).toFixed(2).replace(/\.00$/, "");
}

function formatSrtTime(seconds) {
  const totalMs = Math.max(0, Math.round(seconds * 1000));
  const ms = totalMs % 1000;
  const totalSeconds = Math.floor(totalMs / 1000);
  const s = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const m = totalMinutes % 60;
  const h = Math.floor(totalMinutes / 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

function formatVttTime(seconds) {
  return formatSrtTime(seconds).replace(",", ".");
}

function splitLongCaptionClause(clause, maxChars) {
  const chunks = [];
  let remaining = clause.trim();
  while (remaining.length > maxChars) {
    const window = remaining.slice(0, maxChars + 1);
    const boundaryMatches = [...window.matchAll(/[，、：:\s]/gu)];
    const goodBoundary = boundaryMatches
      .map((match) => match.index + 1)
      .filter((index) => index >= Math.floor(maxChars * 0.5))
      .at(-1);
    let splitAt = goodBoundary ?? maxChars;
    while (
      splitAt > Math.floor(maxChars * 0.45) &&
      /[A-Za-z0-9]/.test(remaining.charAt(splitAt - 1)) &&
      /[A-Za-z0-9]/.test(remaining.charAt(splitAt))
    ) {
      splitAt -= 1;
    }
    if (splitAt <= Math.floor(maxChars * 0.45)) {
      splitAt = maxChars;
    }
    chunks.push(remaining.slice(0, splitAt).trim());
    remaining = remaining.slice(splitAt).trim();
  }
  if (remaining) chunks.push(remaining);
  return chunks;
}

function splitCaptionText(text, maxChars = 34) {
  const clauses = normalizeText(text)
    .split(/(?<=[。！？；])/u)
    .flatMap((part) => part.split(/(?<=，)/u))
    .map((part) => part.trim())
    .filter(Boolean);
  const chunks = [];
  for (const clause of clauses) {
    if (clause.length <= maxChars) {
      chunks.push(clause);
      continue;
    }
    chunks.push(...splitLongCaptionClause(clause, maxChars));
  }
  return chunks.length > 0 ? chunks : [normalizeText(text)];
}

function assignSceneTimings(scenes, targetDurationSeconds) {
  const weights = scenes.map((scene) => Math.max(50, normalizeText(scene.narration).length));
  const weightTotal = weights.reduce((sum, value) => sum + value, 0);
  const minDuration = 9;
  let timed = scenes.map((scene, index) => ({
    ...scene,
    duration: Math.max(minDuration, (weights[index] / weightTotal) * targetDurationSeconds),
  }));
  let total = timed.reduce((sum, scene) => sum + scene.duration, 0);
  const adjustable = timed.filter((scene) => scene.duration > minDuration + 1);
  const delta = total - targetDurationSeconds;
  if (Math.abs(delta) > 0.01 && adjustable.length > 0) {
    const adjustPerScene = delta / adjustable.length;
    timed = timed.map((scene) => ({
      ...scene,
      duration:
        scene.duration > minDuration + 1
          ? Math.max(minDuration, scene.duration - adjustPerScene)
          : scene.duration,
    }));
  }
  total = timed.reduce((sum, scene) => sum + scene.duration, 0);
  const scale = targetDurationSeconds / total;
  let cursor = 0;
  return timed.map((scene) => {
    const duration = scene.duration * scale;
    const result = {
      ...scene,
      start: Number(cursor.toFixed(3)),
      duration: Number(duration.toFixed(3)),
      end: Number((cursor + duration).toFixed(3)),
    };
    cursor += duration;
    return result;
  });
}

function buildCaptions(scenes) {
  const captions = [];
  for (const scene of scenes) {
    const chunks = splitCaptionText(scene.narration);
    const weightTotal = chunks.reduce((sum, chunk) => sum + Math.max(8, chunk.length), 0);
    let cursor = scene.start + 0.2;
    const sceneEnd = scene.start + scene.duration - 0.25;
    const available = Math.max(1, sceneEnd - cursor);
    chunks.forEach((chunk, index) => {
      const weight = Math.max(8, chunk.length);
      const rawDuration = available * (weight / weightTotal);
      const duration = index === chunks.length - 1 ? sceneEnd - cursor : rawDuration;
      captions.push({
        id: `caption-${captions.length + 1}`,
        text: chunk,
        start: Number(cursor.toFixed(3)),
        duration: Number(Math.max(0.8, duration).toFixed(3)),
      });
      cursor += duration;
    });
  }
  return captions;
}

function renderSrt(captions) {
  return (
    captions
      .map((caption, index) => {
        const end = caption.start + caption.duration;
        return `${index + 1}\n${formatSrtTime(caption.start)} --> ${formatSrtTime(end)}\n${caption.text}`;
      })
      .join("\n\n") + "\n"
  );
}

function renderVtt(captions) {
  return (
    "WEBVTT\n\n" +
    captions
      .map((caption) => {
        const end = caption.start + caption.duration;
        return `${formatVttTime(caption.start)} --> ${formatVttTime(end)}\n${caption.text}`;
      })
      .join("\n\n") +
    "\n"
  );
}

function packageJson(slug) {
  return {
    name: slug,
    private: true,
    type: "module",
    scripts: {
      dev: `npx --yes hyperframes@${HYPERFRAMES_VERSION} preview`,
      check: `npx --yes hyperframes@${HYPERFRAMES_VERSION} lint && npx --yes hyperframes@${HYPERFRAMES_VERSION} inspect`,
      snapshot: `npx --yes hyperframes@${HYPERFRAMES_VERSION} snapshot --frames 5 --output snapshots`,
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
  return `# Human Wiki Video Project Rules

This generated project inherits the Doramagic v-4 video production contract.

Before editing, read:

- VIDEO_BRIEF.md
- VIDEO_SOURCE_MANIFEST.json
- narration/narration.txt
- subtitles/subtitles.srt
- index.html

Rules:

1. Keep the video grounded in the Human Wiki and Project Pack artifacts.
2. Do not claim installation, sandbox verification, publishability, safety, or production readiness unless source artifacts prove it.
3. Keep subtitles synchronized with the narration script.
4. Every visible timed element must use class="clip" with data-start, data-duration, and data-track-index.
5. GSAP timeline must stay paused and registered as window.__timelines["main"].
6. Run npm run check after editing.
`;
}

function projectReadme(projectName, slug) {
  return `# ${projectName} Human Wiki Intro Video

Generated HyperFrames project for a five-minute Doramagic v-4 Human Wiki introduction video.

## Local Outputs

- \`VIDEO_BRIEF.md\`
- \`VIDEO_SOURCE_MANIFEST.json\`
- \`narration/narration.txt\`
- \`subtitles/subtitles.srt\`
- \`subtitles/subtitles.vtt\`
- \`renders/${slug}-silent.mp4\`
- \`renders/${slug}.mp4\` after voiceover muxing

## Commands

Run from this generated project:

\`\`\`sh
npm run check
npm run render:silent
\`\`\`

Voiceover and muxing are driven from \`v-4/video-production\` because they depend on local machine tools.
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
  captions,
}) {
  const sourceFiles = [
    "HUMAN_WIKI_CLEAN.json",
    "HUMAN_WIKI_BRIEF.md",
    "CAPABILITY_CONTRACT.json",
    "CONTINUE_CHECK.json",
    "validation_report.json",
    "HOST_CONSUMPTION_REPORT.json",
  ].map((file) => relative(v4Root, resolve(sourceRoot, file)));

  return {
    video_slug: slug,
    project_name: projectName,
    generated_by: "v-4/video-production/scripts/create-human-wiki-video.mjs",
    generated_at: new Date().toISOString(),
    duration_seconds: TARGET_DURATION_SECONDS,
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
        "Human Wiki describes a multi-stage workflow from requirements to implementation.",
        "Continue Check recommends sandbox trial before main-host installation.",
      ],
      blocked_without_artifact: [
        "already installed locally",
        "verified inside the user's main host",
        "safe for production",
        "publishable without additional checks",
        "autonomous agent behavior proven by this video alone",
      ],
    },
    scene_count: scenes.length,
    subtitle_count: captions.length,
  };
}

function videoBriefMarkdown({
  projectName,
  slug,
  humanWiki,
  continueCheck,
  validationReport,
  scenes,
}) {
  const pageLines = (humanWiki.pages ?? [])
    .map((page, index) => `${index + 1}. ${page.title}: ${normalizeText(page.summary).slice(0, 120)}`)
    .join("\n");
  const sceneLines = scenes
    .map(
      (scene, index) =>
        `${index + 1}. ${formatSeconds(scene.start)}s-${formatSeconds(scene.end)}s: ${scene.title}`,
    )
    .join("\n");
  return `# ${projectName} Human Wiki Intro Video Brief

## Goal

Create a roughly five-minute Chinese video that introduces ${projectName} using the Doramagic v-4 Human Wiki and related Project Pack artifacts.

## Audience

- AI builder or coding-agent user who wants to understand what the project does.
- Doramagic evaluator checking whether a Human Wiki can become a useful video asset.
- A cautious user deciding whether to try the project in a sandbox first.

## Core Message

${humanWiki.wiki_structure?.description ?? "Human Wiki description unavailable."}

## Human Wiki Pages

${pageLines}

## Continue Check

- Action: ${continueCheck?.decision?.action ?? "unknown"}
- Label: ${continueCheck?.decision?.label ?? "unknown"}
- Summary: ${continueCheck?.decision?.summary ?? "unknown"}

## Validation Snapshot

- Validation ok: ${String(validationReport?.ok ?? "unknown")}
- Warnings: ${(validationReport?.warnings ?? []).length}
- Errors: ${(validationReport?.errors ?? []).length}

## Scene Plan

${sceneLines}

## Claim Boundary

This video may introduce what the Human Wiki and Project Pack say. It must not claim that ${projectName} is installed, main-host verified, production-safe, or publishable unless a separate source artifact proves it.
`;
}

function buildScenes({ projectName, humanWiki, capabilityContract, continueCheck, validationReport }) {
  const repo =
    capabilityContract?.project?.repo ??
    capabilityContract?.repo ??
    "obra/superpowers";
  const sourceUrl =
    capabilityContract?.project?.source_url ??
    capabilityContract?.source_url ??
    "https://github.com/obra/superpowers";
  const pageTitles = (humanWiki.pages ?? []).map((page) => page.title);
  const continueAction = continueCheck?.decision?.action ?? "sandbox_trial";
  const continueLabel = continueCheck?.decision?.label ?? "先做流程沙盒试用";
  const validationOk = validationReport?.ok === true ? "validation_report: ok=true" : "validation_report: unknown";

  const rawScenes = [
    {
      id: "opening",
      eyebrow: "Human Wiki → Video",
      title: "一个 coding agent 为什么需要 Superpowers？",
      body: "很多失败不是因为模型不会写代码，而是因为它太早开始写代码。",
      callout: "先理解，再动手",
      visual: ["问题", "需求不清", "直接改代码", "返工"],
      narration:
        "很多 coding agent 的失败，不是写不出代码，而是太早开始写代码。用户说一句我要做个功能，代理马上打开文件、开始修改，最后才发现目标、边界和验收标准都没有对齐。Superpowers 想解决的，就是这个开发前半段失控的问题。",
    },
    {
      id: "what-is",
      eyebrow: projectName,
      title: "Superpowers 是什么？",
      body: "Human Wiki 把它定义为一套面向 coding agents 的完整软件开发方法论。",
      callout: repo,
      visual: ["methodology", "skills", "initial instructions", "coding agents"],
      narration:
        `Doramagic 的 Human Wiki 对 ${projectName} 的核心描述是：它是一套完整的软件开发生命周期方法论，为 coding agents 提供可组合的技能库和初始指令。它不是单个提示词，也不是某个模型的包装，而是一套让代理从需求分析走到代码实现的工作方式。`,
    },
    {
      id: "not-a-summary",
      eyebrow: "Doramagic Read",
      title: "这不是 repo 摘要，而是人能读懂的项目地图",
      body: "Human Wiki 把源码材料整理成首页、流程、技能、安装、架构、贡献六个页面。",
      callout: "6 Wiki Pages",
      visual: pageTitles,
      narration:
        "这份 Human Wiki 的价值，不是把 README 重新说一遍。它把 Superpowers 拆成人能顺着读的六个页面：首页概述、基本工作流程、技能库、安装配置、架构设计，以及贡献开发指南。换句话说，它先帮用户回答：这个项目是什么，怎么工作，我该不该试。",
    },
    {
      id: "core-promise",
      eyebrow: "Core Promise",
      title: "核心变化：代理不再直接跳进代码",
      body: "Superpowers 要求代理先理解目标、讨论设计，再进入计划和执行。",
      callout: "design → plan → execute",
      visual: ["理解需求", "设计方案", "写计划", "执行实现"],
      narration:
        "Superpowers 的核心变化很明确：当代理察觉用户正在构建某个东西时，它不应该马上写代码，而是先退后一步，问清楚用户真正要实现什么。之后再进入设计、计划、执行。这个顺序看起来慢，但它减少的是后面的误改、返工和不可控变更。",
    },
    {
      id: "workflow-map",
      eyebrow: "Workflow",
      title: "Human Wiki 描述了一条五阶段工作流",
      body: "从头脑风暴到分支完成，Superpowers 试图把开发流程显式化。",
      callout: "5 stages",
      visual: ["Brainstorm", "Worktree", "Plan", "Subagent / Execute", "TDD Finish"],
      narration:
        "在工作流页面里，Human Wiki 总结出一条五阶段路径。第一，和用户做 brainstorming，把意图说清楚。第二，为任务准备隔离的 git worktree。第三，写出执行计划。第四，根据任务复杂度选择 subagent-driven development，或者直接执行计划。第五，用测试驱动和收尾检查完成分支。",
    },
    {
      id: "stage-one",
      eyebrow: "Stage 1",
      title: "第一阶段：先把需求变成可讨论的设计",
      body: "这一步的目标不是产出代码，而是降低误解。",
      callout: "brainstorming",
      visual: ["用户目标", "问题澄清", "约束", "验收标准"],
      narration:
        "第一阶段最重要。Superpowers 把 brainstorming 放在前面，意味着代理要先提出问题、澄清目标、识别约束和验收标准。对普通用户来说，这比技术细节更重要。因为很多项目失败，不是因为少了某个库，而是因为一开始就没有定义清楚什么叫完成。",
    },
    {
      id: "stage-two",
      eyebrow: "Stage 2",
      title: "第二阶段：用 worktree 把风险隔离开",
      body: "把探索和主分支隔离，避免一次代理操作污染整个工作区。",
      callout: "git worktree",
      visual: ["main branch", "task branch", "safe diff", "rollback"],
      narration:
        "第二阶段是 git worktree。它的意义不是炫技，而是把代理的改动隔离出来。一个任务一个工作区，主分支保持干净，失败了可以丢掉，成功了再合并。对 AI 编程尤其关键，因为代理一次会改很多文件，隔离就是最基本的安全带。",
    },
    {
      id: "stage-three",
      eyebrow: "Stage 3",
      title: "第三阶段：先写计划，再写代码",
      body: "计划让用户、代理和后续 reviewer 拥有共同上下文。",
      callout: "writing plans",
      visual: ["scope", "files", "tests", "risks"],
      narration:
        "第三阶段是 writing plans。这里的计划不是形式主义，而是把范围、受影响文件、测试方式和风险讲清楚。对 coding agent 来说，计划是行动边界；对用户来说，计划是可检查的承诺；对 reviewer 来说，计划提供了判断改动是否跑偏的上下文。",
    },
    {
      id: "stage-four",
      eyebrow: "Stage 4",
      title: "第四阶段：选择执行方式",
      body: "复杂任务可拆给子代理，简单任务直接按计划执行。",
      callout: "subagent or execute",
      visual: ["拆任务", "并行探索", "实现", "整合"],
      narration:
        "第四阶段是执行。Human Wiki 提到两种路径：复杂任务可以采用 subagent-driven development，把探索、实现、验证拆开；简单任务则直接 executing plans。重点不是一定要多代理，而是让代理根据任务复杂度选择合适的执行方式。",
    },
    {
      id: "stage-five",
      eyebrow: "Stage 5",
      title: "第五阶段：用 TDD 和收尾动作完成分支",
      body: "代码写完不等于任务完成，测试和收尾检查必须进入流程。",
      callout: "TDD finish branch",
      visual: ["red", "green", "refactor", "finish"],
      narration:
        "第五阶段是用 TDD 和 finish branch 收尾。也就是说，代码不是写完就结束。它需要测试驱动的反馈，需要验证命令，需要整理分支状态。这个设计会迫使代理把结果变成可检查的工程产物，而不是只在聊天里说已经完成。",
    },
    {
      id: "skills",
      eyebrow: "Skill Library",
      title: "技能库是 Superpowers 的执行肌肉",
      body: "Human Wiki 说技能以可组合方式组织，供不同宿主的 coding agent 调用。",
      callout: "composable skills",
      visual: ["TDD", "planning", "review", "debugging", "shipping"],
      narration:
        "除了流程，Superpowers 的另一部分是技能库。Human Wiki 把它描述成一组可组合技能：每个技能沉淀某种技术、模式、参考或操作方法。代理遇到测试、计划、review、调试、发布这些场景时，不需要每次重新发明流程，而是调用相应技能。",
    },
    {
      id: "principles",
      eyebrow: "Principles",
      title: "TDD、YAGNI、DRY 是它反复强调的工程约束",
      body: "这些原则把代理从“多写代码”拉回“写必要且可验证的代码”。",
      callout: "TDD / YAGNI / DRY",
      visual: ["测试驱动", "不过度设计", "减少重复", "可维护"],
      narration:
        "Wiki 里反复出现三个原则：TDD，YAGNI，DRY。TDD 要求先用测试建立反馈；YAGNI 提醒代理不要过度设计；DRY 要求减少重复。这些原则共同限制了 AI 编程最常见的问题：为了显得聪明而写太多、改太散、验证太少。",
    },
    {
      id: "hosts",
      eyebrow: "Host Support",
      title: "它面向多个 coding-agent 宿主",
      body: "Human Wiki 提到 Claude Code、Codex、Cursor、Gemini CLI 等宿主入口。",
      callout: "cross-host idea",
      visual: ["Claude Code", "Codex", "Cursor", "Gemini CLI", "OpenCode"],
      narration:
        "安装与配置页面强调了一个重要方向：Superpowers 不是只为一个宿主存在。Human Wiki 提到 Claude Code、Codex CLI 和 App、Cursor、Gemini CLI、OpenCode、GitHub Copilot CLI 等入口。不同宿主的接入方式不同，但目标一致：让同一套开发方法论能被不同代理消费。",
    },
    {
      id: "architecture",
      eyebrow: "Architecture",
      title: "文档把 brainstorming、spec、plan、code、review 连起来",
      body: "这让项目更像一套开发操作系统，而不是孤立技能合集。",
      callout: "docs as system",
      visual: ["brainstorming", "spec", "plan", "code", "review"],
      narration:
        "架构与设计文档页把几个动作连成一条链：brainstorming、spec、plan、code、review。这个连接很关键。单独的技能只解决一个点，链路化之后，它开始像一套开发操作系统：先建立意图，再约束行动，然后用 review 和测试反馈闭环。",
    },
    {
      id: "contribution",
      eyebrow: "Contribution",
      title: "贡献指南说明它也在规范人类开发者",
      body: "Human Wiki 的贡献页强调结构化开发流程和贡献工作流。",
      callout: "human + agent",
      visual: ["contribute", "test", "review", "iterate"],
      narration:
        "贡献与开发指南也值得注意。它说明 Superpowers 不只是给代理看的，还是在规范人类开发者怎样扩展这套系统。好的 agent 能力不是一次性 prompt，而是人和代理共同维护的知识资产：能更新、能 review、能被下一次任务复用。",
    },
    {
      id: "doramagic-reading",
      eyebrow: "Doramagic Lens",
      title: "Doramagic 如何判断它？",
      body: "Human Wiki 保留阅读结构，但事实权威仍要回到 Claim Graph 和质量门禁。",
      callout: "source-backed boundary",
      visual: ["Human Wiki", "Claim Graph", "Continue Check", "Quality Gate"],
      narration:
        "站在 Doramagic 的角度，这个视频不能只讲好听的部分。Human Wiki 是人类阅读结构，不等于事实权威本身。真正的边界要结合 Claim Graph、validation report、Host Consumption Report 和 Continue Check。也就是说，视频介绍项目，但不把介绍冒充验证。",
    },
    {
      id: "gate",
      eyebrow: "Risk Gate",
      title: `${continueLabel}`,
      body: `Continue Check 的当前动作是 ${continueAction}。`,
      callout: validationOk,
      visual: ["不要直接装主力环境", "先用临时宿主", "观察改动范围", "再决定迁移"],
      narration:
        `这份项目包给出的 Continue Check 很克制：建议先做流程沙盒试用。原因是 Superpowers 会改变宿主 AI 的开发流程和规则，所以不应该一上来装进主力 Claude、Cursor 或 Codex。更稳的方式，是先在临时宿主或隔离目录里验证它是否适合你的任务。`,
    },
    {
      id: "who",
      eyebrow: "Who Should Try",
      title: "谁最适合先试 Superpowers？",
      body: "经常让 AI 改代码、但受困于跑偏、返工和缺少验收的人。",
      callout: "best first user",
      visual: ["AI builder", "solo founder", "coding-agent user", "team lead"],
      narration:
        "最适合先试的人，是已经频繁使用 AI 写代码，但遇到三个问题的人：代理总是太快动手，改动范围经常失控，最后很难判断任务是否真的完成。Superpowers 的价值，不是让代理更会聊天，而是让它更像一个按工程纪律工作的开发伙伴。",
    },
    {
      id: "closing",
      eyebrow: "Takeaway",
      title: "一句话总结",
      body: "Superpowers 把 coding agent 从“会写代码”推向“按流程交付”。",
      callout: sourceUrl,
      visual: ["先读 Wiki", "沙盒试用", "验证流程", "再迁移"],
      narration:
        "所以，一句话总结：Superpowers 不是在教 AI 写更多代码，而是在教 AI 先理解、再计划、再测试、再交付。Doramagic 这次把 Human Wiki 转成视频，是为了验证一件事：一个开源项目的知识资产，能不能变成普通用户看得懂、听得完、并且知道下一步怎么试的介绍视频。对 Superpowers，下一步不是盲装，而是沙盒试用。",
    },
  ];

  return assignSceneTimings(rawScenes, TARGET_DURATION_SECONDS);
}

function metaJson(slug, projectName) {
  return {
    id: slug,
    name: `${projectName} Human Wiki Intro Video`,
    createdAt: new Date().toISOString(),
    doramagicSource: "v-4/video-production",
  };
}

function renderTimelineItems(items, className, trackStart, bodyRenderer) {
  return items
    .map(
      (item, index) => `
      <div
        id="${escapeHtml(item.id)}"
        class="clip ${className}"
        data-start="${formatSeconds(item.start)}"
        data-duration="${formatSeconds(item.duration)}"
        data-track-index="${trackStart + index}"
      >${bodyRenderer(item, index)}</div>`,
    )
    .join("\n");
}

function renderVisualItems(items) {
  return items
    .slice(0, 6)
    .map((item, index) => `<span class="visual-token token-${index + 1}">${escapeHtml(item)}</span>`)
    .join("");
}

function indexHtml({ projectName, slug, scenes, captions }) {
  const sceneHtml = renderTimelineItems(scenes, "scene", 1, (scene, index) => {
    const visualItems = renderVisualItems(scene.visual ?? []);
    return `
        <div class="scene-layout">
          <div class="copy-block">
            <div class="eyebrow">${escapeHtml(scene.eyebrow)}</div>
            <h1>${escapeHtml(scene.title)}</h1>
            <p>${escapeHtml(scene.body)}</p>
          </div>
          <div class="evidence-panel">
            <div class="panel-head">
              <span>${String(index + 1).padStart(2, "0")}</span>
              <strong>${escapeHtml(scene.callout)}</strong>
            </div>
            <div class="token-cloud">${visualItems}</div>
          </div>
        </div>`;
  });
  const captionHtml = renderTimelineItems(captions, "caption", 200, (caption) =>
    escapeHtml(caption.text),
  );
  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=1920, height=1080" />
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script>
    <style>
      * {
        box-sizing: border-box;
        margin: 0;
        padding: 0;
      }

      html,
      body {
        width: 1920px;
        height: 1080px;
        overflow: hidden;
        background: #111416;
        color: #fffaf0;
        font-family:
          "Noto Sans JP", "Noto Sans Japanese", Inter, ui-sans-serif, system-ui, -apple-system,
          BlinkMacSystemFont, "Segoe UI", sans-serif;
      }

      #root {
        position: relative;
        width: 1920px;
        height: 1080px;
        overflow: hidden;
        background:
          linear-gradient(120deg, rgba(83, 170, 255, 0.14), transparent 36%),
          linear-gradient(300deg, rgba(255, 181, 85, 0.16), transparent 38%),
          #111416;
      }

      .grid {
        position: absolute;
        inset: 0;
        background-image:
          linear-gradient(rgba(255, 250, 240, 0.055) 1px, transparent 1px),
          linear-gradient(90deg, rgba(255, 250, 240, 0.055) 1px, transparent 1px);
        background-size: 80px 80px;
        mask-image: linear-gradient(to bottom, rgba(0, 0, 0, 0.8), rgba(0, 0, 0, 0.18));
      }

      .brand-rail {
        position: absolute;
        z-index: 20;
        left: 70px;
        right: 70px;
        top: 52px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        color: rgba(255, 250, 240, 0.7);
        font-size: 25px;
        font-weight: 680;
      }

      .brand {
        color: #91e4ba;
      }

      .project {
        color: #ffd18a;
      }

      .scene {
        position: absolute;
        inset: 0;
        opacity: 0;
        padding: 145px 92px 170px;
      }

      .scene-layout {
        display: grid;
        grid-template-columns: minmax(0, 1.08fr) 610px;
        align-items: center;
        gap: 76px;
        width: 100%;
        height: 100%;
      }

      .copy-block {
        max-width: 1060px;
      }

      .eyebrow {
        margin-bottom: 24px;
        color: #91e4ba;
        font-size: 31px;
        font-weight: 760;
        text-transform: uppercase;
      }

      h1 {
        max-width: 1060px;
        font-size: 84px;
        line-height: 1.05;
        font-weight: 760;
        letter-spacing: 0;
      }

      p {
        max-width: 940px;
        margin-top: 30px;
        color: rgba(255, 250, 240, 0.8);
        font-size: 35px;
        line-height: 1.42;
      }

      .evidence-panel {
        min-height: 520px;
        border: 1px solid rgba(255, 250, 240, 0.18);
        background: rgba(20, 25, 27, 0.88);
        padding: 34px;
        box-shadow: 0 26px 80px rgba(0, 0, 0, 0.36);
      }

      .panel-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 24px;
        min-height: 86px;
        border-bottom: 1px solid rgba(255, 250, 240, 0.16);
        padding-bottom: 24px;
        color: rgba(255, 250, 240, 0.68);
        font-size: 25px;
      }

      .panel-head strong {
        max-width: 430px;
        color: #fffaf0;
        font-size: 26px;
        line-height: 1.28;
        text-align: right;
        overflow-wrap: anywhere;
        word-break: break-word;
      }

      .token-cloud {
        display: grid;
        grid-template-columns: 1fr;
        gap: 17px;
        margin-top: 34px;
      }

      .visual-token {
        display: block;
        min-height: 54px;
        border-left: 5px solid #91e4ba;
        background: rgba(255, 250, 240, 0.07);
        padding: 14px 20px;
        color: #fffaf0;
        font-size: 27px;
        font-weight: 680;
        line-height: 1.15;
      }

      .token-2,
      .token-5 {
        border-left-color: #7fb5ff;
      }

      .token-3,
      .token-6 {
        border-left-color: #ffd18a;
      }

      .token-4 {
        border-left-color: #ff8a7a;
      }

      .caption {
        position: absolute;
        z-index: 30;
        left: 210px;
        right: 210px;
        bottom: 52px;
        opacity: 0;
        min-height: 82px;
        border-top: 1px solid rgba(255, 250, 240, 0.24);
        background: rgba(8, 10, 11, 0.78);
        padding: 18px 28px 20px;
        color: #fffaf0;
        font-size: 38px;
        font-weight: 680;
        line-height: 1.2;
        text-align: center;
        text-wrap: balance;
      }

      .footer {
        position: absolute;
        z-index: 20;
        left: 72px;
        bottom: 58px;
        color: rgba(255, 250, 240, 0.52);
        font-size: 21px;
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
        <span><span class="brand">Doramagic v-4</span> · Human Wiki Video</span>
        <span class="project">${escapeHtml(projectName)}</span>
      </div>

${sceneHtml}

${captionHtml}

      <div class="footer">source-backed · sandbox-first · generated from Human Wiki</div>
    </div>
    <script>
      window.__timelines = window.__timelines || {};
      const scenes = ${escapeJsonForScript(scenes)};
      const captions = ${escapeJsonForScript(captions)};
      const tl = gsap.timeline({ paused: true });

      for (const scene of scenes) {
        const selector = "#" + scene.id;
        const start = Number(scene.start);
        const duration = Number(scene.duration);
        tl.set(selector, { opacity: 1 }, start);
        tl.fromTo(
          selector + " .copy-block",
          { opacity: 0, y: 36 },
          { opacity: 1, y: 0, duration: 0.42, ease: "power2.out" },
          start + 0.08,
        );
        tl.fromTo(
          selector + " .evidence-panel",
          { opacity: 0, x: 44 },
          { opacity: 1, x: 0, duration: 0.46, ease: "power2.out" },
          start + 0.18,
        );
        tl.fromTo(
          selector + " .visual-token",
          { opacity: 0, x: 20 },
          { opacity: 1, x: 0, duration: 0.24, stagger: 0.06, ease: "power2.out" },
          start + 0.52,
        );
        tl.to(selector, { opacity: 0, duration: 0.32, ease: "power1.in" }, start + duration - 0.36);
      }

      for (const caption of captions) {
        const selector = "#" + caption.id;
        const start = Number(caption.start);
        const duration = Number(caption.duration);
        tl.set(selector, { opacity: 1 }, start);
        tl.fromTo(
          selector,
          { opacity: 0, y: 14 },
          { opacity: 1, y: 0, duration: 0.16, ease: "power1.out" },
          start,
        );
        tl.to(selector, { opacity: 0, duration: 0.12, ease: "power1.in" }, start + duration - 0.12);
      }

      window.__timelines["main"] = tl;
    </script>
  </body>
</html>
`;
}

const args = parseArgs(process.argv.slice(2));
if (!args.project || !args.out) {
  console.error(
    "Usage: create-human-wiki-video.mjs --project <project-slug> --out <output-dir> [--force]",
  );
  process.exit(2);
}

const scriptDir = dirname(fileURLToPath(import.meta.url));
const videoRoot = resolve(scriptDir, "..");
const v4Root = resolve(videoRoot, "..");
const sourceRoot = resolve(v4Root, "artifacts", "ai-context-pack", args.project);
const outDir = resolve(videoRoot, args.out);
const slug = `${args.project}-human-wiki-5min`;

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
const scenes = buildScenes({
  projectName,
  humanWiki,
  capabilityContract,
  continueCheck,
  validationReport,
});
const captions = buildCaptions(scenes);
const narration = scenes.map((scene) => normalizeText(scene.narration)).join("\n\n") + "\n";

ensureGeneratedOutput(outDir, Boolean(args.force));
mkdirSync(outDir, { recursive: true });
mkdirSync(resolve(outDir, "assets"), { recursive: true });
mkdirSync(resolve(outDir, "compositions"), { recursive: true });
mkdirSync(resolve(outDir, "narration"), { recursive: true });
mkdirSync(resolve(outDir, "renders"), { recursive: true });
mkdirSync(resolve(outDir, "snapshots"), { recursive: true });
mkdirSync(resolve(outDir, "subtitles"), { recursive: true });
mkdirSync(resolve(outDir, "voiceover"), { recursive: true });

writeFileSync(resolve(outDir, GENERATED_MARKER), "generated by Doramagic video production\n");
writeFileSync(resolve(outDir, "package.json"), JSON.stringify(packageJson(slug), null, 2) + "\n");
writeFileSync(resolve(outDir, "hyperframes.json"), JSON.stringify(hyperframesConfig(), null, 2) + "\n");
writeFileSync(resolve(outDir, "meta.json"), JSON.stringify(metaJson(slug, projectName), null, 2) + "\n");
writeFileSync(resolve(outDir, "AGENTS.md"), agentsMd());
writeFileSync(resolve(outDir, "README.md"), projectReadme(projectName, slug));
writeFileSync(
  resolve(outDir, "VIDEO_BRIEF.md"),
  videoBriefMarkdown({ projectName, slug, humanWiki, continueCheck, validationReport, scenes }),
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
      captions,
    }),
    null,
    2,
  ) + "\n",
);
writeFileSync(resolve(outDir, "narration", "narration.txt"), narration);
writeFileSync(resolve(outDir, "subtitles", "subtitles.srt"), renderSrt(captions));
writeFileSync(resolve(outDir, "subtitles", "subtitles.vtt"), renderVtt(captions));
writeFileSync(resolve(outDir, "index.html"), indexHtml({ projectName, slug, scenes, captions }));

console.log(`Generated ${outDir}`);
console.log(`Scenes: ${scenes.length}`);
console.log(`Subtitles: ${captions.length}`);
