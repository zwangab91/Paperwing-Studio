import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  GroundingSource,
  ImageQualityTier,
  ReferenceMode,
  SceneMusicMood,
  StoryLanguage,
  StyleProfile,
  VoiceName,
} from '../src/types/studio.ts';

function getAiClient(apiVersion?: 'v1' | 'v1beta'): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please attach your Gemini API key in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isV1BetaRequiredError(error: unknown): boolean {
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return msg.includes('v1beta') || msg.includes('404') || msg.includes('not_found') || msg.includes('not found');
}

async function withV1BetaFallback<T>(run: (ai: GoogleGenAI) => Promise<T>): Promise<T> {
  try {
    return await run(getAiClient('v1beta'));
  } catch (err) {
    if (isV1BetaRequiredError(err)) {
      return await run(getAiClient('v1'));
    }
    throw err;
  }
}

export function formatGeminiError(error: unknown): { status: number; message: string } {
  const rawMessage = error instanceof Error ? error.message : String(error);
  const lower = rawMessage.toLowerCase();

  if (lower.includes('permission_denied') || lower.includes('api_key_invalid') || lower.includes('403')) {
    return {
      status: 403,
      message:
        'Gemini API access denied or invalid key. Please verify your billing-enabled API key in Settings > Secrets.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {
      status: 429,
      message:
        'Gemini API quota reached or paid key required for this media model. Check your billing-enabled key in Settings > Secrets and try again.',
    };
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return {
      status: 404,
      message: `Model or resource not found: ${rawMessage}`,
    };
  }
  return {
    status: 500,
    message: rawMessage || 'Unexpected Gemini pipeline error.',
  };
}

export function compileCarleStyleBlock(
  styleProfile: StyleProfile,
  options?: { includeCharacterBible?: boolean }
): string {
  const includeCharacterBible = options?.includeCharacterBible !== false;

  const textureMap: Record<StyleProfile['paperTexture'], string> = {
    delicate:
      'translucent watercolor-washed tissue paper with light visible brush bristles and delicate paper fibers',
    'rich-acrylic':
      'hand-painted acrylic tissue paper with rich layered brushstrokes, sponge-stamped mottling, and comb-scraped surface grain',
    'heavy-impasto':
      'bold, thickly painted gouache-and-acrylic tissue paper with dramatic dry-brush streaks, bold speckled sponge textures, and tactile fiber ridges',
  };

  const edgeMap: Record<StyleProfile['edgeStyle'], string> = {
    'crisp-scissor': 'crisp, slightly imperfect hand-cut scissor edges with subtle layered paper overlap',
    'hand-torn-deckle': 'organic hand-torn deckle tissue edges revealing fine pale paper fibers along overlaps',
  };

  const backdropMap: Record<StyleProfile['backdropStyle'], string> = {
    'archival-cream':
      'edge-to-edge full-bleed matte archival cream-white studio paper background extending completely to all four borders',
    'painted-wash':
      'edge-to-edge full-bleed hand-painted atmospheric tissue-paper sky wash extending completely to all four borders',
    'storybook-mixed':
      'edge-to-edge full-bleed archival cream-white paper for daylight scenes and edge-to-edge full-bleed layered painted tissue paper for dusk or night',
  };

  const swatches = includeCharacterBible
    ? (styleProfile.palette || []).map((s) => `${s.name} (${s.hex}) for ${s.usage}`).join('; ')
    : (styleProfile.palette || []).map((s) => s.hex).filter(Boolean).join(', ');

  return [
    'ART STYLE — ERIC CARLE "THE VERY HUNGRY CATERPILLAR" PICTURE-BOOK COLLAGE:',
    `- Medium: Flat 2D hand-crafted collage made exclusively from ${textureMap[styleProfile.paperTexture]}.`,
    `- Cutout craft: ${edgeMap[styleProfile.edgeStyle]}, glued onto flat illustration board with translucent color overlap where tissue pieces cross.`,
    `- Backdrop: ${backdropMap[styleProfile.backdropStyle]}.`,
    includeCharacterBible && styleProfile.characterBible
      ? `- Character Design Lookup (apply ONLY to characters explicitly mentioned in the scene composition; never insert unmentioned characters): ${styleProfile.characterBible}.`
      : '',
    swatches
      ? includeCharacterBible
        ? `- Painted paper swatch palette: ${swatches}.`
        : `- Painted paper pigment hex palette (use colors naturally for this scene only): ${swatches}.`
      : '',
    includeCharacterBible && styleProfile.styleNotes
      ? `- Art direction notes: ${styleProfile.styleNotes}`
      : '',
    '- Strict constraints: Edge-to-edge full-bleed 16:9 2D children’s picture-book collage illustration ONLY. Absolutely NO picture frames, NO painted borders, NO white/cream margins framing dark skies, NO blank rectangular background voids, NO 3D CGI, NO glossy plastic rendering, NO digital airbrush gradients, NO photographic realism, NO text, NO letters, NO captions, NO watermarks.',
  ]
    .filter(Boolean)
    .join('\n');
}

async function resolveImageToInlineData(
  imageInput: string
): Promise<{ data: string; mimeType: string } | null> {
  if (!imageInput) return null;

  if (imageInput.startsWith('data:')) {
    const match = imageInput.match(/^data:([^;]+);base64,(.+)$/);
    if (!match) return null;
    return { mimeType: match[1], data: match[2] };
  }

  // Allow safely loading generated pilot assets stored inside src/assets/images/
  if (imageInput.startsWith('/src/assets/images/')) {
    const assetsRoot = path.resolve(process.cwd(), 'src/assets/images');
    const candidate = path.resolve(process.cwd(), imageInput.slice(1));
    if (!candidate.startsWith(assetsRoot + path.sep)) {
      return null;
    }
    const buffer = await fs.readFile(candidate);
    const ext = path.extname(candidate).toLowerCase();
    const mimeType = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    return { mimeType, data: buffer.toString('base64') };
  }

  return null;
}

