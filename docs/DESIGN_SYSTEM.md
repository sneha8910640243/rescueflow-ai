# RescueFlow AI — Design System Specification

> Code-first design specification following Figma component, variant, token, and responsive auto-layout principles.  
> *(Note: No external `.fig` file is claimed; this specification is implemented directly via CSS variables and React components.)*

---

## 1. Visual Identity & Creative Direction

**Archetype:** Precision dark-mode logistics intelligence meets restrained editorial clarity (inspired by the craft of Linear, Vercel, Stripe, and editorial SaaS landing design — distinct identity for **RescueFlow AI**).

- **Dark theme (Primary Default):** Deep slate-navy command canvas (`#0B1017`), elevated carbon cards (`#151D27`), crisp steel hairline borders (`#26313E`), high-visibility acid-lime operational signal (`#B8F77C`).
- **Light theme:** Cool architectural off-white canvas (`#F5F7FA`), crisp white cards (`#FFFFFF`), neutral slate borders (`#E2E8F0`), botanical forest green (`#397949`) for strong WCAG AA contrast on light surfaces.
- **Data & Identity Pairing:** `Inter` (UI & display) + `JetBrains Mono` (AWBs, idempotency keys, timestamps, financial & accuracy figures with `tabular-nums`).

---

## 2. Semantic Color Tokens (`src/app/globals.css`)

| Token | Dark Mode (Primary) | Light Mode | Usage |
|---|---|---|---|
| `--rf-bg` | `#0B1017` | `#F5F7FA` | Page canvas |
| `--rf-surface` | `#151D27` | `#FFFFFF` | Cards, panels, modals, table rows |
| `--rf-surface-elevated` | `#1B2532` | `#F8FAFC` | Hover rows, inset containers, chat input |
| `--rf-border` | `#26313E` | `#E2E8F0` | Hairlines, dividers, card outlines |
| `--rf-accent` | `#B8F77C` | `#397949` | Primary CTAs, active nav, live indicators, charts |
| `--rf-accent-fg` | `#0B1017` | `#FFFFFF` | Text on primary accent button |
| `--rf-accent-soft` | `rgba(184, 247, 124, 0.12)` | `rgba(57, 121, 73, 0.10)` | Active pills, subtle focus wash |
| `--rf-text` | `#F1F5F9` | `#111827` | Headings, primary copy, KPI values |
| `--rf-text-muted` | `#94A3B8` | `#64748B` | Secondary labels, captions, timestamps |
| `--rf-success` | `#4ADE80` | `#15803D` | Verified TMS writes, `RESOLVED`, pass states |
| `--rf-warning` | `#FBBF24` | `#B45309` | Human takeover, `AMBIGUOUS`, in-flight |
| `--rf-danger` | `#FB7185` | `#BE123C` | `OPTED_OUT`, `ACTION_FAILED`, validation errors |
| `--rf-info` | `#38BDF8` | `#0369A1` | `AWAITING_CONFIRMATION`, language badges |

---

## 3. Typography Scale & 8-Point Spacing System

| Role | Size / Line Height | Weight | Tracking | Font |
|---|---|---|---|---|
| Landing Display | `56px / 1.05` (mobile `36px`) | 600 | `-0.035em` | Inter |
| Page Title (H1) | `28px / 1.2` | 600 | `-0.025em` | Inter |
| Section Title (H2) | `18px / 1.3` | 600 | `-0.015em` | Inter |
| Card Title (H3) | `14px / 1.4` | 600 | `-0.01em` | Inter |
| Body / Chat | `14px / 1.55` | 400 | `0` | Inter |
| Caption / Label | `12px / 1.4` | 500 | `0.01em` | Inter |
| Micro / Header | `11px / 1.3` | 600 | `0.06em` (uppercase) | Inter |
| KPI Figure | `28px–34px / 1.1` | 600 | `-0.025em` | Inter / JetBrains Mono (`tabular-nums`) |
| AWB / Keys / Code | `11px–12px / 1.45` | 500 | `0` | JetBrains Mono |

**Spacing Rhythm (8pt base):** `4px` (tight icon gap), `8px` (micro stack), `16px` (card gutter/compact pad), `24px` (standard panel pad/section gap), `32px` (page grid gap), `64px–96px` (landing section vertical rhythm).

**Radius Scale:** `6px` (inputs/chips), `10px` (buttons/inner cards), `14px` (primary cards), `18px` (hero showcase frames), `9999px` (status pills).

---

## 4. Responsive Frames & Auto-Layout Behaviour

| Frame | Width × Height | Grid & Navigation |
|---|---|---|
| **Desktop** | `1440 × 900` | Fixed collapsible sidebar (`248px` expanded / `72px` collapsed), sticky topbar (`56px`), 4-col KPI grid, 3-panel command centre (`280px` / `flex-1` / `360px`). |
| **Tablet** | `768 × 1024` | Drawer navigation, 2-col KPI grid, stacked command centre (chat full-width above tabbed/collapsible intelligence panel), horizontally scrollable data table. |
| **Mobile** | `390 × 844` | Compact topbar + slide-out drawer, 1-col KPI stack, full-width conversation view with quick drawer toggles for inbox & shipment intelligence. |

---

## 5. Component Inventory & Interaction States

- **Button Variants:** `primary` (accent `#B8F77C` / `#397949`), `secondary` (elevated surface + border), `outline`, `ghost`, `destructive`, `icon`. States: default, hover, focus-visible ring, active scale (`0.98`), disabled (`0.45` opacity), loading spinner.
- **Badge / Status Pill Variants:** `default`, `accent`, `emerald`, `amber`, `rose`, `blue`, `outline` — with optional live pulse dot for active connection / in-flight states.
- **Theme Switcher:** Segmented `Light` / `Dark` / `System` control backed by `next-themes` (`attribute="class"`, `defaultTheme="dark"`, `enableSystem`, `suppressHydrationWarning`).
- **Cards, Tooltips, Skeletons & Toasts:** Crisp 1px borders, subtle hover border lift, `sonner` toasts themed to match active mode, animated shimmer skeletons matching final content geometry.

---

## 6. Motion & Accessibility Guidelines

- **Ordinary transitions:** `150ms–250ms` cubic-bezier `[0.22, 1, 0.36, 1]`.
- **Page / chart reveals:** `250ms–450ms` subtle opacity + `y: 8px -> 0` entrance.
- **Landing route path choreography:** Continuous slow SVG stroke-dash animation explaining parcel flow (`Failed -> AI Chat -> Confirm -> TMS -> Recovered`).
- **Reduced Motion:** Wrapped in `<MotionConfig reducedMotion="user">` so users preferring reduced motion get instant, calm transitions.
- **Contrast & Keyboard:** All primary text ≥ 7:1 on both dark and light surfaces; focus-visible rings on all interactive buttons, links, inputs, and table rows; semantic labels & `aria-label` on icon-only controls.
