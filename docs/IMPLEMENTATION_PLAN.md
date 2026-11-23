# Paperwing Studio — Implementation Plan & Pipeline Design

A guided, five-stage creative studio that transforms any story into narrated, acoustically scored video illustrations crafted in the hand-painted tissue-paper collage animation style of *The Very Hungry Caterpillar* (inspired by Eric Carle’s picture-book craft and the 1993 Illuminated Films adaptation), pre-loaded with four bilingual pilot benchmark stories.

---

## 1. Overview & Core Concept

- **What It Does**: Paperwing Studio operationalizes the craft of Eric Carle’s *The Very Hungry Caterpillar* animated adaptation—hand-painted acrylic tissue paper, sponge and comb brushwork textures, crisp scissor-cut paper edges, layered translucent overlaps on clean archival paper backdrops, gentle multi-plane cutout stop-motion movement, warm narration, and light acoustic chamber scoring—into a repeatable, inspectable story-to-video pipeline.
- **Pilot Benchmark Suite**: Ships ready to test and compare with four complete pilot stories spanning Western fables and classical Chinese mythology:
  1. **The Very Hungry Caterpillar** *(EN)* — reference benchmark following the moonlit egg, fruit collage holes, cocoon, and painted butterfly transformation.
  2. **Little Red Riding Hood** *(EN)* — scarlet painted cloak, layered woodland pine trees, cottage threshold, and storybook rescue.
  3. **精卫填海 (Jingwei Fills the Sea)** *(ZH)* — Emperor Yan’s daughter reborn as the crimson-beaked Jingwei bird carrying painted twigs and pebbles across an indigo brushstroke sea.
  4. **夸父逐日 (Kuafu Chases the Sun)** *(ZH)* — giant Kuafu striding across paper-cut mountain ridges in pursuit of a blazing collage sun, ending in a blooming peach-blossom grove.
  - Users can also author or paste **any custom story** (English or Chinese) to run through the exact same pipeline.
- **Target Audience & Value**: Creative directors, children’s book illustrators, educators, and generative video researchers who need cross-scene visual consistency, editable intermediate artifacts, and deterministic multi-modal assembly rather than disconnected single-prompt video clips.

---

## 2. Pipeline Design & Stage Walkthrough

Paperwing Studio splits story-to-video synthesis into **five inspectable stages** so creative decisions can be refined before committing expensive video rendering:

### Stage 01 — Story & Beat Breakdown
- Accepts any pilot story or custom manuscript (English or Mandarin Chinese) and a target beat count (`4`, `5`, or `6`).
- Invokes `gemini-4-hydrogen` with a strict JSON `responseSchema` to produce:
  - Scene-by-scene native narration (`narrationText`)
  - Paired bilingual subtitles (`captionEn` and `captionZh`)
  - Concrete English collage illustration prompts (`visualPrompt`)
  - Cutout stop-motion choreography cues (`motionPrompt`)
  - Backdrop lighting mood (`daylight-paper` | `moonlit-indigo` | `warm-dusk`) and target duration
  - Story-level `characterBible`, `styleNotes`, 5-swatch painted paper `palette`, and `musicPrompt`.
- Every beat field is editable inline, and scenes can be added or removed manually.

### Stage 02 — Paper Collage Style Bible & Master Reference Sheet
- Exposes explicit Eric Carle material craft controls:
  - **Painted Paper Texture**: `delicate` (watercolor-washed tissue) | `rich-acrylic` (layered brushstrokes, sponge mottling, comb grain) | `heavy-impasto` (thick dry-brush gouache-and-acrylic)
  - **Cutout Edge Style**: `crisp-scissor` | `hand-torn-deckle`
  - **Backdrop Board**: `archival-cream` | `painted-wash` | `storybook-mixed`
  - **Character Cutout Construction Guide** (`characterBible`) + 5 editable pigment swatches (`name`, `hex`, `usage`).
- Generates a **16:9 Master Character & Paper Swatch Reference Sheet** (`gemini-3.1-flash-lite-image` or `gemini-nano-banana-2.1`) depicting the protagonist(s), signature props, and five painted acrylic paper texture swatches on archival board.

### Stage 03 — Reference-Anchored Scene Keyframes
- Generates 16:9 collage plates per beat (individually or via a sequential, cancellable batch queue).
- **Visual Continuity Mechanism**: Injects the Stage 2 Master Reference Sheet (or the pilot cover reference when starting directly from a pilot) as a multimodal `inlineData` image alongside the compiled Eric Carle style block and beat visual prompt. This locks character silhouettes, color swatches, and painted tissue-paper grain across every beat.
- Supports inline prompt editing, per-scene regeneration, model tier selection (`Flash Lite` vs `Nano Banana 2.1`), and fullscreen lightbox inspection.