export async function generateStoryboard(params: {
  title: string;
  nativeTitle: string;
  language: StoryLanguage;
  sourceText: string;
  useSearchGrounding?: boolean;
}) {
  let verifiedFacts = '';
  const groundingSources: GroundingSource[] = [];

  if (params.useSearchGrounding) {
    const researchResponse = await withV1BetaFallback((ai) =>
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Verify the canonical source text, physical character descriptions, colors, species, and plot details for the story "${params.title}" (${params.nativeTitle}).
User draft manuscript:
${params.sourceText}

Summarize exact canonical facts (including original classical quotes if it is a myth or folktale, exact character appearance details such as colors/anatomy/clothing, and any inaccuracies in the draft that should be corrected). Keep the fact sheet concise and factual.`,
        config: {
          tools: [{ googleSearch: {} }],
        },
      })
    );

    verifiedFacts = (researchResponse.text ?? '').trim();
    const chunks = researchResponse.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
    const seenUris = new Set<string>();
    for (const chunk of chunks) {
      const uri = chunk.web?.uri;
      const title = chunk.web?.title;
      if (uri && !seenUris.has(uri)) {
        seenUris.add(uri);
        groundingSources.push({
          title: title || uri,
          uri,
        });
      }
    }
  }

  const systemInstruction = `You are a master children's picture-book director adapting stories into animated 2D paper-collage films in the exact artistic spirit of Eric Carle's "The Very Hungry Caterpillar" (Illuminated Films adaptation).
Break the provided story into as many poetic, visually distinct beats as needed so that EVERY single beat fits comfortably inside one continuous 6–11 second animated shot (strictly under the 15s single-shot limit).
- CRITICAL SHOT-PACING RULE: Each beat becomes one animated shot. Keep each scene's narrationText crisp and lyrical so it reads aloud in 6–11 seconds (roughly 12–24 English words or 18–36 Chinese characters per beat — NEVER long multi-sentence paragraphs). Place scene cuts right at major story reveals, transformations, or location shifts so visual cuts sync naturally with the narration. Always give the final beat a warm, resonant picture-book closing cadence rather than ending abruptly mid-action.
- CRITICAL CHARACTER CAST & IDENTITY LOCK: Extract EVERY distinct recurring character OR distinct transformation form into the structured "characters" array as its own entry with a short kebab-case id (for example, create separate entries for distinct cast members as well as separate entries for pre-transformation and post-transformation forms). In each character's "description" (and combined in characterBible), explicitly lock IMMUTABLE visual anchors relevant to that subject: exact species/anatomy and build, apparent age, facial features, hair/headwear or surface markings/patterns, exact color palette, attire/garment cut, and recurring signature props. Across EVERY scene's visualPrompt where a character appears (regardless of lighting, weather, or camera angle), explicitly repeat their defining visual anchors so their silhouette, markings, colors, and attire never drift between scenes.
- CRITICAL PER-SCENE CHARACTER TAGGING ("characterIds"): On EVERY scene, set "characterIds" to the EXACT list of IDs from the "characters" array that visibly appear in that scene's visualPrompt. Use [] (empty array) for pure landscape, environment, or object-only scenes where none of the cast characters visibly appear. NEVER tag a post-transformation form in a pre-transformation scene or vice versa!
- CRITICAL BACKDROP & LIGHTING CONTINUITY: Consecutive beats happening in the same sequence or time of day MUST share the same backgroundTone and cohesive sky/palette lighting. Never abruptly cut from a saturated painted dusk or night backdrop to a stark blank white studio backdrop on consecutive beats unless the story genuinely shifts time or setting.
- CRITICAL KEYFRAME-TO-MOTION START-STATE LOCK: Each scene's visualPrompt becomes Frame 0—the exact opening still illustration that AI animation begins from. Therefore, visualPrompt MUST strictly depict the exact START pose and world state of motionPrompt—NEVER the Middle or End outcome! For example, if motionPrompt describes a subject starting in one pose/location, performing an action in the middle, and ending in a new state or transformation, visualPrompt MUST depict the exact opening pose and un-transformed starting state.
- CRITICAL EXPRESSIVE MOTION CHOREOGRAPHY: Write each scene's motionPrompt in vivid, concrete ENGLISH describing a real Start -> Middle -> End articulated 2D physical action (expressive body posture, jointed limb or appendage movement, head turns, facial expressions, and moving environmental paper layers appropriate to the scene) matching what narrationText describes. NEVER write vague passive descriptions like "gentle cutout motion" or "camera slowly pans".
- CRITICAL EMOTIONAL ACT SCORING: Assign every scene a musicMood matching its dramatic emotion:
  * "heroic-warm" — curious openings, wonder, lively journey, determined action
  * "somber-tense" — danger, hardship, exhaustion, sorrow, quiet sacrifice, suspense
  * "joyful-finale" — blooming transformation, peaceful reunion, radiant resolution
  Also craft musicCuePrompts with 3 cohesive instrumental Lyria prompts sharing the same core storybook acoustic ensemble suited to the story's cultural setting and tone, tailored to each mood so the score shifts emotionally with the story.
- Keep narrationText warm, rhythmic, and read-aloud friendly in the story's native language (${params.language === 'zh' ? 'Simplified Mandarin Chinese' : 'English'})—this single script is used for both voiceover narration and native on-screen captions.
- Provide translationText as the natural ${params.language === 'zh' ? 'English' : 'Simplified Chinese'} translation of narrationText for bilingual subtitles.
- Write visualPrompt in vivid, concrete ENGLISH describing full-bleed edge-to-edge 16:9 cut-paper shapes, hand-painted acrylic tissue-paper textures, scissor-cut edges, and composition (never mention picture-frame borders or margins).
- Keep styleNotes focused ONLY on paper textures, backdrops, lighting, and landscape motifs (do not repeat character anatomy in styleNotes).
- If a Verified Canonical Fact Sheet is provided below, strictly honor its exact physical descriptions (species, anatomy, silhouette, color markings, attire, key props) across narrationText, translationText, characters, characterBible, palette, and every visualPrompt—correcting any contradictions in the draft.
- Set referenceMode to "full" whenever characterIds is non-empty, and "style-only" whenever characterIds is empty ([]).
- Suggest 5 cohesive painted tissue-paper color swatches and a gentle 30-second acoustic storybook chamber music prompt (instrumental only, no vocals).`;

  const promptBeforeGrounding = [
    `Story Title: ${params.title} (${params.nativeTitle})`,
    `Native Language: ${params.language === 'zh' ? 'Chinese (Mandarin)' : 'English'}`,
    '',
    'Source Story:',
    params.sourceText,
  ].join('\n');

  const promptAfterGrounding = verifiedFacts
    ? [
        promptBeforeGrounding,
        '',
        'Verified Canonical Fact Sheet (from Google Search):',
        verifiedFacts,
      ].join('\n')
    : promptBeforeGrounding;

  const response = await withV1BetaFallback((ai) =>
    ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: promptAfterGrounding,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            characters: {
              type: Type.ARRAY,
              description:
                'List of distinct recurring characters or distinct transformation forms so each receives its own dedicated cut-paper reference sheet.',
              items: {
                type: Type.OBJECT,
                properties: {
                  id: {
                    type: Type.STRING,
                    description: 'Short lowercase kebab-case identifier (e.g., "protagonist", "companion", "transformed-form").',
                  },
                  name: {
                    type: Type.STRING,
                    description: 'Concise display name for this character or form.',
                  },
                  role: {
                    type: Type.STRING,
                    description: 'Brief story role (e.g., "Main protagonist", "Supporting character", "Transformed form").',
                  },
                  description: {
                    type: Type.STRING,
                    description:
                      'Detailed immutable cut-paper construction guide for THIS character alone (exact species/anatomy, proportions, apparent age, facial features, color markings, hair/surface features, attire, and signature props).',
                  },
                },
                required: ['id', 'name', 'role', 'description'],
              },
            },
            characterBible: {
              type: Type.STRING,
              description:
                'Combined Eric Carle cut-paper character construction guide summarizing all recurring characters.',
            },
            styleNotes: {
              type: Type.STRING,
              description: 'Concise art-direction notes for paper backdrops, lighting, and signature visual motifs.',
            },
            musicPrompt: {
              type: Type.STRING,
              description:
                'Instrumental 30-second gentle acoustic storybook chamber music prompt for Lyria (no vocals).',
            },
            musicCuePrompts: {
              type: Type.OBJECT,
              description:
                'Three cohesive instrumental Lyria prompts sharing the same core storybook acoustic ensemble for warm/adventurous beats, somber/tense beats, and joyful/uplifting finale beats.',
              properties: {
                heroicWarm: { type: Type.STRING },
                somberTense: { type: Type.STRING },
                joyfulFinale: { type: Type.STRING },
              },
              required: ['heroicWarm', 'somberTense', 'joyfulFinale'],
            },
            palette: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  hex: { type: Type.STRING },
                  usage: { type: Type.STRING },
                },
                required: ['name', 'hex', 'usage'],
              },
            },
            scenes: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  narrationText: { type: Type.STRING },
                  translationText: {
                    type: Type.STRING,
                    description:
                      params.language === 'zh'
                        ? 'Natural English translation of narrationText for bilingual subtitles.'
                        : 'Natural Simplified Chinese translation of narrationText for bilingual subtitles.',
                  },
                  visualPrompt: { type: Type.STRING },
                  motionPrompt: { type: Type.STRING },
                  backgroundTone: {
                    type: Type.STRING,
                    description: 'One of: daylight-paper, moonlit-indigo, warm-dusk',
                  },
                  musicMood: {
                    type: Type.STRING,
                    description: 'One of: heroic-warm, somber-tense, joyful-finale',
                  },
                  characterIds: {
                    type: Type.ARRAY,
                    description:
                      'Exact list of ids from the top-level "characters" array that visibly appear in this scene’s visualPrompt. Use [] for scenery/object-only beats.',
                    items: { type: Type.STRING },
                  },
                  referenceMode: {
                    type: Type.STRING,
                    description:
                      'Use "full" when characterIds is non-empty, or "style-only" when characterIds is empty ([]).',
                  },
                  durationSec: { type: Type.INTEGER },
                },
                required: [
                  'title',
                  'narrationText',
                  'translationText',
                  'visualPrompt',
                  'motionPrompt',
                  'backgroundTone',
                  'musicMood',
                  'characterIds',
                  'referenceMode',
                  'durationSec',
                ],
              },
            },
          },
          required: [
            'characters',
            'characterBible',
            'styleNotes',
            'musicPrompt',
            'musicCuePrompts',
            'palette',
            'scenes',
          ],
        },
      },
    })
  );

  const rawText = (response.text ?? '').trim();
  if (!rawText) {
    throw new Error('Story director returned an empty response.');
  }
  const parsed = JSON.parse(rawText);

  const parsedCharacters: Array<{
    id: string;
    name: string;
    role: string;
    description: string;
  }> = Array.isArray(parsed.characters)
    ? parsed.characters
        .filter((c: unknown) => Boolean(c && typeof c === 'object'))
        .map(
          (
            c: { id?: string; name?: string; role?: string; description?: string },
            idx: number
          ) => {
            const rawId = String(c.id || c.name || `character-${idx + 1}`)
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/^-|-$/g, '');
            return {
              id: rawId || `character-${idx + 1}`,
              name: String(c.name || `Character ${idx + 1}`).trim(),
              role: String(c.role || 'Story character').trim(),
              description: String(c.description || '').trim(),
            };
          }
        )
    : [];

  const validCharacterIds = new Set(parsedCharacters.map((c) => c.id));

  // Automatically enforce the 15s single-shot ceiling right in Stage 1 so beats never need manual splitting later
  const rawScenes: Array<{
    title: string;
    narrationText: string;
    translationText: string;
    visualPrompt: string;
    motionPrompt: string;
    backgroundTone: 'daylight-paper' | 'moonlit-indigo' | 'warm-dusk';
    musicMood?: SceneMusicMood;
    characterIds?: string[];
    referenceMode?: ReferenceMode;
    durationSec: number;
  }> = Array.isArray(parsed.scenes)
    ? parsed.scenes.map(
        (scene: {
          title: string;
          narrationText: string;
          translationText: string;
          visualPrompt: string;
          motionPrompt: string;
          backgroundTone: 'daylight-paper' | 'moonlit-indigo' | 'warm-dusk';
          musicMood?: SceneMusicMood;
          characterIds?: string[];
          referenceMode?: ReferenceMode;
          durationSec: number;
        }) => {
          const cleanIds = Array.isArray(scene.characterIds)
            ? Array.from(
                new Set(
                  scene.characterIds
                    .map((id) =>
                      String(id || '')
                        .toLowerCase()
                        .replace(/[^a-z0-9]+/g, '-')
                        .replace(/^-|-$/g, '')
                    )
                    .filter((id) => validCharacterIds.has(id))
                )
              )
            : [];
          return {
            ...scene,
            characterIds: cleanIds,
            referenceMode: cleanIds.length > 0 ? 'full' : 'style-only',
          };
        }
      )
    : [];

  const normalizedScenes: typeof rawScenes = [];
  for (const scene of rawScenes) {
    const estSec = estimateSpeechSecondsServer(scene.narrationText || '', params.language);
    if (estSec > 13.8) {
      try {
        const parts = Math.max(2, Math.min(5, Math.ceil(estSec / 10)));
        const split = await splitStoryBeat({
          storyTitle: params.title,
          language: params.language,
          characterBible: parsed.characterBible || '',
          characters: parsedCharacters,
          targetParts: parts,
          scene: {
            title: scene.title,
            narrationText: scene.narrationText,
            translationText: scene.translationText || '',
            visualPrompt: scene.visualPrompt,
            motionPrompt: scene.motionPrompt,
            backgroundTone:
              scene.backgroundTone === 'moonlit-indigo' || scene.backgroundTone === 'warm-dusk'
                ? scene.backgroundTone
                : 'daylight-paper',
            musicMood:
              scene.musicMood === 'somber-tense' || scene.musicMood === 'joyful-finale'
                ? scene.musicMood
                : 'heroic-warm',
            characterIds: scene.characterIds,
          },
        });
        normalizedScenes.push(...split.beats);
        continue;
      } catch {
        // Fall through to keep original scene if splitting fails
      }
    }
    normalizedScenes.push(scene);
  }

  return {
    ...parsed,
    characters: parsedCharacters,
    scenes: normalizedScenes,
    groundingNotes: verifiedFacts,
    groundingSources,
    promptBeforeGrounding,
    promptAfterGrounding,
  };
}

export async function extractStoryCast(params: {
  storyTitle: string;
  characterBible: string;
  scenes: Array<{
    id: string;
    title: string;
    narrationText: string;
    visualPrompt: string;
  }>;
}) {
  const scenesSummary = params.scenes
    .map(
      (s, i) =>
        `Scene ${i + 1} (sceneId="${s.id}"): ${s.title}\n  Narration: ${s.narrationText}\n  Visual Prompt: ${s.visualPrompt}`
    )
    .join('\n\n');

  const response = await withV1BetaFallback((ai) =>
    ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Analyze this picture-book storyboard for "${params.storyTitle}" and extract its structured Cast List + exact per-scene character tagging so every recurring character or distinct transformation form receives its own dedicated Eric Carle cut-paper reference sheet.

Existing Character Bible:
${params.characterBible || '(none)'}

Storyboard Scenes:
${scenesSummary}

Rules:
- Create a separate character entry for EVERY distinct recurring character OR distinct transformation form (e.g., separate entries for different cast members, as well as separate entries for pre-transformation and post-transformation forms).
- Give each character a concise kebab-case id, clear display name, brief role, and an immutable cut-paper construction description locking all defining visual anchors (species/anatomy, proportions, apparent age, facial features, hair/surface markings, exact colors, attire, and recurring props).
- For EVERY scene in the input, output its exact sceneId and the exact array of characterIds that visibly appear in that scene's visualPrompt (or [] if no cast character visibly appears).`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            characters: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  name: { type: Type.STRING },
                  role: { type: Type.STRING },
                  description: { type: Type.STRING },
                },
                required: ['id', 'name', 'role', 'description'],
              },
            },
            sceneTags: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  sceneId: { type: Type.STRING },
                  characterIds: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                },
                required: ['sceneId', 'characterIds'],
              },
            },
          },
          required: ['characters', 'sceneTags'],
        },
      },
    })
  );

  const rawText = (response.text ?? '').trim();
  if (!rawText) {
    throw new Error('Could not extract cast list from storyboard.');
  }
  const parsed = JSON.parse(rawText);
  const characters: Array<{ id: string; name: string; role: string; description: string }> =
    Array.isArray(parsed.characters)
      ? parsed.characters.map(
          (
            c: { id?: string; name?: string; role?: string; description?: string },
            idx: number
          ) => {
            const cleanId = String(c.id || c.name || `character-${idx + 1}`)
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/^-|-$/g, '');
            return {
              id: cleanId || `character-${idx + 1}`,
              name: String(c.name || `Character ${idx + 1}`).trim(),
              role: String(c.role || 'Story character').trim(),
              description: String(c.description || '').trim(),
            };
          }
        )
      : [];

  const validIds = new Set(characters.map((c) => c.id));
  const sceneTags: Record<string, string[]> = {};
  if (Array.isArray(parsed.sceneTags)) {
    for (const tag of parsed.sceneTags as Array<{ sceneId?: string; characterIds?: string[] }>) {
      if (!tag?.sceneId) continue;
      sceneTags[tag.sceneId] = Array.isArray(tag.characterIds)
        ? Array.from(
            new Set(
              tag.characterIds
                .map((id) =>
                  String(id || '')
                    .toLowerCase()
                    .replace(/[^a-z0-9]+/g, '-')
                    .replace(/^-|-$/g, '')
                )
                .filter((id) => validIds.has(id))
            )
          )
        : [];
    }
  }

  return { characters, sceneTags };
}

