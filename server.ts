import 'dotenv/config';
import express from 'express';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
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
import {
  ARCHIVE_BASE_DIR,
  ArchiveLockedError,
  bootstrapKuafuArchive,
  listArchiveExtraFiles,
  listArchiveFileHashes,
  listArchiveHistory,
  listArchives,
  listCastLibrary,
  loadProjectArchive,
  restoreArchiveTake,
  saveArchiveRender,
  saveProjectArchive,
  setArchiveLock,
  writeArchiveAssetChunk,
} from './server/studioArchive.ts';
import { createInitialPilotProjects } from './src/data/pilotStories.ts';

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '200mb' }));

  // Serve studio archive media directly with revalidation so edits on disk reflect immediately
  app.use(
    '/assets/aistudio',
    express.static(ARCHIVE_BASE_DIR, {
      etag: true,
      lastModified: true,
      setHeaders: (res) => {
        res.setHeader('Cache-Control', 'no-cache');
      },
    })
  );

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, hasKey: Boolean(process.env.GEMINI_API_KEY) });
  });

  // Stage 1: Story & Scene Beat Breakdown
  app.post('/api/pipeline/storyboard', async (req, res) => {
    try {
      const {
        title,
        nativeTitle,
        language,
        sourceText,
        useSearchGrounding,
        preserveLockedCast,
        lockedCharacters,
      } = req.body ?? {};
      if (!sourceText || typeof sourceText !== 'string' || !sourceText.trim()) {
        res.status(400).json({ error: 'Please provide story text before generating a storyboard.' });
        return;
      }
      if (sourceText.length > 40_000) {
        res.status(400).json({ error: 'Story text is too long (maximum 40,000 characters).' });
        return;
      }
      const result = await generateStoryboard({
        title: String(title || 'Untitled Story').slice(0, 200),
        nativeTitle: String(nativeTitle || title || 'Untitled Story').slice(0, 200),
        language: language === 'zh' ? 'zh' : 'en',
        sourceText: sourceText.trim(),
        useSearchGrounding: Boolean(useSearchGrounding),
        preserveLockedCast: Boolean(preserveLockedCast),
        lockedCharacters: Array.isArray(lockedCharacters)
          ? lockedCharacters.map(
              (c: { id?: string; name?: string; role?: string; description?: string }) => ({
                id: String(c.id || ''),
                name: String(c.name || ''),
                role: String(c.role || 'Story character'),
                description: String(c.description || ''),
              })
            )
          : undefined,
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

  // Stage 5: Transcode browser-recorded WebM to iPhone/iMessage/QuickTime-compatible MP4 (H.264 + AAC + faststart)
  const MP4_JOB_ID_REGEX = /^[a-zA-Z0-9_-]{8,64}$/;
  const MP4_MAX_TOTAL_BYTES = 350 * 1024 * 1024;
  const MP4_DOWNLOAD_CHUNK_BYTES = 8 * 1024 * 1024;
  const mp4ExportJobs = new Map<
    string,
    {
      dir: string;
      inputPath: string;
      outputPath: string;
      receivedBytes: number;
      nextChunkIndex: number;
      createdAt: number;
      cleanupTimer: ReturnType<typeof setTimeout>;
    }
  >();

  const cleanupMp4Job = (jobId: string) => {
    const job = mp4ExportJobs.get(jobId);
    if (!job) return;
    clearTimeout(job.cleanupTimer);
    mp4ExportJobs.delete(jobId);
    void fs.promises.rm(job.dir, { recursive: true, force: true }).catch(() => {});
  };

  const transcodeInputToMp4 = (
    inputPath: string,
    outputPath: string,
    res: express.Response
  ): Promise<void> =>
    new Promise<void>((resolve, reject) => {
      const ffmpegArgs = [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-fflags',
        '+genpts',
        '-i',
        inputPath,
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '19',
        '-profile:v',
        'high',
        '-level',
        '4.0',
        '-pix_fmt',
        'yuv420p',
        '-vsync',
        'cfr',
        '-r',
        '30',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-ar',
        '48000',
        '-ac',
        '2',
        '-af',
        'aresample=async=1:first_pts=0',
        '-shortest',
        '-movflags',
        '+faststart',
        outputPath,
      ];

      const child = spawn('ffmpeg', ffmpegArgs, {
        shell: false,
        stdio: ['ignore', 'ignore', 'pipe'],
      });

      let stderr = '';
      child.stderr.on('data', (chunk: Buffer) => {
        if (stderr.length < 4096) {
          stderr += chunk.toString('utf8');
        }
      });

      const timeout = setTimeout(() => {
        child.kill('SIGKILL');
        reject(new Error('MP4 encoding timed out.'));
      }, 180_000);

      const onClientClose = () => {
        if (!res.writableEnded && !child.killed) {
          child.kill('SIGKILL');
        }
      };
      res.once('close', onClientClose);

      child.once('error', (err) => {
        clearTimeout(timeout);
        res.off('close', onClientClose);
        reject(err);
      });

      child.once('close', (code) => {
        clearTimeout(timeout);
        res.off('close', onClientClose);
        if (code === 0) {
          resolve();
        } else {
          reject(new Error(stderr.trim() || `FFmpeg exited with code ${code}`));
        }
      });
    });

  // Chunked MP4 upload (avoids Cloud Run 32 MB HTTP/1.1 body limit / HTTP 413 for longer films)
  app.post(
    '/api/export/mp4/chunk',
    express.raw({
      type: ['video/webm', 'video/mp4', 'application/octet-stream'],
      limit: '16mb',
    }),
    async (req, res) => {
      try {
        const jobId = String(req.query.jobId || '').trim();
        const chunkIndex = Number(req.query.chunkIndex);
        const ext = req.query.ext === 'mp4' ? 'mp4' : 'webm';
        const payload = req.body;

        if (!MP4_JOB_ID_REGEX.test(jobId)) {
          res.status(400).json({ error: 'Invalid export job ID.' });
          return;
        }
        if (!Number.isInteger(chunkIndex) || chunkIndex < 0) {
          res.status(400).json({ error: 'Invalid chunkIndex.' });
          return;
        }
        if (!Buffer.isBuffer(payload) || payload.length === 0) {
          res.status(400).json({ error: 'Chunk payload is empty.' });
          return;
        }

        let job = mp4ExportJobs.get(jobId);
        if (chunkIndex === 0) {
          if (payload.length < 16) {
            res.status(400).json({ error: 'Invalid or truncated video header.' });
            return;
          }
          const isEbmlWebm =
            payload[0] === 0x1a &&
            payload[1] === 0x45 &&
            payload[2] === 0xdf &&
            payload[3] === 0xa3;
          const isIsoMp4 = payload.subarray(4, 8).toString('ascii') === 'ftyp';
          if (!isEbmlWebm && !isIsoMp4) {
            res.status(400).json({ error: 'Unsupported video container format.' });
            return;
          }
          if (job) {
            cleanupMp4Job(jobId);
          }
          const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'paperwing-mp4-job-'));
          const inputPath = path.join(dir, isIsoMp4 || ext === 'mp4' ? 'input.mp4' : 'input.webm');
          const outputPath = path.join(dir, 'output.mp4');
          const cleanupTimer = setTimeout(() => cleanupMp4Job(jobId), 15 * 60 * 1000);
          job = {
            dir,
            inputPath,
            outputPath,
            receivedBytes: 0,
            nextChunkIndex: 0,
            createdAt: Date.now(),
            cleanupTimer,
          };
          mp4ExportJobs.set(jobId, job);
        }

        if (!job) {
          res.status(404).json({ error: 'Export upload session not found or expired.' });
          return;
        }
        if (chunkIndex !== job.nextChunkIndex) {
          res.status(409).json({
            error: `Expected chunk ${job.nextChunkIndex}, received chunk ${chunkIndex}.`,
          });
          return;
        }
        if (job.receivedBytes + payload.length > MP4_MAX_TOTAL_BYTES) {
          cleanupMp4Job(jobId);
          res.status(413).json({ error: 'Recorded film exceeds maximum supported size (350 MB).' });
          return;
        }

        if (chunkIndex === 0) {
          await fs.promises.writeFile(job.inputPath, payload);
        } else {
          await fs.promises.appendFile(job.inputPath, payload);
        }
        job.receivedBytes += payload.length;
        job.nextChunkIndex += 1;

        res.json({ jobId, chunkIndex, receivedBytes: job.receivedBytes });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Failed to receive video chunk.';
        res.status(500).json({ error: message });
      }
    }
  );

  app.post('/api/export/mp4/finalize', async (req, res) => {
    const jobId = String(req.query.jobId || req.body?.jobId || '').trim();
    if (!MP4_JOB_ID_REGEX.test(jobId)) {
      res.status(400).json({ error: 'Invalid export job ID.' });
      return;
    }
    const job = mp4ExportJobs.get(jobId);
    if (!job || job.receivedBytes < 16) {
      res.status(404).json({ error: 'Export job not found or incomplete.' });
      return;
    }

    try {
      await transcodeInputToMp4(job.inputPath, job.outputPath, res);
      // Free raw input WebM immediately after transcode succeeds
      await fs.promises.rm(job.inputPath, { force: true }).catch(() => {});
      const stat = await fs.promises.stat(job.outputPath);
      const totalChunks = Math.max(1, Math.ceil(stat.size / MP4_DOWNLOAD_CHUNK_BYTES));
      if (!res.headersSent) {
        res.json({
          jobId,
          sizeBytes: stat.size,
          chunkSizeBytes: MP4_DOWNLOAD_CHUNK_BYTES,
          totalChunks,
        });
      }
    } catch (error) {
      cleanupMp4Job(jobId);
      if (!res.headersSent) {
        const message = error instanceof Error ? error.message : 'MP4 conversion failed.';
        res.status(500).json({ error: message });
      }
    }
  });

  app.get('/api/export/mp4/download', async (req, res) => {
    const jobId = String(req.query.jobId || '').trim();
    const chunkIndex = Number(req.query.chunkIndex ?? 0);
    if (!MP4_JOB_ID_REGEX.test(jobId) || !Number.isInteger(chunkIndex) || chunkIndex < 0) {
      res.status(400).json({ error: 'Invalid download parameters.' });
      return;
    }
    const job = mp4ExportJobs.get(jobId);
    if (!job) {
      res.status(404).json({ error: 'Exported MP4 not found or expired.' });
      return;
    }

    try {
      const stat = await fs.promises.stat(job.outputPath);
      const start = chunkIndex * MP4_DOWNLOAD_CHUNK_BYTES;
      if (start >= stat.size) {
        res.status(416).json({ error: 'Chunk index out of range.' });
        return;
      }
      const length = Math.min(MP4_DOWNLOAD_CHUNK_BYTES, stat.size - start);
      const fh = await fs.promises.open(job.outputPath, 'r');
      try {
        const buf = Buffer.allocUnsafe(length);
        const { bytesRead } = await fh.read(buf, 0, length, start);
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Cache-Control', 'no-store');
        res.send(bytesRead === length ? buf : buf.subarray(0, bytesRead));
      } finally {
        await fh.close();
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to download MP4 chunk.';
      res.status(500).json({ error: message });
    }
  });

  app.delete('/api/export/mp4/job', (req, res) => {
    const jobId = String(req.query.jobId || '').trim();
    if (MP4_JOB_ID_REGEX.test(jobId)) {
      cleanupMp4Job(jobId);
    }
    res.json({ ok: true });
  });

  app.post(
    '/api/export/mp4',
    express.raw({
      type: ['video/webm', 'video/mp4', 'application/octet-stream'],
      limit: '250mb',
    }),
    async (req, res) => {
      const payload = req.body;
      if (!Buffer.isBuffer(payload) || payload.length < 16) {
        res.status(400).json({ error: 'Invalid or empty video payload.' });
        return;
      }

      const isEbmlWebm =
        payload[0] === 0x1a &&
        payload[1] === 0x45 &&
        payload[2] === 0xdf &&
        payload[3] === 0xa3;
      const isIsoMp4 = payload.subarray(4, 8).toString('ascii') === 'ftyp';
      if (!isEbmlWebm && !isIsoMp4) {
        res.status(400).json({ error: 'Unsupported video container format.' });
        return;
      }

      const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'paperwing-mp4-'));
      const inputPath = path.join(tmpDir, isIsoMp4 ? 'input.mp4' : 'input.webm');
      const outputPath = path.join(tmpDir, 'output.mp4');

      try {
        await fs.promises.writeFile(inputPath, payload);
        await transcodeInputToMp4(inputPath, outputPath, res);

        const mp4Buffer = await fs.promises.readFile(outputPath);
        if (!res.headersSent) {
          res.setHeader('Content-Type', 'video/mp4');
          res.setHeader('Cache-Control', 'no-store');
          res.send(mp4Buffer);
        }
      } catch (error) {
        if (!res.headersSent) {
          const message = error instanceof Error ? error.message : 'MP4 conversion failed.';
          res.status(500).json({ error: message });
        }
      } finally {
        await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
      }
    }
  );

  // --- Studio Production Archive Routes (public/assets/aistudio/<series>/<project>) ---
  app.get('/api/archive/list', async (_req, res) => {
    try {
      const archives = await listArchives();
      res.json({ archives });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to list studio archives.';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/archive/cast-library', async (_req, res) => {
    try {
      const entries = await listCastLibrary();
      res.json({ entries });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to read cast library.';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/archive/load', async (req, res) => {
    try {
      const series = String(req.query.series || '');
      const project = String(req.query.project || '');
      if (!series.trim() || !project.trim()) {
        res.status(400).json({ error: 'Both series and project query parameters are required.' });
        return;
      }
      const loaded = await loadProjectArchive(series, project);
      res.json({ project: loaded });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to load studio archive.';
      const status = message.toLowerCase().includes('not found') ? 404 : 400;
      res.status(status).json({ error: message });
    }
  });

  app.post(
    '/api/archive/upload-asset',
    express.raw({
      type: '*/*',
      limit: '25mb',
    }),
    async (req, res) => {
      try {
        const series = String(req.query.series || '');
        const projectSlug = String(req.query.project || '');
        const relPath = String(req.query.relPath || '');
        const chunkIndex = Math.max(0, Number.parseInt(String(req.query.chunkIndex || '0'), 10) || 0);
        const totalChunks = Math.max(1, Number.parseInt(String(req.query.totalChunks || '1'), 10) || 1);
        const payload = req.body;

        if (!series.trim() || !projectSlug.trim() || !relPath.trim()) {
          res.status(400).json({ error: 'series, project, and relPath parameters are required.' });
          return;
        }
        if (!Buffer.isBuffer(payload) || payload.length === 0) {
          res.status(400).json({ error: 'Asset payload is empty.' });
          return;
        }

        const saved = await writeArchiveAssetChunk({
          series,
          projectSlug,
          relPath,
          chunkIndex,
          totalChunks,
          buffer: payload,
        });
        res.json(saved);
      } catch (error) {
        const status = error instanceof ArchiveLockedError ? 423 : 400;
        const message = error instanceof Error ? error.message : 'Failed to upload archive asset.';
        res.status(status).json({ error: message });
      }
    }
  );

  app.post('/api/archive/save', async (req, res) => {
    try {
      const { series, projectSlug, project } = req.body ?? {};
      if (!project || typeof project !== 'object') {
        res.status(400).json({ error: 'Project payload is required to save studio archive.' });
        return;
      }
      const result = await saveProjectArchive({
        series: String(series || project.archiveRef?.series || 'custom'),
        projectSlug: String(projectSlug || project.archiveRef?.project || project.slug || 'story'),
        project,
      });
      res.json(result);
    } catch (error) {
      const status = error instanceof ArchiveLockedError ? 423 : 400;
      const message = error instanceof Error ? error.message : 'Failed to save studio archive.';
      res.status(status).json({ error: message });
    }
  });

  app.post(
    '/api/archive/save-render',
    express.raw({
      type: ['video/mp4', 'video/webm', 'application/octet-stream'],
      limit: '250mb',
    }),
    async (req, res) => {
      try {
        const series = String(req.query.series || '');
        const projectSlug = String(req.query.project || '');
        const locale = req.query.locale === 'en' ? 'en' : 'zh';
        const format = req.query.format === 'webm' ? 'webm' : 'mp4';
        const payload = req.body;
        if (!series.trim() || !projectSlug.trim()) {
          res.status(400).json({ error: 'Series and project parameters are required.' });
          return;
        }
        if (!Buffer.isBuffer(payload) || payload.length < 16) {
          res.status(400).json({ error: 'Render payload is empty or invalid.' });
          return;
        }
        const saved = await saveArchiveRender({
          series,
          projectSlug,
          locale,
          format,
          buffer: payload,
        });
        res.json(saved);
      } catch (error) {
        const status = error instanceof ArchiveLockedError ? 423 : 400;
        const message = error instanceof Error ? error.message : 'Failed to save rendered film.';
        res.status(status).json({ error: message });
      }
    }
  );

  app.post('/api/archive/lock', async (req, res) => {
    try {
      const { series, projectSlug, locked } = req.body ?? {};
      if (!series || !projectSlug) {
        res.status(400).json({ error: 'Both series and projectSlug are required.' });
        return;
      }
      const result = await setArchiveLock({
        series: String(series),
        projectSlug: String(projectSlug),
        locked: Boolean(locked),
      });
      res.json(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to update archive lock.';
      const status = message.toLowerCase().includes('not found') ? 404 : 400;
      res.status(status).json({ error: message });
    }
  });

  app.get('/api/archive/history', async (req, res) => {
    try {
      const series = String(req.query.series || '');
      const project = String(req.query.project || '');
      if (!series.trim() || !project.trim()) {
        res.status(400).json({ error: 'Both series and project query parameters are required.' });
        return;
      }
      const result = await listArchiveHistory(series, project);
      res.json(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to list archive take history.';
      res.status(400).json({ error: message });
    }
  });

  app.get('/api/archive/hashes', async (req, res) => {
    try {
      const series = String(req.query.series || '');
      const project = String(req.query.project || '');
      if (!series.trim() || !project.trim()) {
        res.status(400).json({ error: 'Both series and project query parameters are required.' });
        return;
      }
      const result = await listArchiveFileHashes(series, project);
      res.json(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to read archive file hashes.';
      res.status(400).json({ error: message });
    }
  });

  app.get('/api/archive/extra-files', async (req, res) => {
    try {
      const series = String(req.query.series || '');
      const project = String(req.query.project || '');
      if (!series.trim() || !project.trim()) {
        res.status(400).json({ error: 'Both series and project query parameters are required.' });
        return;
      }
      const result = await listArchiveExtraFiles(series, project);
      res.json(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to list extra archive files.';
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/archive/restore-take', async (req, res) => {
    try {
      const { series, projectSlug, historyRelPath } = req.body ?? {};
      if (!series || !projectSlug || !historyRelPath) {
        res.status(400).json({ error: 'series, projectSlug, and historyRelPath are required.' });
        return;
      }
      const result = await restoreArchiveTake({
        series: String(series),
        projectSlug: String(projectSlug),
        historyRelPath: String(historyRelPath),
      });
      res.json(result);
    } catch (error) {
      const status = error instanceof ArchiveLockedError ? 423 : 400;
      const message = error instanceof Error ? error.message : 'Failed to restore previous take.';
      res.status(status).json({ error: message });
    }
  });

  // Bootstrap shanhaijing/kuafu archive folder immediately on startup if not yet initialized
  try {
    const kuafuPilot = createInitialPilotProjects().find((p) => p.id === 'pilot-kuafu');
    if (kuafuPilot) {
      await bootstrapKuafuArchive(kuafuPilot);
    }
  } catch (err) {
    console.warn('Kuafu archive bootstrap skipped:', err);
  }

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

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Paperwing Studio running on http://0.0.0.0:${PORT}`);
  });
  // Disable Node's 5-minute default requestTimeout so legitimate long media/TTS jobs aren't dropped mid-stream
  server.requestTimeout = 0;
  server.keepAliveTimeout = 65_000;
}

startServer().catch((err) => {
  console.error('Failed to start Paperwing Studio server:', err);
  process.exit(1);
});