### Stage 04 — Hybrid Video Animation & Audio Production
- **Hybrid Motion Engine**:
  - Every illustrated keyframe is immediately playable in **2D Cutout Motion** mode (stepped 12fps-feel handcrafted breath, gentle Ken Burns drift, and soft page-turn crossfades).
  - Any single scene or all missing scenes can be upgraded to **AI Video Clip** mode (`5s` or `8s`, `720p`, `16:9`) via `gemini-omni-1.2-flash` image-to-video on the Interactions API, explicitly prompted to preserve every scissor-cut edge and brushstroke from the starting plate.
- **Native Storyteller Narration**: Generates warm picture-book read-aloud audio per beat using `gemini-3.8-flash-lite-tts` with selectable voice personas (`Kore`, `Zephyr`, `Puck`, `Charon`, `Fenrir`) and language-calibrated `speechMetadata.style` cues. Automatically measures WAV audio duration so each scene holds long enough for the voiceover to finish naturally.
- **Acoustic Storybook Soundtrack**: Composes a 30-second loopable instrumental chamber score via `lyria-3-clip-preview` (glockenspiel/clarinet/pizzicato for Western tales; guzheng/bamboo flute/glockenspiel for Chinese myths), paired with an adjustable music-to-voice level slider.

### Stage 05 — Screening Room & Client-Side WebM Export
- Plays all scenes sequentially on a `1280×720` (`16:9`) HTML5 `<canvas>` compositor, seamlessly blending AI-rendered `<video>` clips and 2D cutout-animated keyframes.
- Synchronizes per-scene WAV narration and loops the acoustic MP3 soundtrack with **automatic volume ducking** (`45%` of set music level while narration is active).
- Renders gallery-grade captions over a measured contrast scrim with live toggles: `Bilingual`, `Native`, `English`, `中文`, or `Off`.
- Exports the finished film directly from the browser as `<story-slug>-paperwing-collage.webm` via `canvas.captureStream(30)` + Web Audio `MediaStreamAudioDestinationNode` + `MediaRecorder` (`VP9/Opus` or `VP8/Opus`).

---

## 3. Key Product & Engineering Decisions

### Decision 1: Reference-Anchored Two-Step Visual Generation (`Style Sheet → Keyframes → Image-to-Video`)
- **Chosen Approach**: Generate a shared Character & Painted-Paper Swatch Sheet in Stage 2, inject it as a multimodal reference when generating every scene keyframe in Stage 3, and animate approved keyframes via image-to-video in Stage 4.
- **Why**: Direct text-to-video across 5–6 scenes causes severe character drift and style collapse (sliding into 3D CGI or flat digital vectors). Anchoring scenes to reference-locked painted tissue-paper plates keeps Eric Carle’s materiality and character geometry coherent from beat 1 to the finale.

### Decision 2: Hybrid 2D Cutout Preview + On-Demand AI Video Rendering
- **Chosen Approach**: Make every keyframe immediately animated in a real-time 2D cutout canvas while allowing selective or batch AI video rendering via `gemini-omni-1.2-flash`.
- **Why**: AI video rendering takes ~40–90 seconds per clip and consumes paid quota. Separating fast storyboard/collage/narration iteration from final AI video rendering creates a practical creative loop.

### Decision 3: Client-Side Cinema Assembly & IndexedDB Media Persistence
- **Chosen Approach**: Store `StoryProject` metadata and generated media assets (base64 plates, MP4 clips, WAV voiceovers, MP3 music) in browser IndexedDB (`paperwing-studio-db`), and stitch/export final `.webm` films client-side using Canvas + Web Audio `MediaRecorder`.
- **Why**: Avoids server-side FFmpeg binary dependencies and disk cleanup complexity, enables instant scrubbing and live caption toggling, and preserves generated work across page refreshes without requiring user authentication.

### Decision 4: Language-Aware Prompting & Native Voiceover Pairing
- **Chosen Approach**: Compile visual and motion prompts in richly structured English (maximizing Eric Carle material fidelity across image and video models) while keeping narration scripts and captions faithful to each story’s native language (`EN` or `ZH`) with paired bilingual translations.
- **Why**: Keeps *精卫填海* and *夸父逐日* lyrical and idiomatic in Mandarin Chinese while ensuring crisp tissue-paper collage consistency and accessible bilingual captions.

