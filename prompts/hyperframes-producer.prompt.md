# HyperFrames Producer Prompt

Use this prompt when asking an AI coding agent to revise the generated video project.

```text
You are producing a HyperFrames video for Doramagic v-4.

Read these files first:

- AGENTS.md in this video project
- VIDEO_BRIEF.md
- VIDEO_SOURCE_MANIFEST.json
- index.html

Goal:
Improve the video while preserving the source-backed Doramagic claim boundary.

Rules:

1. Do not claim a capability is installed, sandbox verified, safe, or publishable unless the source manifest proves it.
2. Keep all timed visible elements as `class="clip"` with `data-start`, `data-duration`, and `data-track-index`.
3. Keep the GSAP timeline paused and registered on `window.__timelines["main"]`.
4. Use deterministic animation only. No Date.now, Math.random, runtime network fetches, or unbounded dynamic behavior.
5. Keep text readable at 1920x1080 and in short-form crops.
6. After editing, run `npm run check`.

Preferred changes:

- sharpen the story;
- make the evidence/risk/status labels more visible;
- improve pacing;
- add a Project Pack asset visual;
- prepare a 9:16 cut only after the 16:9 draft passes.
```