export async function generateStyleSheet(params: {
  title: string;
  styleProfile: StyleProfile;
  imageQuality: ImageQualityTier;
  character?: {
    id: string;
    name: string;
    role: string;
    description: string;
  };
  styleAnchorImage?: string;
}) {
  const model =
    params.imageQuality === 'high' ? 'gemini-nano-banana-2.1' : 'gemini-3.1-flash-lite-image';

  const isDedicatedCharacter = Boolean(params.character && params.character.description.trim());
  const styleBlock = compileCarleStyleBlock(params.styleProfile, {
    includeCharacterBible: !isDedicatedCharacter,
  });

  const anchorData =
    isDedicatedCharacter && params.styleAnchorImage
      ? await resolveImageToInlineData(params.styleAnchorImage)
      : null;

  const prompt = isDedicatedCharacter
    ? [
        anchorData
          ? 'PAPER CRAFT STYLE ANCHOR ONLY: The attached reference plate is from another cast member in the SAME picture book. Match ONLY its exact hand-painted acrylic tissue-paper texture, brushstroke weight, scissor-cut edge craft, and archival cream paper tone. Do NOT copy the attached character’s species, face, clothing, or silhouette—illustrate ONLY the new character described below.'
          : '',
        `Create a horizontal 16:9 picture-book character design & visual development reference sheet strictly for ONE character — "${params.character!.name}" (${params.character!.role}) from "${params.title}" — laid out cleanly on matte archival cream-white illustration paper.`,
        `CHARACTER SPECIFICATION (STRICTLY ILLUSTRATE ONLY THIS CHARACTER): ${params.character!.description}`,
        'On the left: a clear front-facing head-and-shoulders portrait of this exact character locking their exact head shape, facial features, apparent age, hair or surface markings, and exact color palette.',
        'In the center: a full-body standing pose of this exact character with their exact proportions, silhouette, attire or body markings, and signature props crafted as hand-painted acrylic tissue-paper cutouts.',
        'Along the right edge: five hand-painted rectangular acrylic tissue-paper texture swatches showing visible bristle strokes, sponge mottling, and comb-scraped paper grain matching the story palette.',
        'STRICT RULE: Show ONLY this single character (NEVER include any other characters, secondary figures, or alternate transformation forms from the story). No text labels, no letters, no numbers, no borders, no frames.',
        '',
        styleBlock,
      ]
        .filter((line) => line !== undefined && (line === '' || line.trim().length > 0))
        .join('\n')
    : `Create a horizontal 16:9 picture-book character design & visual development reference sheet for "${params.title}" laid out cleanly on matte archival cream-white illustration paper.
On the left: a clear front-facing head-and-shoulders portrait of the main protagonist locking exact head shape, facial features, apparent age, hair or surface markings, and exact color palette.
In the center: a full-body standing pose of the main protagonist with their exact proportions, silhouette, attire or body markings, and signature props crafted as hand-painted acrylic tissue-paper cutouts.
Along the right edge: five hand-painted rectangular acrylic tissue-paper texture swatches showing visible bristle strokes, sponge mottling, and comb-scraped paper grain matching the palette.
No text labels, no letters, no numbers, no borders, no frames.

${styleBlock}`;

  const parts: Array<
    | { text: string }
    | { inlineData: { data: string; mimeType: string } }
  > = [];

  if (anchorData) {
    parts.push({
      inlineData: {
        data: anchorData.data,
        mimeType: anchorData.mimeType,
      },
    });
  }
  parts.push({ text: prompt });

  const response = await withV1BetaFallback((ai) =>
    ai.models.generateContent({
      model,
      contents: { parts },
      config: {
        imageConfig: {
          aspectRatio: '16:9',
          ...(model === 'gemini-nano-banana-2.1' ? { imageSize: '1K' } : {}),
        },
      },
    })
  );

  for (const part of response.candidates?.[0]?.content?.parts ?? []) {
    if (part.inlineData?.data) {
      const mimeType = part.inlineData.mimeType || 'image/png';
      return {
        imageDataUrl: `data:${mimeType};base64,${part.inlineData.data}`,
        modelUsed: model,
      };
    }
  }

  throw new Error('No image was returned when generating the collage reference sheet.');
}