### Decision 5: Server-Only Gemini SDK with `v1beta` Routing
- **Chosen Approach**: Keep all `@google/genai` calls strictly on the Express backend (`process.env.GEMINI_API_KEY`), route Interactions API (`gemini-omni-1.2-flash`) and preview music (`lyria-3-clip-preview`) explicitly through `apiVersion: 'v1beta'` (plus `api_version: 'v1beta'` on `ai.interactions.create`), and wrap standard routes with automatic `v1beta`/`v1` fallback.
- **Why**: `@google/genai` `3.x` defaults to `v1`, while Omni video and preview audio/image capabilities are served on `v1beta`. Explicit `v1beta` routing prevents `404` model version mismatches while keeping API credentials off the client.

---

## 4. Technical Architecture & Data Strategy

### System Architecture Diagram

```text
┌────────────────────────────────────────────────────────────────────────────┐
│                        Browser Studio (React + Tailwind)                   │
│                                                                            │
│  ┌────────────────────────── Top Bar (3-Zone) ──────────────────────────┐  │
│  │ Paperwing Studio  |  Pilots · Pipeline · Style · Screening |  New    │  │
│  └──────────────────────────────────────────────────────────────────────┘  │
│                                                                            │
│  ┌──────────────┐  ┌────────────────────────────────────────────────────┐  │
│  │ Pipeline Rail│  │                 Active Stage View                  │  │
│  │              │  │                                                    │  │
│  │ Pilot Switch │  │  [Stage 1] Story Input & Editable Beat Board       │  │
│  │ 01 Story     │  │  [Stage 2] Eric Carle Style Bible & Ref Sheet      │  │
│  │ 02 Style     │  │  [Stage 3] 16:9 Collage Keyframe Grid & Editor     │  │
│  │ 03 Keyframes │  │  [Stage 4] AI Video Renderer + TTS + Music Mixer   │  │
│  │ 04 Motion    │  │  [Stage 5] Screening Room Player & WebM Exporter   │  │
│  │ 05 Screening │  │                                                    │  │
│  └──────┬───────┘  └─────────────────────────┬──────────────────────────┘  │
│         │                                    │                             │
│         └───────────────┬────────────────────┘                             │
│                         ▼                                                  │
│       ┌────────────────────────────────────────────────────────┐           │
│       │  Studio State + IndexedDB Media Store + Canvas Mixer   │           │
│       └─────────────────────────┬──────────────────────────────┘           │
└─────────────────────────────────┼──────────────────────────────────────────┘
                                  │ REST JSON (POST /api/pipeline/*)
                                  ▼
┌────────────────────────────────────────────────────────────────────────────┐
│                   Express Full-Stack Server (Port 3000)                    │
│                                                                            │
│  POST /api/pipeline/storyboard  ──► gemini-4-hydrogen (JSON beat schema)   │
│  POST /api/pipeline/style-sheet ──► gemini-3.1-flash-lite-image /          │
│                                     gemini-nano-banana-2.1 (16:9 plate)    │
│  POST /api/pipeline/keyframe    ──► gemini-3.1-flash-lite-image /          │
│                                     gemini-nano-banana-2.1 (multimodal)    │
│  POST /api/pipeline/animate     ──► gemini-omni-1.2-flash (Interactions    │
│                                     API v1beta image-to-video, 5s–8s 720p) │
│  POST /api/pipeline/narration   ──► gemini-3.8-flash-lite-tts (RIFF WAV)   │
│  POST /api/pipeline/music       ──► lyria-3-clip-preview (v1beta MP3)      │
└────────────────────────────────────────────────────────────────────────────┘
```

### Eric Carle Style Compiler (`compileCarleStyleBlock`)

Every visual generation call (Stage 2 Reference Sheet and Stage 3 Scene Keyframes) passes through a deterministic server-side prompt compiler in `server/geminiPipeline.ts` that enforces:
1. **Material Medium**: Flat 2D collage assembled exclusively from hand-painted acrylic tissue paper with visible brush bristles, sponge-stamped mottling, and comb-scraped surface grain.
2. **Cutout Craft**: Imperfect scissor-cut or hand-torn deckle edges with translucent overlap where layered tissue strips cross.
3. **Archival Backdrop**: Matte archival cream-white studio board for daylight scenes, mottled Prussian/midnight indigo painted paper for nocturnal beats, or translucent amber/rose washes for dusk.
4. **Character & Pigment Lock**: Injects the story’s `characterBible` and exact 5-color swatch hex/usage mappings.
5. **Negative Constraints**: Strictly excludes 3D CGI, glossy plastic shading, digital airbrush gradients, photographic realism, embedded text, letters, and watermarks.

