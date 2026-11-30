# Image assets and imagegen

## Verified capability

Codex has a built-in **`imagegen`** skill at
`~/.codex/skills/.system/imagegen/SKILL.md`.

- Preferred path: built-in `image_gen` tool (no `OPENAI_API_KEY`).
- Fallback: `scripts/image_gen.py` CLI, only when explicitly requested and
  `OPENAI_API_KEY` is configured.
- The skill itself says **not** to use it for SVG/vector icons, established icon
  systems, or visuals better built in HTML/CSS/canvas.

References:

- [OpenAI imagegen skill description](https://skillhub.360.com/skills/openai/skills/imagegen)
- [imagegen reference](https://raw.githubusercontent.com/simota/image-skills/refs/heads/main/skills/image-generate/reference/codex-imagen.md)

## Does the workbench need image generation?

**No for the core UI.** The workbench is a dashboard/kanban:

- UI primitives, empty states, charts: HTML/CSS/SVG.
- Project icons and plugin icon: SVG/PNG drawn or exported, not generated bitmap.
- Aesthetic candidates: HTML/CSS prototypes, not images.
- Kanban/cards/tables: code-native.

Optional, non-blocking uses:

- A raster hero or detail-page preview for the DSH plugin listing.
- Mood/reference images for the three aesthetic directions, kept under
  `docs/aesthetic/assets/` and marked as reference, not production UI.
- A marketing/promo image later.

If used, generate with Codex imagegen, then copy the selected file into
`docs/aesthetic/assets/` (or the plugin’s `docs/` folder) with a versioned name.
Do not overwrite existing assets without an explicit request.

## Policy

- Generated images are reference/marketing assets unless a UI decision explicitly
  adopts one.
- Keep prompts and source references in `docs/aesthetic/assets/PROMPTS.md`.
- Do not generate images that imitate a living person or a third-party brand.
- Icons must remain editable SVG whenever possible.
