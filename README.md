<!-- capricorn:top (written by capricorn-lab/scripts/sync-docs.mjs) -->
# SoulCap

**A quiet place to steady yourself.** Quiet tools to steady yourself. Not therapy.

![A glowing paper lamp](docs/assets/pitch/object.webp)

**Version:** 8.5.2 · [Open SoulCap](https://shamikhahmed.github.io/SoulCap/) · [Presentation](https://shamikhahmed.github.io/SoulCap/pitch.html) · [Example days](https://shamikhahmed.github.io/apps/soulcap/)

<p><img src="docs/assets/pitch/1.webp" alt="Start with what you feel." width="200"> <img src="docs/assets/pitch/2.webp" alt="Start with what you feel." width="200"> <img src="docs/assets/pitch/3.webp" alt="Breathe with it." width="200"> <img src="docs/assets/pitch/4.webp" alt="Write it down. Nobody reads it." width="200"></p>

Pictures show made-up sample data.

SoulCap offers self-help tools. It isn't therapy, medical advice, a diagnosis or a crisis service.

<!-- /capricorn:top -->

## Example stories

Illustrative day-in-the-life stories (fictional personas) with screenshots and captions:

- App stories: https://shamikhahmed.github.io/apps/soulcap/
- All Cap stories: https://shamikhahmed.github.io/stories/


## What ships in this working tree

| Surface | URL / path | Reality |
|---|---|---|
| **PWA** | [shamikhahmed.github.io/SoulCap](https://shamikhahmed.github.io/SoulCap/) · `docs/` | The product (schema **v14**). Quiet Depth identity. Five tabs, Guided Path, Settings + About & Legal, Personal Manual, Thought Parking, optional detailed check-ins, inspectable local patterns, self-concept reflection, habit-loop / urge surfing, therapist-informed frameworks, techniques, offline library, book-style journal, Constellation, Roman Urdu chrome preview, number-free Help, optional app lock. **Zero third-party network calls — localStorage only.** Privacy: [`docs/privacy.html`](docs/privacy.html). |
| Nest API | `backend/` | **Lab only** (P-SOUL-2). Full module source (LMM, safety gate). Builds clean, **not deployed**; excluded from GitHub Pages (`docs/` only) and from Tier 1 product scoring. PWA does not call it. |
| Expo | `mobile/` | **Lab only** (P-SOUL-2). Thin client source. Excluded from Pages and from Tier 1 scoring. |
| **Screen gallery** | [`qa/tools/screen-gallery.html`](qa/tools/screen-gallery.html) · `docs/screenshots/gallery/` | Local viewer only (not Pages). `npm run gallery` → `npm run gallery:view`. |

Demo walkthrough → `?demo=1`.

Help is number-free and country-agnostic (owner decision): it guides you to someone you trust and to your local emergency services as a category — no crisis phone numbers, no country picker. SoulCap isn’t a crisis service and can’t contact anyone for you (see [`SAFETY.md`](SAFETY.md)).

---

## Personalisation honesty

Deterministic check-ins, direct needs, Calm context filters, and local history fit suggestions.
Pattern cards need repeated evidence, show confidence, and can be corrected or hidden. Self-concept
mask effort is the user's rating, never the app's. No chat surface, no live LLM.

---

## Architecture

```
SoulCap/
├── docs/             # ← live product (GitHub Pages)
│   └── screenshots/gallery/   # Playwright screen gallery assets
├── qa/tools/screen-gallery.html  # local viewer (pack + variant filters)
├── backend/          # NestJS source lab (not production; Tier 1 excluded)
├── mobile/           # Expo source lab (Tier 1 excluded)
├── e2e/              # Playwright (verify gates deploy; gallery opt-in)
├── ARCHITECTURE.md · DATA_MODEL.md · PRIVACY.md
├── ACCESSIBILITY.md · EVALUATION.md · SAFETY.md
├── CLINICAL.md · FEATURES.md
└── VERSION.json
```

---

## Local PWA

```bash
npm run dev
# open http://localhost:8788/?demo=1

npm run gallery          # regenerate screenshots (CAPTURE_GALLERY=1)
npm run gallery:view     # http://127.0.0.1:8790/qa/tools/screen-gallery.html
npm run tier1            # Cap Fleet Tier 1 gates → qa/finish-loop/TIER1.json
npm run verify           # full Playwright suite before ship
```

Backend / Expo: see `backend/README` and `mobile/` — not required for the live Cap.

---

## Cap Family

Built by **Capricorn Systems** · Shamikh Ahmed · [hub](https://shamikhahmed.github.io/)
