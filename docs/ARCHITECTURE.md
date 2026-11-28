# Paperwing Studio — Architecture & Pipeline Design

A guided, five-stage creative studio that transforms any story into narrated, acoustically scored video illustrations crafted in the hand-painted tissue-paper collage animation style of *The Very Hungry Caterpillar* (inspired by Eric Carle’s picture-book craft and the 1993 Illuminated Films adaptation), pre-loaded with four bilingual pilot benchmark stories.

---

## 1. Overview & Core Product Requirements

- **What It Does**: Paperwing Studio operationalizes the craft of Eric Carle’s *The Very Hungry Caterpillar* animated adaptation—hand-painted acrylic tissue paper, sponge and comb brushwork textures, crisp scissor-cut paper edges, layered translucent overlaps on clean archival paper backdrops, gentle multi-plane cutout stop-motion movement, warm narration, and light acoustic chamber scoring—into a repeatable, inspectable story-to-video pipeline.
- **Pilot Benchmark Suite**: Ships ready to test and compare with four complete pilot stories spanning Western fables and classical Chinese mythology:
  1. **The Very Hungry Caterpillar** *(EN)* — reference benchmark following the moonlit egg, fruit collage holes, cocoon, and painted butterfly transformation.
  2. **Little Red Riding Hood** *(EN)* — scarlet painted cloak, layered woodland pine trees, cottage threshold, and storybook rescue.
  3. **精卫填海 (Jingwei Fills the Sea)** *(ZH)* — Emperor Yan’s daughter reborn as the crow-like Jingwei bird with a patterned crown, white beak, and red feet (*《山海经·北山经》*: 其状如乌，文首，白喙，赤足) carrying painted twigs and pebbles across an indigo brushstroke sea.
  4. **夸父逐日 (Kuafu Chases the Sun)** *(ZH)* — giant Kuafu striding across paper-cut mountain ridges in pursuit of a blazing collage sun, ending in a blooming peach-blossom grove.
  - Users can also author or paste **any custom story** (English or Chinese) to run through the exact same pipeline.
- **Core Product Specifications**:
  - **Hybrid Motion Strategy**: Every scene receives a consistent Eric Carle tissue-paper collage keyframe that plays immediately in a smooth 2D paper-cutout motion preview, and can be upgraded individually or in batch into true AI-animated video clips.
  - **Guided Stage-by-Stage Control**: Five inspectable pipeline stages with inline prompt/script editing and per-scene regeneration rather than an opaque one-click black box.
  - **Voiceover + Acoustic Soundtrack**: Language-matched storyteller narration layered over a gentle, automatically ducked instrumental acoustic chamber soundtrack.
  - **Bilingual Captioning**: Native-language narration (`English` for Western tales, `Mandarin Chinese` for Chinese myths) paired with live toggleable on-screen captions (`Bilingual`, `Native`, `English`, `中文`, `Off`).
- **Target Audience & Value**: Creative directors, children’s book illustrators, educators, and generative video researchers who need cross-scene visual consistency, editable intermediate artifacts, and deterministic multi-modal assembly rather than disconnected single-prompt video clips.

---

## 2. End-to-End User Flow & Five-Stage Pipeline

### Zero-State Entry — Pilot Gallery & Custom Story Creation
- Opens onto an editorial workspace presenting the four pilot benchmark stories—each illustrated with bespoke pre-generated 16:9 Eric Carle tissue-paper collage cover art, native/English titles, 5-color paper swatch strips, and unboxed completion progress (`language · scenes · art · AI clips · voiceovers`).
- Users can jump directly into any pilot’s pipeline (**Open Pipeline**), launch an instant cinema preview (**Preview**), or open **New Custom Story** to paste a custom English or Chinese manuscript and initialize a fresh project saved locally in IndexedDB (beat count is determined automatically from spoken narration length rather than a fixed target beat picker).

