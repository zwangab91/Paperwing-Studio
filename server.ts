import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import {
  formatGeminiError,
  generateAcousticMusic,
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
      const { storyTitle, language, characterBible, targetParts, scene } = req.body ?? {};
      if (!scene || !scene.narrationText || typeof scene.narrationText !== 'string') {
        res.status(400).json({ error: 'Beat narration text is required to split a scene.' });
        return;
      }
      const result = await splitStoryBeat({
        storyTitle: String(storyTitle || 'Storybook'),
        language: language === 'zh' ? 'zh' : 'en',
        characterBible: String(characterBible || ''),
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
        },
      });
      res.json(result);
    } catch (error) {
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Stage 2: Master Eric Carle Character & Swatch Reference Sheet
  app.post('/api/pipeline/style-sheet', async (req, res) => {
    try {
      const { title, styleProfile, imageQuality } = req.body ?? {};
      if (!styleProfile) {
        res.status(400).json({ error: 'Missing style profile.' });
        return;
      }
      const result = await generateStyleSheet({
        title: String(title || 'Untitled Story'),
        styleProfile,
        imageQuality: imageQuality === 'high' ? 'high' : 'standard',
      });
      res.json(result);
    } catch (error) {
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Stage 3: Consistent Scene Keyframe
  app.post('/api/pipeline/keyframe', async (req, res) => {
    try {
      const {
        storyTitle,
        sceneTitle,
        visualPrompt,
        backgroundTone,
        styleProfile,
        imageQuality,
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
        durationSec: resolvedDurationSec,
      });
      res.json(result);
    } catch (error) {
      const formatted = formatGeminiError(error);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Stage 4B: Bilingual Voiceover Narration (Gemini 3.8 TTS)
  app.post('/api/pipeline/narration', async (req, res) => {
    try {
      const { text, language, voiceName } = req.body ?? {};
      if (!text || typeof text !== 'string' || !text.trim()) {
        res.status(400).json({ error: 'Narration text is required.' });
        return;
      }
      const result = await generateSceneNarration({
        text: text.trim(),
        language: language === 'zh' ? 'zh' : 'en',
        voiceName: voiceName || 'Kore',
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
      const { musicPrompt } = req.body ?? {};
      if (!musicPrompt || typeof musicPrompt !== 'string' || !musicPrompt.trim()) {
        res.status(400).json({ error: 'Music prompt is required.' });
        return;
      }
      const result = await generateAcousticMusic({ musicPrompt: musicPrompt.trim() });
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