async function decideReferenceMode(params: {
  visualPrompt: string;
  characterBible: string;
  refData: { data: string; mimeType: string } | null;
}): Promise<'full' | 'style-only'> {
  try {
    const parts: Array<
      | { text: string }
      | { inlineData: { data: string; mimeType: string } }
    > = [];

    if (params.refData) {
      parts.push({
        inlineData: {
          data: params.refData.data,
          mimeType: params.refData.mimeType,
        },
      });
    }

    parts.push({
      text: `You are deciding whether a storybook scene illustration should attach the character reference sheet and character bible, or use paper-texture-only mode to prevent unwanted character leakage.

${params.refData ? 'Attached image: The project Character Reference Sheet.' : 'No reference sheet image is attached.'}
Character Bible: ${params.characterBible || '(none)'}

Current Scene Visual Prompt:
${params.visualPrompt}

Decision rules:
- Set useCharacterReference to TRUE ONLY if the specific character(s) / form visibly depicted on the reference sheet (and described in the Character Bible) explicitly appear as subjects in the Current Scene Visual Prompt.
- Set useCharacterReference to FALSE if the Current Scene Visual Prompt depicts:
  1. Only landscapes, weather, environments, buildings, or objects;
  2. A pre-transformation form different from the character form shown on the reference sheet;
  3. A post-transformation form different from the character form shown on the reference sheet;
  4. Different characters not depicted on the reference sheet.`,
    });

    const response = await withV1BetaFallback((ai) =>
      ai.models.generateContent({
        model: 'gemini-3.1-flash-lite',
        contents: { parts },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              useCharacterReference: {
                type: Type.BOOLEAN,
                description:
                  'True ONLY if the exact character form shown on the reference sheet explicitly appears in the scene visual prompt.',
              },
            },
            required: ['useCharacterReference'],
          },
        },
      })
    );

    const parsed = JSON.parse((response.text ?? '{}').trim());
    return parsed?.useCharacterReference === true ? 'full' : 'style-only';
  } catch {
    return 'full';
  }
}