### Stage 01 — Story, Beats & Voiceover (Audio-First)
- Accepts any pilot story or custom manuscript (English or Mandarin Chinese), with an optional **Google Search Grounding** toggle (`tools: [{ googleSearch: {} }]`) to verify canonical details for classical myths and folktales before storyboarding.
- When Google Search grounding runs, displays a collapsible **Google Search Grounding Notes & Prompt Trace** panel showing the verified grounding notes, clickable source citations, and side-by-side **Before vs. After** comparison tabs for both the **Storyboard Prompt** and **Character Bible Output**.
- Invokes `gemini-4-hydrogen` with a strict JSON `responseSchema` to generate:
  - Unified native storyteller script (`narrationText`, shared by voiceover and native on-screen captions) with a resonant picture-book closing beat
  - Paired concise translated subtitle (`translationText`, English for Chinese stories and Simplified Chinese for English stories)
  - Concrete English collage illustration prompts (`visualPrompt`) with consistent sky/lighting across consecutive beats
  - Explicit **Start → Middle → End** cutout articulation choreography (`motionPrompt`)
  - Per-scene default `referenceMode` (`auto` | `full` | `style-only`), backdrop lighting mood (`daylight-paper` | `moonlit-indigo` | `warm-dusk`), and target duration
  - Story-level `characterBible` (explicitly locking apparent age, build, clean-shaven vs. facial hair, hairstyle, clothing, and recurring companions), `styleNotes`, 5-swatch painted paper `palette`, and `musicPrompt`.
- **Voice-First Timing & Auto-Split**: Narrator persona selection and batch/per-beat WAV voiceover recording (`gemini-3.8-flash-lite-tts`) live directly in Stage 1. Recording measures actual audible speech duration (trimming trailing WAV silence); any beat over `14.0s` (leaving headroom for the `0.8s` pre-roll/dissolve buffer inside Omni Flash’s `15s` single-shot cap) is automatically split via `POST /api/pipeline/split-beat` and re-recorded into ≤15s beats *before* any artwork or animation is generated.
- Changing the `characterBible` during re-storyboarding automatically clears any stale Stage 2 reference sheet so old character sheets never conflict with grounded or rewritten stories.

### Stage 02 — Paper Collage Style Bible & Master Reference Sheet
- Exposes explicit Eric Carle material craft controls:
  - **Painted Paper Texture**: `delicate` (watercolor-washed tissue) | `rich-acrylic` (layered brushstrokes, sponge mottling, comb grain) | `heavy-impasto` (thick dry-brush gouache-and-acrylic)
  - **Cutout Edge Style**: `crisp-scissor` | `hand-torn-deckle`
  - **Backdrop Board**: `archival-cream` | `painted-wash` | `storybook-mixed`
  - **Character Cutout Construction Guide** (`characterBible`), **Art Direction Notes** (`styleNotes`), and 5 editable pigment swatches (`name`, `hex`, `usage`).
- Defaults to **Nano Banana 2.1** (`gemini-nano-banana-2.1`, with optional `Flash Lite` toggle) and renders a **16:9 Master Character & Paper Swatch Reference Sheet** depicting both a clear front head-and-shoulders portrait (locking facial features, age, and facial hair) and a full-body standing pose alongside five painted acrylic paper texture swatches on archival board.

