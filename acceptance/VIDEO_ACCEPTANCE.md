# Video Acceptance Gate

Use this gate before calling any Doramagic v-4 video draft ready.

## Required Checks

- The video has a single clear user-facing point.
- Every product claim is grounded in a listed source file or Project Pack artifact.
- The storyboard does not call Doramagic a generic AI tools directory, prompt library, MCP marketplace, or finished public marketplace.
- The video makes the pre-install trial / risk-check boundary visible.
- If a Project Pack is `needs_sandbox_validation`, `needs_review`, or `blocked`, that state is visible in the script or visuals.
- The generated HyperFrames project passes `npm run check`.
- Final render uses either local FFmpeg or Docker render.
- Feedback from viewers has a place to be recorded before the next iteration.

## Blockers

- Unsupported claim about install, safety, sandbox verification, or public publishability.
- Raw social dumps, secrets, or API keys copied into the video project.
- A marketing-only script that does not show a Prompt Preview, Human Manual, AI Context Pack, Risk Card, or other portable asset.
- A HyperFrames project that cannot be linted or inspected.

## Visual Standard

Prefer:

- real Project Pack artifact names;
- visible evidence/risk/status labels;
- concise text that can be read in a 20-second cut;
- restrained UI motion that supports understanding.

Avoid:

- fake dashboards as proof;
- decorative visuals with no evidence role;
- vague claims like "AI superpowers" without saying what asset the user can carry away.