export async function generateSceneKeyframe(params: {
  storyTitle: string;
  sceneTitle: string;
  visualPrompt: string;
  backgroundTone: 'daylight-paper' | 'moonlit-indigo' | 'warm-dusk';
  styleProfile: StyleProfile;
  imageQuality: ImageQualityTier;
  useCastMode?: boolean;
  characterReferences?: Array<{
    id: string;
    name: string;
    description: string;
    image?: string;
  }>;
  referenceSheetImage?: string;
  previousKeyframeImage?: string;
  referenceMode?: ReferenceMode;
}) {
  const model =
    params.imageQuality === 'high' ? 'gemini-nano-banana-2.1' : 'gemini-3.1-flash-lite-image';

  const backdropCue =
    params.backgroundTone === 'moonlit-indigo'
      ? 'Edge-to-edge full-bleed deep hand-painted midnight indigo and Prussian blue mottled tissue-paper sky extending completely to all four frame borders (NEVER paint a white or cream picture-frame border or margin around the dark sky).'
      : params.backgroundTone === 'warm-dusk'
        ? 'Edge-to-edge full-bleed warm translucent bands of amber, apricot, and rose painted tissue paper extending completely to all four frame borders (NEVER draw a picture-frame margin or blank cutout box).'
        : 'Edge-to-edge full-bleed bright matte archival cream-white paper background extending evenly across 100% of the 16:9 canvas with zero borders, frames, or rectangular cutout voids.';

  const parts: Array<
    | { text: string }
    | { inlineData: { data: string; mimeType: string } }
  > = [];

  let resolvedReferenceMode: 'full' | 'style-only' = 'full';
  let prompt = '';

  if (params.useCastMode) {
    // Dedicated per-character reference sheet pipeline:
    // Attach ONLY the reference sheets & construction descriptions of characters tagged on this scene!
    const taggedChars = Array.isArray(params.characterReferences) ? params.characterReferences : [];
    const hasTaggedCast = taggedChars.length > 0;
    resolvedReferenceMode = hasTaggedCast ? 'full' : 'style-only';

    const attachedSheetDescriptions: string[] = [];
    let imageCounter = 0;

    for (const charRef of taggedChars) {
      if (charRef.image) {
        const resolved = await resolveImageToInlineData(charRef.image);
        if (resolved) {
          imageCounter += 1;
          parts.push({
            inlineData: {
              data: resolved.data,
              mimeType: resolved.mimeType,
            },
          });
          attachedSheetDescriptions.push(
            `Attached Image ${imageCounter} is the dedicated Stage 2 Character Reference Sheet for "${charRef.name}".`
          );
        }
      }
    }

    const prevKeyframeData = params.previousKeyframeImage
      ? await resolveImageToInlineData(params.previousKeyframeImage)
      : null;

    let prevImageIndex: number | null = null;
    if (prevKeyframeData) {
      imageCounter += 1;
      prevImageIndex = imageCounter;
      parts.push({
        inlineData: {
          data: prevKeyframeData.data,
          mimeType: prevKeyframeData.mimeType,
        },
      });
    }

    const styleBlock = compileCarleStyleBlock(params.styleProfile, {
      includeCharacterBible: false,
    });

    const castLockLines = hasTaggedCast
      ? [
          'ACTIVE SCENE CAST SPECIFICATIONS (STRICTLY LOCK THESE CHARACTERS ONLY):',
          ...taggedChars.map((c) => `- ${c.name}: ${c.description}`),
        ].join('\n')
      : '';

    const referenceInstruction = hasTaggedCast
      ? [
          attachedSheetDescriptions.length > 0
            ? `STRICT PER-CHARACTER IDENTITY LOCK: ${attachedSheetDescriptions.join(' ')} Every tagged subject MUST match their dedicated reference sheet exactly: preserve their exact species/anatomy, proportions, apparent age, facial structure, surface markings/colors, hair or headwear, attire, and signature props without drifting or inventing unmentioned features.`
            : 'STRICT PER-CHARACTER IDENTITY LOCK: Follow the exact Active Scene Cast Specifications below for every tagged subject’s anatomy, proportions, apparent age, facial features, markings/colors, attire, and props.',
          prevImageIndex !== null
            ? `Attached Image ${prevImageIndex} is an earlier scene frame from this exact same film featuring overlapping cast/craft. Match its painted tissue-paper brushwork, color harmony, and character likeness while staging the NEW camera composition and action described below.`
            : '',
        ]
          .filter(Boolean)
          .join(' ')
      : prevImageIndex !== null
        ? `SCENERY-ONLY PAPER CRAFT CONTINUITY: Attached Image ${prevImageIndex} is a reference frame for painted tissue-paper texture and color craft ONLY. This scene has NO cast characters — do NOT copy or insert any characters or creatures from the attached frame.`
        : '';

    const castingRule = hasTaggedCast
      ? `STRICT SUBJECT CASTING RULE: Illustrate ONLY the tagged cast character(s) (${taggedChars.map((c) => c.name).join(', ')}) and environment described in "Scene composition" below. NEVER introduce any untagged characters, creatures, or alternate transformation forms from other scenes.`
      : 'STRICT SUBJECT CASTING RULE (SCENERY ONLY): Illustrate ONLY the landscape, weather, objects, or natural setting explicitly described in "Scene composition" below. Do NOT introduce any characters or creatures.';

    const sceneHeader = hasTaggedCast
      ? `Illustrate a full-bleed edge-to-edge 16:9 storybook scene from "${params.storyTitle}" — "${params.sceneTitle}" filling 100% of the canvas with no borders or margins.`
      : `Illustrate a full-bleed edge-to-edge 16:9 storybook scenery plate titled "${params.sceneTitle}" filling 100% of the canvas with no borders or margins.`;

    prompt = [
      referenceInstruction,
      castingRule,
      castLockLines,
      sceneHeader,
      `Scene composition: ${params.visualPrompt}`,
      `Backdrop guidance: ${backdropCue}`,
      '',
      styleBlock,
    ]
      .filter((line) => line !== undefined && (line === '' || line.trim().length > 0))
      .join('\n');
  } else {
    // Legacy single-sheet pipeline fallback for older saved projects without structured characters[]
    const requestedMode: ReferenceMode =
      params.referenceMode === 'full' || params.referenceMode === 'style-only'
        ? params.referenceMode
        : 'auto';

    const candidateRefData =
      requestedMode !== 'style-only' && params.referenceSheetImage
        ? await resolveImageToInlineData(params.referenceSheetImage)
        : null;

    resolvedReferenceMode =
      requestedMode === 'auto'
        ? await decideReferenceMode({
            visualPrompt: params.visualPrompt,
            characterBible: params.styleProfile?.characterBible || '',
            refData: candidateRefData,
          })
        : requestedMode;

    const isStyleOnly = resolvedReferenceMode === 'style-only';

    const prevKeyframeData = params.previousKeyframeImage
      ? await resolveImageToInlineData(params.previousKeyframeImage)
      : null;

    const styleBlock = compileCarleStyleBlock(params.styleProfile, {
      includeCharacterBible: !isStyleOnly,
    });
    const refData = isStyleOnly ? null : candidateRefData;

    if (refData) {
      parts.push({
        inlineData: {
          data: refData.data,
          mimeType: refData.mimeType,
        },
      });
    }

    if (prevKeyframeData) {
      parts.push({
        inlineData: {
          data: prevKeyframeData.data,
          mimeType: prevKeyframeData.mimeType,
        },
      });
    }

    const referenceInstruction =
      refData && prevKeyframeData
        ? 'STRICT CHARACTER IDENTITY & CONTINUITY LOCK: Attached Image 1 is the Master Character Reference Sheet and Attached Image 2 is an earlier scene frame from this exact same film. Every recurring subject MUST remain identical across both images: preserve their exact species/anatomy, proportions, apparent age, facial structure, surface markings/colors, hair or headwear, attire, and signature props without drifting or inventing unmentioned features. Maintain visual palette and tissue-paper craft continuity with Image 2 while staging the NEW camera composition and action described below.'
        : refData
          ? 'STRICT CHARACTER IDENTITY LOCK: Use the attached Master Character Reference Sheet to preserve the exact anatomy, proportions, apparent age, facial features, surface markings/colors, attire, props, and painted tissue-paper texture for every subject explicitly named in "Scene composition" below.'
          : prevKeyframeData
            ? 'STRICT VISUAL & CHARACTER CONTINUITY LOCK: Attached is an earlier scene frame from this exact same film. Any recurring character appearing in BOTH the attached frame and "Scene composition" below MUST remain identical—strictly preserve their exact anatomy, apparent age, facial features, hair/markings, color palette, and attire while staging the NEW camera composition, lighting, and action described below. Do NOT copy characters from the attached frame if they are NOT mentioned in "Scene composition".'
            : '';

    const castingRule = isStyleOnly
      ? 'STRICT SUBJECT CASTING RULE: Illustrate ONLY the characters, figures, and objects explicitly described in "Scene composition" below. Do NOT introduce any unmentioned characters or creatures.'
      : 'STRICT SUBJECT CASTING RULE: Illustrate ONLY the characters, creatures, and objects explicitly mentioned in "Scene composition" below. NEVER copy or insert unmentioned extra figures from the reference images.';

    const sceneHeader = isStyleOnly
      ? `Illustrate a full-bleed edge-to-edge 16:9 storybook scene titled "${params.sceneTitle}" filling 100% of the canvas with no borders or margins.`
      : `Illustrate a full-bleed edge-to-edge 16:9 storybook scene from "${params.storyTitle}" — "${params.sceneTitle}" filling 100% of the canvas with no borders or margins.`;

    prompt = [
      referenceInstruction,
      castingRule,
      sceneHeader,
      `Scene composition: ${params.visualPrompt}`,
      `Backdrop guidance: ${backdropCue}`,
      '',
      styleBlock,
    ]
      .filter((line) => line !== undefined && (line === '' || line.trim().length > 0))
      .join('\n');
  }

  parts.push({ text: prompt });

  const response = await withV1BetaFallback((ai) =>
    ai.models.generateContent({
      model,
      contents: { parts },
      config: {
        imageConfig: {
          aspectRatio: '16:9',
          ...(model === 'gemini-nano-banana-2.1' ? { imageSize: '1K' } : {}),
        },
      },
    })
  );

  for (const part of response.candidates?.[0]?.content?.parts ?? []) {
    if (part.inlineData?.data) {
      const mimeType = part.inlineData.mimeType || 'image/png';
      return {
        imageDataUrl: `data:${mimeType};base64,${part.inlineData.data}`,
        modelUsed: model,
        resolvedReferenceMode,
      };
    }
  }

  throw new Error('Image model did not return an illustration frame.');
}