### Stage 03 — Reference-Anchored Scene Keyframes
- Generates 16:9 collage plates per locked beat (individually or via a sequential, cancellable batch queue). If no Stage 2 Character Reference Sheet exists yet when starting a batch, Stage 3 automatically generates and locks one first before drawing Scene 1 (and never falls back to outdated pre-grounded pilot cover artwork once Search Grounding has rewritten the Character Bible).
- **Dual-Anchor Visual Continuity & Subject-Casting Safeguards**: Supports a per-scene 3-way **Reference Mode** (`Auto` | `Style & Characters` | `Paper Texture Only`).
  - In `Auto` mode, a fast multimodal classifier (`gemini-3.1-flash-lite`, `ThinkingLevel.MINIMAL`) inspects the Stage 2 Reference Sheet alongside the scene’s visual prompt to choose `full` (`Style & Characters`) only when the reference-sheet character actually appears in that beat, or `style-only` (`Paper Texture Only`) when the scene depicts a different character, transformation stage, or pure landscape.
  - In `Style & Characters` (`full`) mode, **both** the Stage 2 Reference Sheet (Image 1) and the most recent preceding character scene’s keyframe (Image 2) are attached as multimodal `inlineData` with strict identity/age/facial-hair/clothing/companion locks so characters never drift across sequential scenes.
  - In `Paper Texture Only` (`style-only`) mode, `compileCarleStyleBlock` strips `characterBible` and omits character reference images so the model preserves the painted acrylic paper craft and palette without hallucinating unintended cast members.
- Supports inline prompt editing, per-scene regeneration, model tier selection (`Nano Banana 2.1` default vs `Flash Lite`), and fullscreen lightbox inspection.

### Stage 04 — AI Cutout Animation (Single-Shot ≤15s)
- Dedicated to animating each locked beat into an exact-duration (`3s`–`15s` in 1-second increments, `720p`, `16:9`) single-shot **AI Video Clip** via `gemini-omni-1.2-flash` on the Interactions API—or running immediately in **2D Cutout Motion** mode.
- Passes the starting keyframe, scene visual framing context, spoken voiceover transcript, and **Start → Middle → End** `motionPrompt` with explicit dynamic articulation rules forbidding passive camera pans/slides of a frozen frame and locking character identity mid-shot.
- Includes an automatic safety net: if a script is edited in Stage 4 and re-recorded over `14.0s`, the pipeline splits it in-place into ≤15s sub-beats and produces each sub-beat’s voiceover, sequentially anchored keyframe, and exact-duration single-shot AI clip.

### Stage 05 — Screening Room, Acoustic Soundtrack Mix & WebM Export
- Hosts the **Acoustic Storybook Soundtrack** (`lyria-3-clip-preview`, 30-second loopable instrumental chamber score) right alongside the live cinema player so creators can balance the **Music level** slider in real time against voiceover without interrupting video or narration playback.
- Plays all scenes sequentially on a `1280×720` (`16:9`) HTML5 `<canvas>` compositor, blending non-looping AI-rendered `<video>` clips and 2D cutout-animated keyframes with smooth `0.9s` **scene-to-scene cross-dissolves**, smoothly crossfaded bilingual captions (no hard text snaps), `0.25s` breathing pre-roll before narration enters, automatic music ducking (`45%` under voice), and crisp full-opacity Scene 1 poster framing when paused.
- Concludes every film with a graceful **`3.5s` archival picture-book closing plate** (*"完 · THE END"* / *"THE END"* with the story title) as the final scene’s captions fade clear and the acoustic soundtrack smoothly fades to silence.
- Exports the finished film directly from the browser as `<story-slug>-paperwing-collage.webm` via `canvas.captureStream(30)` + Web Audio `MediaStreamAudioDestinationNode` + `MediaRecorder` (`VP9/Opus` or `VP8/Opus`) with live progress, closing plate, smooth audio fade-out, and cancel support.

---

## 3. Key Architectural Decisions & Trade-Offs

### Decision 1: Voice-First Beat Locking (`Storyboard → Voiceover → Auto-Split ≤15s → Art → Single-Shot Video`)
- **Chosen Approach**: Record native voiceovers in Stage 1 and automatically split any over-length beat (>14s) into ≤15s single-shot beats *before* generating Stage 2/3 artwork and Stage 4 `gemini-omni-1.2-flash` clips, removing the fixed `Target Beats` selector and avoiding multi-clip video continuation (`previous_interaction_id`).
- **Why**: Each Omni Flash generation caps at `15s`, and spoken duration varies unpredictably with narrator cadence and language. Locking voiceover duration and splitting beats up front avoids wasting image/video renders on beats that would later overflow `15s`, eliminates mid-scene looping or awkward video-extension drift, and aligns every visual scene cut with natural spoken beats.
- **Alternatives Considered**: Video continuation chaining (`previous_interaction_id`) for >15s beats, or drawing illustrations first and splitting later in Stage 4 — rejected because multi-part continuation degrades collage/character stability and late splitting wastes already-rendered Stage 3 plates.

