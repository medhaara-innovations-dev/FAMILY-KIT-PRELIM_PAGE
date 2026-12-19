# FamilyKit design rules

Version: 1.0  
Established: 2026-11-30

## Read before UI work

Read this file and [decision.md](decision.md) in full before every UI task and every new screen. If a file is missing, stop and ask the owner for its location. Apply the latest applicable decision first, then this file, then the existing approved screen.

Begin the first UI reply with this exact format, filling in the placeholders.

```text
Rules loaded: DESIGN_RULES v__ · decision.md up to D-___ · Screen: ___ · Reusing: ___ · New patterns: none / PROPOSAL
```

## Approved foundations

| Area | Rule | Source |
|---|---|---|
| Colour | Use the existing primary, hover, pressed, focus, ink, muted, lavender, and line tokens. Use the approved app gradient and established category colours where applicable. | [App tokens](../src/App.css), [app background](../src/AppScreenBackground.css), [design audit](03-UI-DESIGN-SYSTEM.md) |
| Typography | Use Poppins for headings and buttons and Mulish for body copy. Use the approved type scale of the applicable screen. Shared navigation labels use Poppins 12px/16px and semibold for the active item. | [Design audit](03-UI-DESIGN-SYSTEM.md), [responsive styles](../src/responsive.css) |
| Spacing, radius, and shadow | Reuse the existing approved tokens and the matching approved component or screen variant. | [App styles](../src/App.css), [design audit](03-UI-DESIGN-SYSTEM.md) |
| Headers and navigation | Use the shared glass header where the approved screen calls for it. Shared navigation switches from the bottom bar to the desktop sidebar at 1200px. | [Glass header](../src/components/GlassHeader.css), [design audit](03-UI-DESIGN-SYSTEM.md) |
| Icons | Reuse the approved SVGs for the action and state. Use existing brand assets for social icons. | [Reference icons](../src/components/ReferenceIcons.jsx), [design audit](03-UI-DESIGN-SYSTEM.md) |
| Motion | Reuse motion from the matching approved component or screen, including its reduced-motion behavior. | [App styles](../src/App.css), [responsive styles](../src/responsive.css) |
| Components | Build new screens from existing components in `components/ui/` and follow an approved layout. If a required component is unavailable there, submit a proposal. | [Decision log](decision.md) |

Use token references in changed UI code. Raw hex colours belong in the designated token source. Tailwind arbitrary values and look-alike replacements are prohibited. Preserve screens, components, and copy outside the requested scope.

## Copy

Use sentence case and full words. Keep established brand names and necessary official names. Do not use emoji. Follow the approved screen's terminology, number formatting, and date formatting. A project-wide banned-word list and universal number and date formats are pending owner confirmation. If an approved example does not resolve a copy choice, submit a proposal.

## Responsive delivery and verification

Work mobile first and deliver phone (390px) and laptop (1440px) layouts together. Before completion, check screenshots at 360px, 390px, and 1440px for horizontal scrolling, clipping, and overlap. Search changed UI files for raw hex colour literals and Tailwind arbitrary values. List changes as `file → section → what changed`. State any deviations or verification gaps explicitly.

## Proposals

When a rule or approved component does not cover the request, stop and wait for explicit approval.

```text
PROPOSAL (needs yes)
- Screen / area:
- What the rules don't cover:
- Option A:
- Option B:
- My recommendation (2 lines):
- Files that will change:
```

After approval, append a decision entry before implementing. The owner controls this rules file and edits to previous decision entries.