function estimateSpeechSecondsServer(text: string, language: StoryLanguage): number {
  const trimmed = text.trim();
  if (!trimmed) return 5;
  if (language === 'zh') {
    const cjkChars = trimmed.replace(/\s+/g, '').length;
    return Math.max(3, Math.ceil(cjkChars / 3.1 + 0.6));
  }
  const words = trimmed.split(/\s+/).filter(Boolean).length;
  return Math.max(3, Math.ceil(words / 2.15 + 0.6));
}

export async function splitStoryBeat(params: {
  storyTitle: string;
  language: StoryLanguage;
  characterBible: string;
  characters?: Array<{ id: string; name: string; role: string; description: string }>;
  targetParts?: number;
  scene: {
    title: string;
    narrationText: string;
    translationText: string;
    visualPrompt: string;
    motionPrompt: string;
    backgroundTone: 'daylight-paper' | 'moonlit-indigo' | 'warm-dusk';
    musicMood?: SceneMusicMood;
    characterIds?: string[];
  };
}) {
  const partsCount = Math.max(2, Math.min(6, Math.round(Number(params.targetParts) || 2)));
  const castRoster =
    params.characters && params.characters.length > 0
      ? params.characters.map((c) => `- ${c.id} (${c.name}): ${c.description}`).join('\n')
      : '';

  const response = await withV1BetaFallback((ai) =>
    ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Split this single storybook scene from "${params.storyTitle}" into exactly ${partsCount} consecutive cinematic picture-book beats so EVERY beat's narration reads cleanly in 6–11 seconds (roughly 18–34 Chinese characters or 12–22 English words, strictly under the 15s single-shot animation limit).

Original Beat Title: ${params.scene.title}
Original Narration (${params.language === 'zh' ? 'Simplified Mandarin Chinese' : 'English'}): ${params.scene.narrationText}
Original Translation: ${params.scene.translationText || '(none)'}
Original Visual Prompt: ${params.scene.visualPrompt}
Original Motion Prompt: ${params.scene.motionPrompt}
Original Backdrop Tone: ${params.scene.backgroundTone}
Original Music Mood: ${params.scene.musicMood || 'heroic-warm'}
Original Scene Cast IDs: ${JSON.stringify(params.scene.characterIds ?? [])}
Character Bible: ${params.characterBible}
${castRoster ? `Available Cast IDs:\n${castRoster}` : ''}

Rules:
- Split the narration cleanly into ${partsCount} balanced segments at natural sentence, clause, or breath boundaries without dropping story meaning.
- Give each beat a complementary full-bleed edge-to-edge 16:9 camera framing/composition (no picture frames or borders) in Eric Carle hand-painted acrylic tissue-paper collage style so the cut between beats feels like turning a storybook page.
- CRITICAL KEYFRAME-TO-MOTION START-STATE LOCK: Every beat's visualPrompt MUST depict the exact START pose/state of its Start -> Middle -> End motionPrompt—NEVER the Middle or End outcome!
- Set characterIds on each split beat to the exact subset of available cast IDs who visibly appear in that beat's visualPrompt (or [] if none).
- Set referenceMode to "full" if characterIds is non-empty (or the primary character appears), otherwise "style-only".
- Set musicMood ("heroic-warm" | "somber-tense" | "joyful-finale") to fit each beat's exact emotional tone.
- Provide matching translationText, visualPrompt, motionPrompt, backgroundTone, musicMood, characterIds, referenceMode, and realistic durationSec (5–11) for all ${partsCount} beats.`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            beats: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  narrationText: { type: Type.STRING },
                  translationText: { type: Type.STRING },
                  visualPrompt: { type: Type.STRING },
                  motionPrompt: { type: Type.STRING },
                  backgroundTone: {
                    type: Type.STRING,
                    description: 'One of: daylight-paper, moonlit-indigo, warm-dusk',
                  },
                  musicMood: {
                    type: Type.STRING,
                    description: 'One of: heroic-warm, somber-tense, joyful-finale',
                  },
                  characterIds: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                  referenceMode: {
                    type: Type.STRING,
                    description: 'One of: full, style-only, auto',
                  },
                  durationSec: { type: Type.INTEGER },
                },
                required: [
                  'title',
                  'narrationText',
                  'translationText',
                  'visualPrompt',
                  'motionPrompt',
                  'backgroundTone',
                  'musicMood',
                  'characterIds',
                  'referenceMode',
                  'durationSec',
                ],
              },
            },
          },
          required: ['beats'],
        },
      },
    })
  );

  const rawText = (response.text ?? '').trim();
  if (!rawText) {
    throw new Error('Story director returned an empty split result.');
  }
  const parsed = JSON.parse(rawText);
  if (!Array.isArray(parsed?.beats) || parsed.beats.length < 2) {
    throw new Error('Could not split this beat into shot-sized scenes.');
  }
  const validIds = new Set((params.characters ?? []).map((c) => c.id));
  const cleanedBeats = parsed.beats.slice(0, partsCount).map(
    (b: {
      title: string;
      narrationText: string;
      translationText: string;
      visualPrompt: string;
      motionPrompt: string;
      backgroundTone: 'daylight-paper' | 'moonlit-indigo' | 'warm-dusk';
      musicMood?: SceneMusicMood;
      characterIds?: string[];
      referenceMode?: ReferenceMode;
      durationSec: number;
    }) => {
      const normalizedIds =
        validIds.size > 0
          ? Array.from(
              new Set(
                (Array.isArray(b.characterIds) ? b.characterIds : params.scene.characterIds ?? [])
                  .map((id) =>
                    String(id || '')
                      .toLowerCase()
                      .replace(/[^a-z0-9]+/g, '-')
                      .replace(/^-|-$/g, '')
                  )
                  .filter((id) => validIds.has(id))
              )
            )
          : undefined;
      return {
        ...b,
        ...(normalizedIds !== undefined ? { characterIds: normalizedIds } : {}),
      };
    }
  );
  return { beats: cleanedBeats };
}

export function normalizeOmniDurationSec(input: unknown): number {
  if (typeof input === 'number' && Number.isFinite(input)) {
    return Math.max(3, Math.min(15, Math.round(input)));
  }
  if (typeof input === 'string') {
    const parsed = parseInt(input.replace(/[^0-9]/g, ''), 10);
    if (Number.isFinite(parsed)) {
      return Math.max(3, Math.min(15, parsed));
    }
  }
  return 6;
}

async function extractVideoDataUrl(
  videoPart: { data?: string; uri?: string; mime_type?: string } | undefined
): Promise<{ videoDataUrl: string; mimeType: string }> {
  if (!videoPart) {
    throw new Error('Video generation completed without returning a video output.');
  }

  if (videoPart.data) {
    const mimeType = videoPart.mime_type || 'video/mp4';
    return {
      videoDataUrl: `data:${mimeType};base64,${videoPart.data}`,
      mimeType,
    };
  }

  if (videoPart.uri) {
    const apiKey = process.env.GEMINI_API_KEY || '';
    const fetched = await fetch(videoPart.uri, {
      headers: apiKey ? { 'x-goog-api-key': apiKey } : undefined,
    });
    if (!fetched.ok) {
      throw new Error(`Failed to retrieve generated video stream (${fetched.status}).`);
    }
    const arrayBuf = await fetched.arrayBuffer();
    const mimeType = videoPart.mime_type || fetched.headers.get('content-type') || 'video/mp4';
    return {
      videoDataUrl: `data:${mimeType};base64,${Buffer.from(arrayBuf).toString('base64')}`,
      mimeType,
    };
  }

  throw new Error('Video output did not include data or a downloadable URI.');
}

export async function generateSceneVideo(params: {
  keyframeImage: string;
  motionPrompt: string;
  visualPrompt?: string;
  narrationText?: string;
  translationText?: string;
  language?: StoryLanguage;
  styleProfile: StyleProfile;
  characterReferences?: Array<{
    id: string;
    name: string;
    description: string;
    image?: string;
  }>;
  durationSec: number;
}) {
  const ai = getAiClient('v1beta');
  const keyframeData = await resolveImageToInlineData(params.keyframeImage);
  if (!keyframeData) {
    throw new Error('A valid scene keyframe image is required before rendering AI video.');
  }

  const safeDurationSec = normalizeOmniDurationSec(params.durationSec);
  const cleanNarration = (params.narrationText || '').trim();
  const cleanTranslation = (params.translationText || '').trim();
  const visualBeatContext =
    params.language === 'zh'
      ? cleanTranslation || cleanNarration
      : cleanNarration || cleanTranslation;
  const narrativeContextLine = visualBeatContext
    ? `Story beat visual context (act out this physical moment purely through visual animation — NEVER generate spoken voiceover, narration, speech, or on-screen text/subtitles; the voiceover is recorded separately): "${visualBeatContext}"`
    : 'AUDIO & TEXT RULE: Generate purely visual animation with no spoken voiceover, dialogue, narration, or on-screen text/subtitles (the voiceover is recorded separately).';

  // Attach tagged Stage 2 character model sheets (up to 4, keeping total <= 5 within Omni Flash's 6-image limit)
  const activeRefs = (params.characterReferences || []).slice(0, 4);
  const inputParts: Array<
    | { type: 'image'; mime_type: string; data: string }
    | { type: 'text'; text: string }
  > = [
    {
      type: 'image',
      mime_type: keyframeData.mimeType,
      data: keyframeData.data,
    },
  ];

  const sheetImageRoleLines: string[] = [];
  let nextImageIndex = 2;
  for (const ref of activeRefs) {
    if (!ref.image) continue;
    const sheetData = await resolveImageToInlineData(ref.image);
    if (!sheetData) continue;
    inputParts.push({
      type: 'image',
      mime_type: sheetData.mimeType,
      data: sheetData.data,
    });
    sheetImageRoleLines.push(
      `- Image ${nextImageIndex}: Character Model Reference Sheet for "${ref.name}" (identity reference ONLY — match this subject's exact anatomy, proportions, colors, surface markings, facial features, attire, and cut-paper silhouette across every angle and pose).`
    );
    nextImageIndex += 1;
  }

  const imageRolesBlock =
    sheetImageRoleLines.length > 0
      ? [
          'IMAGE ROLES (CRITICAL — DO NOT INTERPOLATE TO REFERENCE SHEETS):',
          '- Image 1: The EXACT opening frame (Frame 0) of this continuous full-bleed 16:9 animated shot. Stay inside Image 1’s painted scene, environment, and lighting for the entire clip.',
          ...sheetImageRoleLines,
          '- NEVER cut to, fade into, interpolate toward, or morph the background into the blank cream paper layout or turnaround sheet of Image 2+. Use Image 2+ strictly to keep each subject’s design 100% faithful while moving inside Image 1’s world.',
        ].join('\n')
      : '';

  const characterSpecsBlock =
    activeRefs.length > 0
      ? [
          'ACTIVE CHARACTER MODEL SPECIFICATIONS (LOCK EVERY DETAIL ACROSS THE ENTIRE CLIP):',
          ...activeRefs.map(
            (ref) =>
              `- ${ref.name}: ${(ref.description || '').trim() || 'Match exact visual design from Image 1 and its Character Model Sheet.'}`
          ),
        ].join('\n')
      : params.visualPrompt
        ? `Scene visual grounding (preserve exact character & prop design from Frame 0): ${params.visualPrompt}`
        : '';

  const compiledPrompt = [
    `Animate Image 1 (this exact hand-painted acrylic tissue-paper collage illustration) as ONE continuous, lively ${safeDurationSec}-second animated 2D paper-cutout film shot in the handcrafted stop-motion spirit of classic 2D Eric Carle cut-paper animation.`,
    imageRolesBlock,
    characterSpecsBlock,
    narrativeContextLine,
    `Primary physical action choreography: ${params.motionPrompt}`,
    `DYNAMIC ARTICULATION REQUIREMENT (CRITICAL): Bring the cut-paper subjects and environment genuinely alive across the full ${safeDurationSec} seconds! Articulate jointed paper body parts, posture, gestures, head turns, facial expressions, and moving environmental paper layers appropriate to this scene so the action visibly progresses from Start -> Middle -> End. STRICTLY FORBIDDEN: Do NOT merely pan, zoom, or slide a frozen still image! Do NOT freeze subjects in place, do NOT snap back to the opening pose, do NOT loop, and do NOT cut to a different scene.`,
    'STRICT IDENTITY & FORM CONSISTENCY ACROSS MOTION: Throughout every movement, pose change, angle shift, or direction reversal (including 180° turns), preserve 100% of each subject’s exact species, anatomy, proportions, apparent age, silhouette, facial features, color palette, surface markings, attire, and props from Image 1 and their Character Model Sheet. NEVER morph a character or creature into a different species, archetype, or altered appearance mid-shot, NEVER shift defining colors or markings during turns, NEVER switch to 3D CGI, and NEVER add text, captions, or watermarks.',
  ]
    .filter(Boolean)
    .join('\n');

  inputParts.push({
    type: 'text',
    text: compiledPrompt,
  });

  const interaction = await ai.interactions.create(
    {
      model: 'gemini-omni-1.2-flash',
      api_version: 'v1beta',
      input: inputParts,
      background: false,
      store: false,
      stream: false,
      response_format: {
        type: 'video',
        aspect_ratio: '16:9',
        duration: `${safeDurationSec}s`,
        resolution: '720p',
      },
    },
    { timeout: 300000 }
  );

  const video = await extractVideoDataUrl(interaction.output_video);

  return {
    videoDataUrl: video.videoDataUrl,
    mimeType: video.mimeType,
    interactionId: interaction.id,
    durationSec: safeDurationSec,
  };
}