### Decision 2: Dual-Anchor Reference Keyframing (`Portrait+Full-Body Sheet + Previous Keyframe → Image-to-Video`)
- **Chosen Approach**: Default to `gemini-nano-banana-2.1`, generate a Stage 2 Character Reference Sheet showing both a close-up portrait and full-body standing pose, inject **both** the Stage 2 sheet and the previous character scene’s keyframe into Stage 3, and animate approved keyframes via image-to-video in Stage 4.
- **Why**: Single-anchor or Flash Lite generation allows progressive identity drift (unexpected facial hair, aging, missing companion props) across multi-scene stories. Dual-anchoring with explicit immutable `characterBible` locks keeps facial features, age, attire, and Eric Carle paper craft consistent from Scene 1 to the finale.
- **Alternatives Considered**: Pure text-to-video per scene or single-image reference only — rejected due to cross-scene character drift and style collapse.

### Decision 3: Hybrid 2D Cutout Preview + On-Demand AI Video Rendering
- **Chosen Approach**: Make every generated keyframe immediately animated in a real-time 2D cutout canvas while allowing selective or batch AI video rendering via `gemini-omni-1.2-flash`.
- **Why**: AI video rendering takes ~40–90 seconds per clip and consumes paid quota. Separating fast storyboard/collage/narration iteration from final AI video rendering creates a responsive creative workflow.
- **Alternatives Considered**: Blocking the Screening Room until every scene completes AI video generation — rejected due to slow iteration loops when refining scripts or artwork.

### Decision 4: Client-Side Cinema Assembly & IndexedDB Media Persistence
- **Chosen Approach**: Persist `StoryProject` metadata and large generated media assets (base64 plates, MP4 clips, WAV voiceovers, MP3 soundtrack) in browser IndexedDB (`paperwing-studio-db`), and stitch/export final `.webm` films client-side using Canvas + Web Audio `MediaRecorder`.
- **Why**: Keeps playback instant and scrubbable, mixes narration with real-time music ducking and burned-in optional bilingual subtitles, and survives page refreshes without requiring user sign-in or server disk management.
- **Alternatives Considered**: Server-side FFmpeg transcoding — rejected to avoid native binary deployment dependencies and server-side temporary file overhead.

### Decision 5: Language-Aware Prompting & Native Voiceover Pairing
- **Chosen Approach**: Compile visual and motion prompts in richly structured English (maximizing Eric Carle material fidelity across image and video models) while keeping narration scripts and captions faithful to each story’s native language (`EN` or `ZH`) with paired bilingual translations.
- **Why**: Keeps *精卫填海* and *夸父逐日* lyrical and idiomatic in Mandarin Chinese while ensuring crisp tissue-paper collage consistency and readable bilingual subtitles.

