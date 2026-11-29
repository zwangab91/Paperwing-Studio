# Paperwing Studio

**Paperwing Studio** is a five-stage story-to-video illustration pipeline that generates narrated, acoustically scored story films in the hand-painted tissue-paper collage animation style of Eric Carle’s *The Very Hungry Caterpillar*.

For the full architectural specification, prompt-compilation strategy, data model, and engineering trade-offs, see **[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)**.

---

## Pilot Benchmark Stories

The studio ships pre-loaded with four bilingual pilot stories—each with bespoke tissue-paper collage cover art, curated 5-color painted paper palettes, character construction guides, starter 5-beat breakdowns, and tailored acoustic soundtrack prompts:

| # | Story | Language | Visual Focus |
| :- | :--- | :--- | :--- |
| 01 | **The Very Hungry Caterpillar** | English | Reference benchmark — moonlit egg, fruit holes, cocoon, painted butterfly |
| 02 | **Little Red Riding Hood** | English | Scarlet painted cloak, layered pine forest, timber cottage, wolf & rescue |
| 03 | **精卫填海** *(Jingwei Fills the Sea)* | 中文 (Mandarin) | Crow-like Jingwei bird with patterned crown, white beak, and red feet (*《山海经·北山经》*) carrying twigs over indigo waves |
| 04 | **夸父逐日** *(Kuafu Chases the Sun)* | 中文 (Mandarin) | Terracotta giant striding across mountain peaks toward a blazing paper sun |

You can also click **New Custom Story** to run any English or Chinese story through the exact same pipeline.

---

## Five-Stage Pipeline Overview

1. **01. Story & Voice (Audio-First)** (`gemini-4-hydrogen` + `gemini-3.8-flash-lite-tts`) — Optionally grounds classical tales in Google Search (with inspectable **Grounding Notes & Before/After Prompt Trace** and clickable sources), breaks the manuscript into natural shot-paced beats with immutable character identity locks, continuous lighting tones, and Start → Middle → End cutout motion choreography, then records native-language storyteller voiceovers **first**. Any beat measuring over 14s is automatically split and re-recorded into ≤15s single-shot beats before a single illustration is drawn.
2. **02. Collage Style Bible** (`gemini-nano-banana-2.1` default / `gemini-3.1-flash-lite-image`) — Configures acrylic tissue texture, scissor-cut vs. hand-torn edges, backdrop paper tone, Character Cutout Construction Guide, Art Direction Notes, and 5 editable pigment swatches, then renders a **16:9 Master Character Reference Sheet** featuring both a close-up head-and-shoulders portrait and a full-body standing pose alongside the 5 painted swatches.
3. **03. Scene Keyframes** (`gemini-nano-banana-2.1` default / `gemini-3.1-flash-lite-image`) — Generates consistent 16:9 tissue-paper collage plates for each locked ≤15s beat, auto-generating the Stage 2 reference sheet first if missing and chaining **both** the Stage 2 Character Sheet and the previous character scene's keyframe sequentially to lock face, age, facial hair, clothing, and companion continuity—with per-scene **Reference Mode** (`Auto` | `Style & Characters` | `Paper Texture Only`).
4. **04. AI Cutout Animation** (`gemini-omni-1.2-flash` via Interactions API `v1beta`) — Renders exact-duration (`3s`–`15s`) single-shot animated clips matched to each beat's locked Stage 1 voiceover (with automatic sub-beat splitting as a safety net for edited scripts), driving genuine jointed 2D paper-cutout articulation from Start → Middle → End alongside instant **2D Cutout Motion** preview.
5. **05. Screening & Mix** (`lyria-3-clip-preview` + Canvas/WebM) — Composes and mixes a 30-second loopable acoustic chamber soundtrack live against narration (with automatic ducking and non-interrupting volume adjustment), plays the assembled story on a `1280×720` HTML5 Canvas with `0.9s` scene dissolves, smooth caption crossfades (`Bilingual`, `Native`, `English`, `中文`, `Off`), `0.25s` narration pre-roll, and a **3.5s archival picture-book closing plate (*"完 · THE END"*)** with smooth music fade-out—plus one-click client-side **`.webm` film export**.

---

## Publishing Sample Films

Generated videos, voiceovers, and music are stored in browser **IndexedDB** rather than Git history so the repository stays lightweight. To showcase finished stories on GitHub, export via **Stage 05 → Export Story Film (`.webm`)** and attach the video to a **GitHub Release** (or drag it into a GitHub README/PR for native playback outside Git commits).

---

## Local Development

### Prerequisites
- Node.js 22+
- A billing-enabled `GEMINI_API_KEY` (required for image generation, `gemini-omni-1.2-flash` video generation, and `lyria-3-clip-preview` music generation)

### Setup & Run

```bash
# 1. Install dependencies
npm install

# 2. Configure environment variables
cp .env.example .env
# Edit .env and set GEMINI_API_KEY

# 3. Start the full-stack Express + Vite studio on http://localhost:3000
npm run dev
```

### Production Build & Type Check

```bash
npm run lint
npm run build
NODE_ENV=production npm start
```