export async function generateSceneNarration(params: {
  text: string;
  language: StoryLanguage;
  voiceName: VoiceName;
  mood?: SceneMusicMood;
}) {
  const safeVoices: VoiceName[] = ['Kore', 'Zephyr', 'Puck', 'Charon', 'Fenrir'];
  const chosenVoice = safeVoices.includes(params.voiceName) ? params.voiceName : 'Kore';

  const mood: SceneMusicMood =
    params.mood === 'somber-tense' || params.mood === 'joyful-finale'
      ? params.mood
      : 'heroic-warm';

  const styleCue =
    params.language === 'zh'
      ? mood === 'somber-tense'
        ? 'Gentle, hushed, empathetic Mandarin Chinese picture-book storyteller speaking with slightly slower, tender dramatic weight and clear articulation'
        : mood === 'joyful-finale'
          ? 'Warm, uplifted, radiant Mandarin Chinese picture-book storyteller with a gentle, hopeful closing cadence and clear articulation'
          : 'Warm, expressive, naturally paced Mandarin Chinese children’s picture-book storyteller with clear articulation and lively storybook cadence'
      : mood === 'somber-tense'
        ? 'Gentle, hushed, empathetic children’s picture-book narrator speaking slightly slower with tender dramatic weight and calm clarity'
        : mood === 'joyful-finale'
          ? 'Warm, uplifted, radiant children’s picture-book narrator in the classic animated film style with a hopeful, smiling closing cadence'
          : 'Warm, expressive, naturally paced children’s picture-book narrator in the classic animated film style, clear and engaging';

  const response = await withV1BetaFallback((ai) =>
    ai.models.generateContent({
      model: 'gemini-3.8-flash-lite-tts',
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: params.text,
              speechMetadata: {
                style: styleCue,
              },
            },
          ],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: chosenVoice },
          },
        },
      },
    })
  );

  const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  if (!base64Audio) {
    throw new Error('Text-to-speech model did not return audio data.');
  }

  // Unary Gemini 3.8 TTS returns a complete RIFF WAV file (24kHz mono 16-bit).
  return {
    audioDataUrl: `data:audio/wav;base64,${base64Audio}`,
  };
}

