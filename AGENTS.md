# Doramagic v-4 Video Production Agent

## Scope

This directory turns Doramagic v-4 evidence assets into HyperFrames video projects.

Use it for:

- launch narrative videos;
- Project Pack build walkthroughs;
- "Before You Install" risk-check videos;
- short-form cuts derived from a validated long-video storyboard;
- reusable prompts, briefs, and acceptance criteria for video production.

Do not use this directory to redefine the Discovery Agent runtime, Project Pack schema, or Doramagic product positioning.

## Production Contract

Every video must be grounded in inspectable Doramagic assets:

1. Project Pack bundle when the video discusses a specific capability pack:
   - `PROJECT_PACK.json`
   - `PROMPT_PREVIEW.md`
   - `HUMAN_MANUAL.md`
   - `AI_CONTEXT_PACK.md`
   - `BOUNDARY_RISK_CARD.md`
2. Market or launch narrative docs when the video discusses Doramagic itself.
3. User-provided brief when there is a new campaign, audience, or channel target.

If a claim is not present in those inputs, either remove it or label it as a hypothesis.

## Non-Negotiable Boundaries

- Do not claim a project is installed, sandbox verified, publishable, or safe unless the source `quality_gate` says so.
- Do not hide `needs_sandbox_validation`, `needs_review`, `blocked`, or risk-card findings.
- Do not turn "can generate a video" into "Doramagic has an autonomous marketing agent." This is a production workflow until feedback is recorded and used for the next iteration.
- Do not use fake product screenshots as proof. Use screenshots only as visual illustration unless they are from a real local or public Doramagic surface.
- Do not hard-code a model brand into the workflow. Agent prompts may mention compatible hosts, but the production process must stay host-portable.

## Required Output

For each video project, produce a folder under:

```text
v-4/artifacts/video-production/<video-slug>/
```

The folder must contain:

- `index.html` HyperFrames composition;
- `package.json` with preview, check, and render commands;
- `VIDEO_BRIEF.md`;
- `VIDEO_SOURCE_MANIFEST.json`;
- `hyperframes.json`;
- `meta.json`;
- `renders/` for generated videos;
- `snapshots/` for visual checks.

## Validation

Before saying a video is ready:

```sh
cd v-4/video-production
npm run doctor
npm run build:launch
cd ../artifacts/video-production/doramagic-v4-launch
npm run check
```

For final MP4 output, prefer Docker rendering on this machine unless local FFmpeg is installed:

```sh
npm run render:docker
```

If rendering cannot run, state the concrete missing dependency and leave the HyperFrames project ready for preview/render.

## Feedback Loop

After publishing or showing a draft, record viewer feedback under:

```text
v-4/video-production/feedback/video-feedback.jsonl
```

The next brief should explicitly say which feedback was accepted, rejected, or needs evidence.

