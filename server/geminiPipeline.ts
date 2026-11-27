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
  targetSceneCount: number;
  useSearchGrounding?: boolean;
}) {
  const count = Math.max(4, Math.min(6, Number(params.targetSceneCount) || 5));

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
Break the provided story into exactly ${count} poetic, visually distinct scenes.
- Keep narrationText warm, rhythmic, and read-aloud friendly in the story's native language (${params.language === 'zh' ? 'Simplified Mandarin Chinese' : 'English'})—this single script is used for both voiceover narration and native on-screen captions.
- Provide translationText as the natural ${params.language === 'zh' ? 'English' : 'Simplified Chinese'} translation of narrationText for bilingual subtitles.
- Write visualPrompt and motionPrompt in vivid, concrete ENGLISH describing cut-paper shapes, hand-painted acrylic tissue-paper textures, scissor-cut edges, and gentle 2D cutout stop-motion movement.
- Keep characters visually consistent across all scenes in characterBible.
- Keep styleNotes focused ONLY on paper textures, backdrops, lighting, and landscape motifs (do not repeat character anatomy in styleNotes).
- If a Verified Canonical Fact Sheet is provided below, strictly honor its exact physical descriptions (species, silhouette, beak/feet/clothing colors, key props) across narrationText, translationText, characterBible, palette, and every visualPrompt—correcting any contradictions in the draft.
- IMPORTANT for referenceMode: The Stage 2 Character Reference Sheet illustrates the story's primary iconic/transformed protagonist (for example, the Jingwei bird or the caterpillar). Set referenceMode to "style-only" for ANY scene where that primary reference-sheet protagonist does NOT explicitly appear in visualPrompt—including pre-transformation scenes (e.g., young Nüwa before transforming into the Jingwei bird, the egg before hatching), post-transformation scenes, or scenic/storm beats. Only set referenceMode to "full" when that main reference-sheet protagonist explicitly appears in visualPrompt.
- Suggest 5 cohesive painted tissue-paper color swatches and a gentle 30-second acoustic storybook chamber music prompt (instrumental only, no vocals).`;

  const promptBeforeGrounding = [
    `Story Title: ${params.title} (${params.nativeTitle})`,
    `Native Language: ${params.language === 'zh' ? 'Chinese (Mandarin)' : 'English'}`,
    `Target Scene Count: ${count}`,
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
  return {
    ...parsed,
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
  const prompt = `Create a horizontal 16:9 picture-book visual development reference sheet for "${params.title}" laid out neatly on clean matte archival cream-white illustration paper.
On the left and center: display the main character(s) and two signature story props crafted as hand-painted acrylic tissue-paper cutouts with clear front and side poses.
Along the right edge: display five hand-painted rectangular acrylic tissue-paper texture swatches showing visible bristle strokes, sponge mottling, and comb-scraped paper grain matching the palette.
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

  const referenceInstruction = refData
    ? 'REFERENCE LOOKUP RULE: Use the attached Eric Carle tissue-paper collage reference sheet strictly as a visual design lookup for painted-paper texture, color swatches, brushstroke grain, and the design of characters that are explicitly named in "Scene composition" below.'
    : '';

  const castingRule = isStyleOnly
    ? 'STRICT SUBJECT CASTING RULE: Illustrate ONLY the characters, figures, and objects explicitly described in "Scene composition" below. Do NOT introduce any unmentioned characters, animals, birds, or creatures.'
    : 'STRICT SUBJECT CASTING RULE: Illustrate ONLY the characters, creatures, and objects explicitly mentioned in "Scene composition" below. NEVER copy or insert unmentioned characters, animals, birds, or extra figures from the reference sheet or Character Design Lookup.';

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

export async function generateSceneVideo(params: {
  keyframeImage: string;
  motionPrompt: string;
  styleProfile: StyleProfile;
  duration: '5s' | '8s';
}) {
  const ai = getAiClient('v1beta');
  const keyframeData = await resolveImageToInlineData(params.keyframeImage);
  if (!keyframeData) {
    throw new Error('A valid scene keyframe image is required before rendering AI video.');
  }

  const compiledPrompt = `Animate this exact hand-painted acrylic tissue-paper collage illustration in the gentle 2D cutout stop-motion film style of the 1993 animated adaptation of "The Very Hungry Caterpillar".
Motion direction: ${params.motionPrompt}
Style lock: Preserve every scissor-cut paper edge, painted acrylic brushstroke, translucent tissue overlap, and flat 2D picture-book cutout aesthetic from the starting frame. Keep camera motion calm and steady like a multi-plane animation stand. Subtle organic cutout articulation at a charming handcrafted storybook cadence. Never transform into 3D CGI, never add text or watermarks.`;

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
      store: true,
      stream: false,
      response_format: {
        type: 'video',
        aspect_ratio: '16:9',
        duration: params.duration === '8s' ? '8s' : '5s',
        resolution: '720p',
      },
    },
    { timeout: 300000 }
  );

  const videoPart = interaction.output_video;
  if (!videoPart) {
    throw new Error('Video generation completed without returning a video output.');
  }

  if (videoPart.data) {
    const mimeType = videoPart.mime_type || 'video/mp4';
    return {
      videoDataUrl: `data:${mimeType};base64,${videoPart.data}`,
      mimeType,
      interactionId: interaction.id,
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
      interactionId: interaction.id,
    };
  }

  throw new Error('Video output did not include data or a downloadable URI.');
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
      ? 'Warm, gentle, expressive Mandarin Chinese children’s picture-book storyteller with unhurried pacing and poetic wonder'
      : 'Warm, gentle, expressive children’s picture-book narrator in the classic bedtime film style, unhurried and clear';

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