### Decision 6: Server-Only Gemini SDK with `v1beta` Routing
- **Chosen Approach**: Execute all `@google/genai` SDK calls strictly on the Express backend using `process.env.GEMINI_API_KEY`, route Interactions API (`gemini-omni-1.2-flash`) and preview music (`lyria-3-clip-preview`) explicitly through `apiVersion: 'v1beta'` (plus `api_version: 'v1beta'` on `ai.interactions.create`), and wrap standard routes with automatic `v1beta`/`v1` fallback.
- **Why**: `@google/genai` `3.x` defaults to `v1`, while Omni video and preview audio/image capabilities are served on `v1beta`. Explicit `v1beta` routing prevents `404` version mismatches while keeping API credentials off the browser.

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
│  │ Pilot Switch │  │  [Stage 1] Story, Beats & Voiceover (Audio-First)  │  │
│  │ 01 Story     │  │  [Stage 2] Eric Carle Style Bible & Ref Sheet      │  │
│  │ 02 Style     │  │  [Stage 3] 16:9 Collage Keyframes (Dual-Anchored)  │  │
│  │ 03 Keyframes │  │  [Stage 4] AI Cutout Animation (3–15s Single-Shot) │  │
│  │ 04 Motion    │  │  [Stage 5] Screening Room, Lyria Mix & WebM Export │  │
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
│  POST /api/pipeline/split-beat  ──► gemini-4-hydrogen (auto <=15s split)   │
│  POST /api/pipeline/narration   ──► gemini-3.8-flash-lite-tts (RIFF WAV)   │
│  POST /api/pipeline/style-sheet ──► gemini-nano-banana-2.1 / Flash Lite    │
│  POST /api/pipeline/keyframe    ──► gemini-nano-banana-2.1 (dual-anchored) │
│  POST /api/pipeline/animate     ──► gemini-omni-1.2-flash (Interactions    │
│                                     API v1beta image-to-video, 3–15s 720p) │
│  POST /api/pipeline/music       ──► lyria-3-clip-preview (v1beta MP3)      │
└────────────────────────────────────────────────────────────────────────────┘
```

### Eric Carle Style Compiler (`compileCarleStyleBlock`)

Every visual generation call (Stage 2 Reference Sheet and Stage 3 Scene Keyframes) passes through a deterministic server-side prompt compiler in `server/geminiPipeline.ts` that enforces:
1. **Material Medium**: Flat 2D collage assembled exclusively from hand-painted acrylic tissue paper with visible brush bristles, sponge-stamped mottling, and comb-scraped surface grain.
2. **Cutout Craft**: Imperfect scissor-cut or hand-torn deckle edges with translucent overlap where layered tissue strips cross.
3. **Archival Backdrop**: Matte archival cream-white studio board for daylight scenes, mottled Prussian/midnight indigo painted paper for nocturnal beats, or translucent amber/rose washes for dusk.
4. **Character & Pigment Lock**: Injects the exact 5-color swatch hex/usage mappings on every beat, and conditionally includes `characterBible` when `includeCharacterBible` is enabled (Stage 2 sheet and Stage 3 `Style & Characters` mode), omitting it in Stage 3 `Paper Texture Only` beats to prevent unintended character bleed.
5. **Negative Constraints**: Strictly excludes 3D CGI, glossy plastic shading, digital airbrush gradients, photographic realism, embedded text, letters, and watermarks.

### REST API & Model Matrix

| Endpoint | Model | API Version | Purpose |
| :--- | :--- | :--- | :--- |
| `GET /api/health` | — | — | Server readiness and `GEMINI_API_KEY` presence check |
| `POST /api/pipeline/storyboard` | `gemini-4-hydrogen` (+ optional Google Search tool) | `v1beta` / `v1` fallback | Optional Search grounding trace + automatic shot-paced JSON beat breakdown with identity/lighting locks, Start→Middle→End motion prompts, palette, and music prompt |
| `POST /api/pipeline/split-beat` | `gemini-4-hydrogen` | `v1beta` / `v1` fallback | Automatically splits any beat whose recorded voiceover exceeds `14.0s` into consecutive ≤15s single-shot beats |
| `POST /api/pipeline/narration` | `gemini-3.8-flash-lite-tts` | `v1beta` / `v1` fallback | Native English/Mandarin storyteller WAV voiceover (`24kHz` mono) recorded in Stage 1 to lock shot lengths before art generation |
| `POST /api/pipeline/style-sheet` | `gemini-nano-banana-2.1` (default) or `gemini-3.1-flash-lite-image` | `v1beta` / `v1` fallback | 16:9 portrait + full-body character & 5-swatch painted tissue-paper reference plate |
| `POST /api/pipeline/keyframe` | `gemini-nano-banana-2.1` (default) or `gemini-3.1-flash-lite-image` (+ `gemini-3.1-flash-lite` for `Auto` routing) | `v1beta` / `v1` fallback | Dual-anchored (Stage 2 sheet + previous character keyframe) or texture-only 16:9 scene collage keyframe |
| `POST /api/pipeline/animate` | `gemini-omni-1.2-flash` | `v1beta` (`ai.interactions.create`) | Exact-duration (`3s`–`15s`) single-shot 16:9 720p image-to-video articulated paper-cutout animation with visual & voiceover context |
| `POST /api/pipeline/music` | `lyria-3-clip-preview` | `v1beta` (`generateContentStream`) | 30-second instrumental acoustic chamber storybook score (MP3) composed and mixed live in Stage 5 |

### Core Data Model

- **`StoryProject`** (`src/types/studio.ts`): Holds `id`, `slug`, `title`, `nativeTitle`, `language` (`'en' | 'zh'`), `isPilot`, `coverImage`, `sourceText`, `useSearchGrounding`, `groundingSources`, `groundingTrace`, `voiceName`, `imageQuality` (`'high'` default), `videoClipDuration` (`'auto' | '5s' | '8s' | '12s' | '15s'`), `styleProfile`, `referenceSheetImage`, `musicPrompt`, `musicAudio`, `musicVolume`, `captionMode`, and `scenes: StoryScene[]`.
- **`StoryScene`**: Holds `id`, `index`, `title`, `narrationText`, `translationText`, `visualPrompt`, `motionPrompt`, `backgroundTone`, `referenceMode` (`'auto' | 'full' | 'style-only'`), `lastResolvedReferenceMode` (`'full' | 'style-only'`), `durationSec`, `keyframeImage`, `videoClipUrl`, `videoDurationSec`, `videoRenderedNarrationText`, `videoInteractionId`, `motionMode` (`'cutout-2d' | 'ai-video'`), `narrationAudio`, `recordedNarrationText`, `narrationDurationSec`, and independent per-asset status/error flags (`idle | generating | ready | error`).

### Interactive Component & State Mapping

- **Pilot Switcher & Custom Story Modal**: Switching stories loads the project from IndexedDB (falling back to pre-authored pilot templates with pre-generated collage covers); resetting a pilot restores its clean template. Submitting a custom story creates a new `StoryProject`, persists it, and navigates directly to Stage 1.
- **Stage 1 Story & Voice**: **Generate Storyboard** calls `POST /api/pipeline/storyboard` (clearing stale Stage 2 reference sheets whenever `characterBible` changes); **Generate Voiceovers & Lock Beats** records WAV narration (`POST /api/pipeline/narration`), trims trailing silence to measure exact duration, and automatically splits/re-records any beat over `14.0s` via `POST /api/pipeline/split-beat`.
- **Stage 2 Style Bible**: Updating paper texture, edge style, backdrop board, Character Cutout Construction Guide, Art Direction Notes, or swatch hex/usage mutates `styleProfile`; clicking **Generate Reference Sheet** calls `POST /api/pipeline/style-sheet` to produce a portrait + full-body character plate for Stage 3.
- **Stage 3 Keyframe Workbench**: **Generate Missing** / **Regenerate All** auto-generates a missing Stage 2 reference sheet first and runs an `AbortController`-backed sequential queue passing both the Stage 2 sheet and the previous character scene’s keyframe to `POST /api/pipeline/keyframe`, with fullscreen lightbox inspection.
- **Stage 4 AI Cutout Animation**: Each beat provides a hybrid motion switch (`2D Cutout Motion` | `AI Video Clip`), exact-duration (`3s`–`15s`) **Render AI Video** (`POST /api/pipeline/animate`) conditioned on keyframe, visual framing, motion choreography, and voiceover script, plus an inline voiceover re-record & auto-split safety net.
- **Stage 5 Screening Room & Audio Mix**: Drives a `requestAnimationFrame` loop over the `1280×720` `<canvas>` with `0.9s` scene dissolves, smoothly crossfaded bilingual captions, `0.25s` narration pre-roll, live-adjustable **Acoustic Storybook Soundtrack** (`POST /api/pipeline/music`) with automatic ducking, a **`3.5s` archival closing plate (*"完 · THE END"*)** with smooth music fade-out, and `MediaRecorder` `.webm` file download.

### Repository Layout

- `server.ts` — Express full-stack server mounting `/api/pipeline/*` routes and Vite dev middleware (or static `dist/` in production) on port `3000`.
- `server/geminiPipeline.ts` — Server-only `@google/genai` client, `compileCarleStyleBlock`, multimodal reference resolver, Interactions API video runner, TTS narration, and Lyria music streaming.
- `src/data/pilotStories.ts` — Pre-authored bilingual templates and starter beats for the four pilot stories plus bespoke tissue-paper cover artwork paths in `src/assets/images/`.
- `src/utils/cinemaEngine.ts` — `1280×720` HTML5 Canvas storybook compositor (2D cutout stepped motion + `<video>` playback + bilingual caption scrims) and Web Audio `MediaRecorder` `.webm` exporter.
- `src/utils/projectStorage.ts` — Browser IndexedDB persistence layer (`paperwing-studio-db`).
- `src/utils/apiClient.ts` — Typed frontend fetch helpers and WAV/MP3 duration measurement.
- `src/components/` — `TopBar`, `PilotGallery`, `PipelineRail`, `CustomStoryModal`, `StageStoryBeats`, `StageStyleBible`, `StageKeyframes`, `StageMotionAudio`, and `StageScreeningRoom`.

---

## 5. Visual Identity, Layout & Accessibility

- **Aesthetic Direction**: *Printmaker’s Monograph & Picture-Book Atelier* — a sunlit, gallery-quiet studio interface where vivid hand-painted collage artwork supplies primary color and warmth, framed by restrained editorial typography and clean architectural hairlines.
- **60-30-10 Color Discipline**:
  - *60% Neutral Canvas*: Archival studio paper off-white (`#FAFAF8`, `--color-canvas`) and pure white artwork frames (`#FFFFFF`, `--color-surface`).
  - *30% Structural Surfaces*: Soft parchment trays (`#F2F0EB`, `--color-surface-muted`), crisp 1px warm-stone hairlines (`#E4E1DA`, `--color-border-hairline`), and deep charcoal ink (`#18181B` primary ink, `#57534E` muted metadata).
  - *10% Focal Accent*: Hand-painted Cinnabar Red (`#D63A2A`, `--color-cinnabar`) reserved strictly for primary actions and active stages, paired with Botanical Leaf Green (`#2B7A4B`, `--color-leaf`) strictly alongside explicit text labels for completed states.
- **Typography (2+1 Rule)**:
  - *Display & Story Titles*: `Fraunces` paired with `Noto Serif SC` (`text-wrap: balance`).
  - *Workspace UI & Captions*: `Plus Jakarta Sans` paired with `Noto Sans SC`.
  - *Timecodes, Scene Indices & Counters*: `IBM Plex Mono` with strict `tabular-nums`.
- **Layout & Restraint Rules**:
  - Strict one-row, three-zone Top Bar (`Paperwing Studio` wordmark — 4 single-line links — `New Custom Story` CTA).
  - Left-hand `260px` Pipeline Rail displaying active story switcher, numbered stages (`01`–`05`) with tabular progress ratios, and painted paper palette strip.
  - Zero static metadata pills (metadata rendered as unboxed text separated by `·`), single-level elevation, no nested cards within cards, and no decorative status dots.
- **Motion & Feedback**: Smooth `<= 200ms` transitions for stage switches and controls, clear per-asset loading overlays, inline retryable error messages, and `prefers-reduced-motion` compliance.
