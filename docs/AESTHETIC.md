# Aesthetic directions (Phase 0 draft)

Astra (Codex `gpt-6.2-astra`) will expand this into a full interaction spec and
HTML/CSS prototypes. This draft records the three directions and the current
recommendation.

## A — Compact dsh-kanban skeleton + Vibe Kanban card density (recommended)

- Keep the proven DSH slot layout, theme tokens, drag behavior, and the compact
  three/four-column board from `dsh-kanban`.
- Borrow Vibe Kanban’s card information density: status, assignee/agent, model,
  token/cost, last activity, attention badges, session link.
- Project tabs across the top; a project header with lifecycle, main-agent status,
  capacity, and digest button.
- Lowest implementation risk; best theme consistency; fits the “workbench” rather
  than “enterprise PM” feel.

## B — Plane-like project workspace

- Formal project sidebar, work-item table, cycles/modules vocabulary, denser
  property editing.
- More “PM tool” look; heavier components, more layout work, more distance from
  DSH’s existing visual language.
- Good reference for project filtering, saved views, and bulk actions.

## C — Vibe Kanban agent-run centric

- Cards emphasize runs, sessions, review states, and agent activity; a run panel
  is a first-class surface.
- Strong for debugging multi-agent work; busier than needed for a daily progress
  dashboard.
- Good reference for run/session presentation and review affordances.

## Recommendation

**A.** Reuse the DSH-native skeleton, add Vibe Kanban’s card density and run links,
and keep Plane/Vibe Kanban patterns as references rather than production code.
B and C are kept as prototypes/reference under `docs/aesthetic/`.

## Deliverables

- `docs/aesthetic/a-compact/` — recommended prototype (HTML/CSS).
- `docs/aesthetic/b-plane/` — reference prototype.
- `docs/aesthetic/c-vibe/` — reference prototype.
- `docs/aesthetic/README.md` — screenshots, rationale, and decisions.

Image generation is not required for these; HTML/CSS/SVG is the native format.
Optional hero/detail images follow `docs/IMAGE_ASSETS.md`.