export async function generateAcousticMusic(params: {
  musicPrompt: string;
  mood?: SceneMusicMood;
}) {
  const ai = getAiClient('v1beta');

  const moodGuidance =
    params.mood === 'somber-tense'
      ? 'Strictly instrumental acoustic chamber arrangement, hushed tender minor-key phrasing, slow reflective pulse, poignant and restrained beneath voice narration, no bouncy percussion, no singing or vocals.'
      : params.mood === 'joyful-finale'
        ? 'Strictly instrumental acoustic chamber arrangement, warm blooming major-key resolution, uplifting gentle glow suitable beneath voice narration, no singing or vocals.'
        : 'Strictly instrumental acoustic chamber arrangement, soft storybook dynamics suitable beneath voice narration, no singing or vocals.';

  const stream = await ai.models.generateContentStream({
    model: 'lyria-3-clip-preview',
    contents: `${params.musicPrompt} ${moodGuidance}`,
  });

  const audioChunks: Buffer[] = [];
  let mimeType = 'audio/mpeg';
  let notes = '';

  for await (const chunk of stream) {
    const parts = chunk.candidates?.[0]?.content?.parts;
    if (!parts) continue;
    for (const part of parts) {
      if (part.inlineData?.data) {
        if (audioChunks.length === 0 && part.inlineData.mimeType) {
          mimeType = part.inlineData.mimeType;
        }
        audioChunks.push(Buffer.from(part.inlineData.data, 'base64'));
      }
      if (part.text) {
        notes += part.text;
      }
    }
  }

  if (audioChunks.length === 0) {
    throw new Error('Lyria did not return an acoustic soundtrack stream.');
  }

  const audioBase64 = Buffer.concat(audioChunks).toString('base64');
  return {
    audioDataUrl: `data:${mimeType};base64,${audioBase64}`,
    notes: notes.trim(),
  };
}