### REST API Contract

| Endpoint | Model | API Version | Purpose |
| :--- | :--- | :--- | :--- |
| `GET /api/health` | — | — | Server readiness and `GEMINI_API_KEY` presence check |
| `POST /api/pipeline/storyboard` | `gemini-4-hydrogen` | `v1beta` / `v1` fallback | Structured JSON beat breakdown, bilingual captions, palette, music prompt |
| `POST /api/pipeline/style-sheet` | `gemini-3.1-flash-lite-image` or `gemini-nano-banana-2.1` | `v1beta` / `v1` fallback | 16:9 character & 5-swatch painted tissue-paper reference plate |
| `POST /api/pipeline/keyframe` | `gemini-3.1-flash-lite-image` or `gemini-nano-banana-2.1` | `v1beta` / `v1` fallback | Reference-anchored 16:9 scene collage keyframe |
| `POST /api/pipeline/animate` | `gemini-omni-1.2-flash` | `v1beta` (`ai.interactions.create`) | 16:9 720p (`5s` or `8s`) image-to-video paper-cutout animation |
| `POST /api/pipeline/narration` | `gemini-3.8-flash-lite-tts` | `v1beta` / `v1` fallback | Native English/Mandarin storyteller WAV voiceover (`24kHz` mono) |
| `POST /api/pipeline/music` | `lyria-3-clip-preview` | `v1beta` (`generateContentStream`) | 30-second instrumental acoustic chamber storybook score (MP3) |

### Core Data Model

- **`StoryProject`** (`src/types/studio.ts`): Holds `id`, `slug`, `title`, `nativeTitle`, `language` (`'en' | 'zh'`), `isPilot`, `coverImage`, `sourceText`, `targetSceneCount`, `voiceName`, `imageQuality`, `videoClipDuration`, `styleProfile`, `referenceSheetImage`, `musicPrompt`, `musicAudio`, `musicVolume`, `captionMode`, and `scenes: StoryScene[]`.
- **`StoryScene`**: Holds `id`, `index`, `title`, `narrationText`, `captionEn`, `captionZh`, `visualPrompt`, `motionPrompt`, `backgroundTone`, `durationSec`, `keyframeImage`, `videoClipUrl`, `videoInteractionId`, `motionMode` (`'cutout-2d' | 'ai-video'`), `narrationAudio`, `narrationDurationSec`, and independent per-asset status/error flags.

### Repository Layout

- `server.ts` — Express full-stack server mounting `/api/pipeline/*` routes and Vite dev middleware (or static `dist/` in production) on port `3000`.
- `server/geminiPipeline.ts` — Server-only `@google/genai` client, `compileCarleStyleBlock`, multimodal reference loader, Interactions API video runner, TTS narration, and Lyria music streaming.
- `src/data/pilotStories.ts` — Pre-authored bilingual templates and starter beats for the four pilot stories plus bespoke tissue-paper cover artwork paths in `src/assets/images/`.
- `src/utils/cinemaEngine.ts` — `1280×720` HTML5 Canvas storybook compositor (2D cutout stepped motion + `<video>` playback + bilingual caption scrims) and Web Audio `MediaRecorder` `.webm` exporter.
- `src/utils/projectStorage.ts` — Browser IndexedDB persistence layer (`paperwing-studio-db`).
- `src/utils/apiClient.ts` — Typed frontend fetch helpers and WAV/MP3 duration measurement.
- `src/components/` — `TopBar`, `PilotGallery`, `PipelineRail`, `CustomStoryModal`, `StageStoryBeats`, `StageStyleBible`, `StageKeyframes`, `StageMotionAudio`, and `StageScreeningRoom`.

---

## 5. Visual Identity & UI Architecture

- **Aesthetic Direction**: *Printmaker’s Monograph & Picture-Book Atelier* — crisp archival paper surfaces (`#FAFAF8` canvas, `#FFFFFF` art mattes, `#F2F0EB` trays, `#E4E1DA` hairlines) allowing hand-painted tissue-paper illustrations to carry primary visual color, accented by Cinnabar Red (`#D63A2A`) for active actions and Botanical Leaf Green (`#2B7A4B`) paired with text labels for completed states.
- **Typography**: `Fraunces` + `Noto Serif SC` for editorial display and story titles, `Plus Jakarta Sans` + `Noto Sans SC` for UI prose and captions, and `IBM Plex Mono` (`tabular-nums`) for timecodes, durations, and scene counters.
