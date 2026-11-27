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

1. **01. Story & Beats** (`gemini-4-hydrogen`) — Optionally grounds classical tales in Google Search (with inspectable **Grounding Notes & Before/After Prompt Trace** and clickable sources), then breaks any manuscript into 4–6 structured scenes with a unified native voiceover/caption script, paired translated subtitle, collage visual direction, and motion cues.
2. **02. Collage Style Bible** (`gemini-3.1-flash-lite-image` / `gemini-nano-banana-2.1`) — Configures acrylic tissue texture, scissor-cut vs. hand-torn edges, backdrop paper tone, character construction notes, and 5 editable pigment swatches, then renders a **Master Character & Swatch Reference Sheet**.
3. **03. Scene Keyframes** (`gemini-3.1-flash-lite-image` / `gemini-nano-banana-2.1`) — Generates consistent 16:9 tissue-paper collage plates anchored to the Stage 2 reference sheet with per-scene **Reference Mode** (`Auto` | `Style & Characters` | `Paper Texture Only`) so beats without the reference-sheet character preserve paper texture without hallucinating unintended cast members.
4. **04. Video & Audio Production** — Combines instant **2D Cutout Motion** with on-demand **AI Video Clips** (`gemini-omni-1.2-flash` via Interactions API `v1beta`), native-language storyteller narration (`gemini-3.8-flash-lite-tts`) with script-sync detection, and a 30-second instrumental acoustic chamber soundtrack (`lyria-3-clip-preview`).
5. **05. Screening Room & Export** — Plays the full assembled story on a `1280×720` HTML5 Canvas with synchronized narration, automatic music ducking, toggleable captions (`Bilingual`, `Native`, `English`, `中文`, `Off`), and one-click client-side **`.webm` film export**.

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
