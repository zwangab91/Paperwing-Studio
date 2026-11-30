import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import {
  extractStoryCast,
  formatGeminiError,
  generateAcousticMusic,
  generateOneTakeStoryNarration,
  generateSceneKeyframe,
  generateSceneNarration,
  generateSceneVideo,
  generateStoryboard,
  generateStyleSheet,
  normalizeOmniDurationSec,
  splitStoryBeat,
} from './server/geminiPipeline.ts';

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '50mb' }));

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, hasKey: Boolean(process.env.GEMINI_API_KEY) });
  });

  // Stage 1: Story & Beat Breakdown
  app.post('/api/pipeline/storyboard', async (req, res) => {
    try {
      const { title, nativeTitle, language, sourceText, useSearchGrounding } = req.body ?? {};
      if (!sourceText || typeof sourceText !== 'string' || !sourceText.trim()) {
        res.status(400).json({ error: 'Please provide story text before generating a storyboard.' });
        return;
      }
      const result = await generateStoryboard({
        title: String(title || 'Untitled Story'),
        nativeTitle: String(nativeTitle || title || 'Untitled Story'),
        language: language === 'zh' ? 'zh' : 'en',
        sourceText: sourceText.trim(),
        useSearchGrounding: Boolean(useSearchGrounding),
      });
      res.json(result);
    } catch (error) {
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Stage 1 / 4 helper: Split a long beat into shot-sized (<= 15s) beats
  app.post('/api/pipeline/split-beat', async (req, res) => {
    try {
      const { storyTitle, language, characterBible, characters, targetParts, scene } = req.body ?? {};
      if (!scene || !scene.narrationText || typeof scene.narrationText !== 'string') {
        res.status(400).json({ error: 'Beat narration text is required to split a scene.' });
        return;
      }
      const result = await splitStoryBeat({
        storyTitle: String(storyTitle || 'Storybook'),
        language: language === 'zh' ? 'zh' : 'en',
        characterBible: String(characterBible || ''),
        characters: Array.isArray(characters) ? characters : undefined,
        targetParts: typeof targetParts === 'number' ? targetParts : undefined,
        scene: {
          title: String(scene.title || 'Scene'),
          narrationText: scene.narrationText.trim(),
          translationText: String(scene.translationText || ''),
          visualPrompt: String(scene.visualPrompt || ''),
          motionPrompt: String(scene.motionPrompt || ''),
          backgroundTone:
            scene.backgroundTone === 'moonlit-indigo' || scene.backgroundTone === 'warm-dusk'
              ? scene.backgroundTone
              : 'daylight-paper',
          musicMood:
            scene.musicMood === 'somber-tense' || scene.musicMood === 'joyful-finale'
              ? scene.musicMood
              : 'heroic-warm',
          characterIds: Array.isArray(scene.characterIds) ? scene.characterIds : undefined,
        },
      });
      res.json(result);
    } catch (error) {
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Stage 2 helper: Auto-extract structured Cast List + per-scene characterIds from an existing storyboard
  app.post('/api/pipeline/extract-cast', async (req, res) => {
    try {
      const { storyTitle, characterBible, scenes } = req.body ?? {};
      if (!Array.isArray(scenes) || scenes.length === 0) {
        res.status(400).json({ error: 'At least one scene is required to extract cast characters.' });
        return;
      }
      const result = await extractStoryCast({
        storyTitle: String(storyTitle || 'Storybook'),
        characterBible: String(characterBible || ''),
        scenes: scenes.map((s: { id?: string; title?: string; narrationText?: string; visualPrompt?: string }) => ({
          id: String(s.id || ''),
          title: String(s.title || ''),
          narrationText: String(s.narrationText || ''),
          visualPrompt: String(s.visualPrompt || ''),
        })),
      });
      res.json(result);
    } catch (error) {
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Stage 2: Per-Character or Master Eric Carle Character & Swatch Reference Sheet
  app.post('/api/pipeline/style-sheet', async (req, res) => {
    try {
      const { title, styleProfile, imageQuality, character, styleAnchorImage } = req.body ?? {};
      if (!styleProfile) {
        res.status(400).json({ error: 'Missing style profile.' });
        return;
      }
      const result = await generateStyleSheet({
        title: String(title || 'Untitled Story'),
        styleProfile,
        imageQuality: imageQuality === 'high' ? 'high' : 'standard',
        character:
          character && typeof character === 'object'
            ? {
                id: String(character.id || 'character'),
                name: String(character.name || 'Character'),
                role: String(character.role || 'Story character'),
                description: String(character.description || ''),
              }
            : undefined,
        styleAnchorImage: typeof styleAnchorImage === 'string' ? styleAnchorImage : undefined,
      });
      res.json(result);
    } catch (error) {
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Stage 3: Consistent Scene Keyframe (supports per-character reference sheets + legacy fallback)
  app.post('/api/pipeline/keyframe', async (req, res) => {
    try {
      const {
        storyTitle,
        sceneTitle,
        visualPrompt,
        backgroundTone,
        styleProfile,
        imageQuality,
        useCastMode,
        characterReferences,
        referenceSheetImage,
        previousKeyframeImage,
        referenceMode,
      } = req.body ?? {};

      if (!visualPrompt || typeof visualPrompt !== 'string') {
        res.status(400).json({ error: 'Scene visual prompt is required.' });
        return;
      }

      const result = await generateSceneKeyframe({
        storyTitle: String(storyTitle || 'Storybook'),
        sceneTitle: String(sceneTitle || 'Scene'),
        visualPrompt,
        backgroundTone:
          backgroundTone === 'moonlit-indigo' || backgroundTone === 'warm-dusk'
            ? backgroundTone
            : 'daylight-paper',
        styleProfile,
        imageQuality: imageQuality === 'high' ? 'high' : 'standard',
        useCastMode: Boolean(useCastMode),
        characterReferences: Array.isArray(characterReferences)
          ? characterReferences.map(
              (c: { id?: string; name?: string; description?: string; image?: string }) => ({
                id: String(c.id || ''),
                name: String(c.name || ''),
                description: String(c.description || ''),
                image: typeof c.image === 'string' ? c.image : undefined,
              })
            )
          : undefined,
        referenceSheetImage: typeof referenceSheetImage === 'string' ? referenceSheetImage : undefined,
        previousKeyframeImage:
          typeof previousKeyframeImage === 'string' ? previousKeyframeImage : undefined,
        referenceMode:
          referenceMode === 'style-only' || referenceMode === 'full' ? referenceMode : 'auto',
      });
      res.json(result);
    } catch (error) {
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Stage 4A: AI Video Animation (Omni Flash Interactions API, exact 3s–15s)
  app.post('/api/pipeline/animate', async (req, res) => {
    try {
      const {
        keyframeImage,
        motionPrompt,
        visualPrompt,
        narrationText,
        translationText,
        language,
        styleProfile,
        characterReferences,
        durationSec,
        duration,
      } = req.body ?? {};
      if (!keyframeImage || typeof keyframeImage !== 'string') {
        res.status(400).json({ error: 'Generate a scene keyframe before rendering AI video.' });
        return;
      }
      const resolvedDurationSec = normalizeOmniDurationSec(
        durationSec !== undefined ? durationSec : duration
      );
      const result = await generateSceneVideo({
        keyframeImage,
        motionPrompt: String(motionPrompt || 'Expressive 2D paper cutout stop-motion animation.'),
        visualPrompt: typeof visualPrompt === 'string' ? visualPrompt : undefined,
        narrationText: typeof narrationText === 'string' ? narrationText : undefined,
        translationText: typeof translationText === 'string' ? translationText : undefined,
        language: language === 'zh' ? 'zh' : 'en',
        styleProfile,
        characterReferences: Array.isArray(characterReferences)
          ? characterReferences.map(
              (c: { id?: string; name?: string; description?: string; image?: string }) => ({
                id: String(c.id || ''),
                name: String(c.name || ''),
                description: String(c.description || ''),
                image: typeof c.image === 'string' ? c.image : undefined,
              })
            )
          : undefined,
        durationSec: resolvedDurationSec,
      });
      res.json(result);
    } catch (error) {
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Stage 1 / Stage 4B: Bilingual Voiceover Narration — Per-Scene Pickup (Gemini 3.8 TTS)
  app.post('/api/pipeline/narration', async (req, res) => {
    try {
      const { text, language, voiceName, mood, pronunciationGuide } = req.body ?? {};
      if (!text || typeof text !== 'string' || !text.trim()) {
        res.status(400).json({ error: 'Narration text is required.' });
        return;
      }
      const result = await generateSceneNarration({
        text: text.trim(),
        language: language === 'zh' ? 'zh' : 'en',
        voiceName: voiceName || 'Kore',
        mood:
          mood === 'somber-tense' || mood === 'joyful-finale' || mood === 'heroic-warm'
            ? mood
            : undefined,
        pronunciationGuide:
          typeof pronunciationGuide === 'string' && pronunciationGuide.trim()
            ? pronunciationGuide.trim()
            : undefined,
      });
      res.json(result);
    } catch (error) {
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Stage 1: One-Take Studio Narration Session (continuous read + DSP/Gemini timestamp auto-slice)
  app.post('/api/pipeline/narration-session', async (req, res) => {
    try {
      const { scenes, language, voiceName, pronunciationGuide } = req.body ?? {};
      if (!Array.isArray(scenes) || scenes.length === 0) {
        res.status(400).json({ error: 'Provide at least one scene to record a One-Take session.' });
        return;
      }
      const result = await generateOneTakeStoryNarration({
        scenes: scenes.map(
          (s: {
            id?: string;
            title?: string;
            narrationText?: string;
            musicMood?: string;
            pronunciationNotes?: string;
          }) => ({
            id: String(s.id || ''),
            title: String(s.title || ''),
            narrationText: String(s.narrationText || ''),
            musicMood:
              s.musicMood === 'somber-tense' ||
              s.musicMood === 'joyful-finale' ||
              s.musicMood === 'heroic-warm'
                ? s.musicMood
                : undefined,
            pronunciationNotes:
              typeof s.pronunciationNotes === 'string' ? s.pronunciationNotes : undefined,
          })
        ),
        language: language === 'zh' ? 'zh' : 'en',
        voiceName: voiceName || 'Kore',
        pronunciationGuide:
          typeof pronunciationGuide === 'string' && pronunciationGuide.trim()
            ? pronunciationGuide.trim()
            : undefined,
      });
      res.json(result);
    } catch (error) {
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Stage 4C: Acoustic Storybook Soundtrack (Lyria Clip)
  app.post('/api/pipeline/music', async (req, res) => {
    try {
      const { musicPrompt, mood } = req.body ?? {};
      if (!musicPrompt || typeof musicPrompt !== 'string' || !musicPrompt.trim()) {
        res.status(400).json({ error: 'Music prompt is required.' });
        return;
      }
      const result = await generateAcousticMusic({
        musicPrompt: musicPrompt.trim(),
        mood:
          mood === 'somber-tense' || mood === 'joyful-finale' || mood === 'heroic-warm'
            ? mood
            : undefined,
      });
      res.json(result);
    } catch (error) {
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  if (!isProduction) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Paperwing Studio running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Paperwing Studio server:', err);
  process.exit(1);
});
