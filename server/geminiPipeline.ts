import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  GroundingSource,
  ImageQualityTier,
  ReferenceMode,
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
    'archival-cream': 'clean matte archival cream-white studio illustration board background with generous breathing room',
    'painted-wash': 'soft hand-painted atmospheric tissue-paper sky wash filling the full picture-book spread',
    'storybook-mixed': 'clean archival cream-white board for daylight scenes and rich layered painted tissue paper for dusk or night',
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
    '- Strict constraints: Authentic 2D children’s picture-book collage illustration ONLY. Absolutely NO 3D CGI, NO glossy plastic rendering, NO digital airbrush gradients, NO photographic realism, NO text, NO letters, NO captions, NO watermarks.',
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
- CRITICAL CHARACTER IDENTITY LOCK: In characterBible, explicitly specify IMMUTABLE visual anchors for every recurring character: exact apparent age & build, exact facial hair (explicitly state "clean-shaven" OR exact beard/mustache style — NEVER leave facial hair ambiguous), exact hairstyle & hair color, exact clothing/tunic colors & cut, and exact recurring accessories/companion creatures (exact count, colors, and placement). Across every scene's visualPrompt, NEVER age the character, NEVER add/remove beards, mustaches, or stubble, and NEVER drop or invent companion creatures—show exhaustion, thirst, or emotion strictly through posture, expression, and environment.
- CRITICAL BACKDROP & LIGHTING CONTINUITY: Consecutive beats happening in the same sequence or time of day MUST share the same backgroundTone and cohesive sky/palette lighting. Never abruptly cut from a saturated painted sunset backdrop to a stark blank white studio backdrop on consecutive beats unless the story genuinely shifts time or setting.
- CRITICAL EXPRESSIVE MOTION CHOREOGRAPHY: Write each scene's motionPrompt in vivid, concrete ENGLISH describing a real Start -> Middle -> End articulated 2D physical action (limbs striding/bending/lifting, hands scooping water, wings flapping powerfully, heads turning, cloth/hair streaming, waves surging, clouds drifting, petals swirling) matching what narrationText describes. NEVER write vague passive descriptions like "gentle cutout motion" or "camera slowly pans".
- Keep narrationText warm, rhythmic, and read-aloud friendly in the story's native language (${params.language === 'zh' ? 'Simplified Mandarin Chinese' : 'English'})—this single script is used for both voiceover narration and native on-screen captions.
- Provide translationText as the natural ${params.language === 'zh' ? 'English' : 'Simplified Chinese'} translation of narrationText for bilingual subtitles.
- Write visualPrompt in vivid, concrete ENGLISH describing cut-paper shapes, hand-painted acrylic tissue-paper textures, scissor-cut edges, and composition.
- Keep styleNotes focused ONLY on paper textures, backdrops, lighting, and landscape motifs (do not repeat character anatomy in styleNotes).
- If a Verified Canonical Fact Sheet is provided below, strictly honor its exact physical descriptions (species, silhouette, beak/feet/clothing colors, key props) across narrationText, translationText, characterBible, palette, and every visualPrompt—correcting any contradictions in the draft.
- IMPORTANT for referenceMode: The Stage 2 Character Reference Sheet illustrates the story's primary iconic/transformed protagonist (for example, the Jingwei bird or the caterpillar). Set referenceMode to "style-only" for ANY scene where that primary reference-sheet protagonist does NOT explicitly appear in visualPrompt—including pre-transformation scenes (e.g., young Nüwa before transforming into the Jingwei bird, the egg before hatching), post-transformation scenes, or scenic/storm beats. Only set referenceMode to "full" when that main reference-sheet protagonist explicitly appears in visualPrompt.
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
            characterBible: {
              type: Type.STRING,
              description:
                'Detailed Eric Carle cut-paper character construction guide (shapes, colors, textures) to keep characters consistent across all scenes.',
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
                  referenceMode: {
                    type: Type.STRING,
                    description:
                      'Use "style-only" for any pre-transformation scene (e.g. human Nüwa before becoming the Jingwei bird), post-transformation scene, or scenic beat where the primary reference-sheet character does NOT appear in visualPrompt. Use "full" ONLY when that primary character explicitly appears in visualPrompt.',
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
                  'referenceMode',
                  'durationSec',
                ],
              },
            },
          },
          required: ['characterBible', 'styleNotes', 'musicPrompt', 'palette', 'scenes'],
        },
      },
    })
  );

  const rawText = (response.text ?? '').trim();
  if (!rawText) {
    throw new Error('Story director returned an empty response.');
  }
  const parsed = JSON.parse(rawText);

  // Automatically enforce the 15s single-shot ceiling right in Stage 1 so beats never need manual splitting later
  const rawScenes: Array<{
    title: string;
    narrationText: string;
    translationText: string;
    visualPrompt: string;
    motionPrompt: string;
    backgroundTone: 'daylight-paper' | 'moonlit-indigo' | 'warm-dusk';
    referenceMode?: ReferenceMode;
    durationSec: number;
  }> = Array.isArray(parsed.scenes) ? parsed.scenes : [];

  const normalizedScenes: typeof rawScenes = [];
  for (const scene of rawScenes) {
    const estSec = estimateSpeechSecondsServer(scene.narrationText || '', params.language);
    if (estSec > 14) {
      try {
        const parts = Math.max(2, Math.min(5, Math.ceil(estSec / 10)));
        const split = await splitStoryBeat({
          storyTitle: params.title,
          language: params.language,
          characterBible: parsed.characterBible || '',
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
    scenes: normalizedScenes,
    groundingNotes: verifiedFacts,
    groundingSources,
    promptBeforeGrounding,
    promptAfterGrounding,
  };
}

export async function generateStyleSheet(params: {
  title: string;
  styleProfile: StyleProfile;
  imageQuality: ImageQualityTier;
}) {
  const model =
    params.imageQuality === 'high' ? 'gemini-nano-banana-2.1' : 'gemini-3.1-flash-lite-image';

  const styleBlock = compileCarleStyleBlock(params.styleProfile);
  const prompt = `Create a horizontal 16:9 picture-book character design & visual development reference sheet for "${params.title}" laid out cleanly on matte archival cream-white illustration paper.
On the left: a clear front-facing head-and-shoulders portrait of the main protagonist locking exact facial features, apparent age, facial hair (or clean-shaven face), hairstyle, and skin/feather coloring.
In the center: a full-body standing pose of the main protagonist with their exact outfit, companion creatures (if any), and signature props crafted as hand-painted acrylic tissue-paper cutouts.
Along the right edge: five hand-painted rectangular acrylic tissue-paper texture swatches showing visible bristle strokes, sponge mottling, and comb-scraped paper grain matching the palette.
No text labels, no letters, no numbers, no borders, no frames.

${styleBlock}`;

  const response = await withV1BetaFallback((ai) =>
    ai.models.generateContent({
      model,
      contents: {
        parts: [{ text: prompt }],
      },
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
  1. Only landscapes, weather, ocean waves, buildings, or objects;
  2. A pre-transformation form (e.g., human girl Nüwa before transforming into the Jingwei bird, or an egg before hatching into the caterpillar);
  3. A post-transformation form (e.g., a cocoon, butterfly, or peach grove when the reference sheet shows the caterpillar or giant);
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
  referenceSheetImage?: string;
  previousKeyframeImage?: string;
  referenceMode?: ReferenceMode;
}) {
  const model =
    params.imageQuality === 'high' ? 'gemini-nano-banana-2.1' : 'gemini-3.1-flash-lite-image';

  const requestedMode: ReferenceMode =
    params.referenceMode === 'full' || params.referenceMode === 'style-only'
      ? params.referenceMode
      : 'auto';

  const candidateRefData =
    requestedMode !== 'style-only' && params.referenceSheetImage
      ? await resolveImageToInlineData(params.referenceSheetImage)
      : null;

  const resolvedReferenceMode: 'full' | 'style-only' =
    requestedMode === 'auto'
      ? await decideReferenceMode({
          visualPrompt: params.visualPrompt,
          characterBible: params.styleProfile?.characterBible || '',
          refData: candidateRefData,
        })
      : requestedMode;

  const isStyleOnly = resolvedReferenceMode === 'style-only';

  const prevKeyframeData =
    !isStyleOnly && params.previousKeyframeImage
      ? await resolveImageToInlineData(params.previousKeyframeImage)
      : null;

  const backdropCue =
    params.backgroundTone === 'moonlit-indigo'
      ? 'Use a deep hand-painted midnight indigo and Prussian blue mottled tissue-paper sky backdrop.'
      : params.backgroundTone === 'warm-dusk'
        ? 'Use warm translucent bands of amber, apricot, and rose painted tissue paper across archival cream board.'
        : 'Use a clean, bright matte archival cream-white paper background with generous open margin space.';

  const styleBlock = compileCarleStyleBlock(params.styleProfile, {
    includeCharacterBible: !isStyleOnly,
  });
  const refData = isStyleOnly ? null : candidateRefData;

  const parts: Array<
    | { text: string }
    | { inlineData: { data: string; mimeType: string } }
  > = [];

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
      ? 'STRICT CHARACTER IDENTITY & CONTINUITY LOCK: Attached Image 1 is the Master Character Reference Sheet and Attached Image 2 is the immediately preceding scene frame from this exact same film. The protagonist MUST be the EXACT SAME PERSON/CREATURE across both images: preserve the exact same apparent age, facial structure, facial hair (or clean-shaven face — NEVER add or remove a mustache, goatee, beard, or stubble, and NEVER age the character or add gaunt wrinkles), exact hairstyle, exact skin/feather tones, exact clothing/tunic, and exact companion creatures/props. Maintain visual palette and tissue-paper craft continuity with Image 2 while staging the NEW camera composition and action described below.'
      : refData
        ? 'STRICT CHARACTER IDENTITY LOCK: Use the attached Master Character Reference Sheet to preserve the EXACT SAME protagonist face, apparent age, facial hair (or clean-shaven face — NEVER add or remove beards/mustaches/stubble or age the character), hairstyle, outfit, companion creatures, and painted tissue-paper texture for every character explicitly named in "Scene composition" below.'
        : prevKeyframeData
          ? 'STRICT VISUAL CONTINUITY LOCK: Attached is the immediately preceding scene frame from this exact same film. Keep the EXACT SAME protagonist face, age, facial hair, hairstyle, clothing, companion creatures, and tissue-paper craft while staging the NEW camera composition and action described below.'
          : '';

  const castingRule = isStyleOnly
    ? 'STRICT SUBJECT CASTING RULE: Illustrate ONLY the characters, figures, and objects explicitly described in "Scene composition" below. Do NOT introduce any unmentioned characters, animals, birds, or creatures.'
    : 'STRICT SUBJECT CASTING RULE: Illustrate ONLY the characters, creatures, and objects explicitly mentioned in "Scene composition" below. NEVER copy or insert unmentioned extra figures from the reference images.';

  const sceneHeader = isStyleOnly
    ? `Illustrate a full-bleed 16:9 storybook scene titled "${params.sceneTitle}".`
    : `Illustrate a full-bleed 16:9 storybook scene from "${params.storyTitle}" — "${params.sceneTitle}".`;

  const prompt = [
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
  targetParts?: number;
  scene: {
    title: string;
    narrationText: string;
    translationText: string;
    visualPrompt: string;
    motionPrompt: string;
    backgroundTone: 'daylight-paper' | 'moonlit-indigo' | 'warm-dusk';
  };
}) {
  const partsCount = Math.max(2, Math.min(6, Math.round(Number(params.targetParts) || 2)));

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
Character Bible: ${params.characterBible}

Rules:
- Split the narration cleanly into ${partsCount} balanced segments at natural sentence, clause, or breath boundaries without dropping story meaning.
- Give each beat a complementary camera framing/composition (e.g., establishing wide shot -> closer detail -> next visual action) in Eric Carle hand-painted acrylic tissue-paper collage style so the cut between beats feels like turning a storybook page.
- Set referenceMode to "style-only" if the primary reference-sheet character does NOT explicitly appear in that beat's visualPrompt, or "full" if they explicitly appear.
- Provide matching translationText, visualPrompt, motionPrompt, backgroundTone, referenceMode, and realistic durationSec (5–11) for all ${partsCount} beats.`,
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
  return { beats: parsed.beats.slice(0, partsCount) };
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
  const narrativeContextLine =
    params.language === 'zh'
      ? cleanTranslation && cleanNarration
        ? `Spoken voiceover narrative for this beat (act out this physical event clearly through character & environment animation—NEVER draw text, letters, subtitles, or speech bubbles on screen): "${cleanTranslation}" (original Mandarin narration: "${cleanNarration}")`
        : cleanNarration
          ? `Spoken voiceover narrative for this beat (act out this physical event clearly through character & environment animation—NEVER draw text, letters, or subtitles on screen): "${cleanNarration}"`
          : ''
      : cleanNarration
        ? `Spoken voiceover narrative for this beat (act out this physical event clearly through character & environment animation—NEVER draw text, letters, subtitles, or speech bubbles on screen): "${cleanNarration}"`
        : '';

  const compiledPrompt = [
    `Animate this exact hand-painted acrylic tissue-paper collage illustration as ONE continuous, lively ${safeDurationSec}-second animated 2D paper-cutout film shot in the handcrafted stop-motion spirit of the 1993 animated adaptation of "The Very Hungry Caterpillar".`,
    narrativeContextLine,
    `Primary physical action choreography: ${params.motionPrompt}`,
    `DYNAMIC ARTICULATION REQUIREMENT (CRITICAL): Bring the cut-paper characters and environment genuinely alive across the full ${safeDurationSec} seconds! Articulate jointed paper limbs, body posture, leaning/striding/bending, head turns, facial expression shifts, flapping wings, swaying hair/cloth/snakes, rushing painted river waves, pulsing sun rays, and drifting sky paper layers so the action visibly progresses from Start -> Middle -> End. STRICTLY FORBIDDEN: Do NOT merely pan, zoom, or slide a frozen still image! Do NOT freeze the character in place, do NOT snap back to the opening pose, do NOT loop, and do NOT cut to a different scene.`,
    'IDENTITY & STYLE LOCK: Keep the EXACT SAME character face, age, facial hair (or clean-shaven face — NEVER invent beards/mustaches mid-shot), outfit, scissor-cut paper edges, painted acrylic brushstrokes, and flat 2D picture-book collage craft from the starting frame. Never morph into 3D CGI, never add text, captions, or watermarks.',
  ]
    .filter(Boolean)
    .join('\n');

  const interaction = await ai.interactions.create(
    {
      model: 'gemini-omni-1.2-flash',
      api_version: 'v1beta',
      input: [
        {
          type: 'image',
          mime_type: keyframeData.mimeType,
          data: keyframeData.data,
        },
        {
          type: 'text',
          text: compiledPrompt,
        },
      ],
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
}) {
  const safeVoices: VoiceName[] = ['Kore', 'Zephyr', 'Puck', 'Charon', 'Fenrir'];
  const chosenVoice = safeVoices.includes(params.voiceName) ? params.voiceName : 'Kore';

  const styleCue =
    params.language === 'zh'
      ? 'Warm, expressive, naturally paced Mandarin Chinese children’s picture-book storyteller with clear articulation and gentle storybook cadence'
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

export async function generateAcousticMusic(params: { musicPrompt: string }) {
  const ai = getAiClient('v1beta');

  const stream = await ai.models.generateContentStream({
    model: 'lyria-3-clip-preview',
    contents: `${params.musicPrompt} Strictly instrumental acoustic chamber arrangement, soft storybook dynamics suitable beneath voice narration, no singing or vocals.`,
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
