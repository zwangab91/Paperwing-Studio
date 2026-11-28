import type { CaptionMode, StoryLanguage, StoryProject, StoryScene } from '../types/studio';

export const CANVAS_WIDTH = 1280;
export const CANVAS_HEIGHT = 720;
export const CROSSFADE_DURATION_SEC = 0.9;
export const NARRATION_PREROLL_SEC = 0.25;
export const END_CARD_DURATION_SEC = 3.5;
export const END_CARD_CROSSFADE_SEC = 1.1;

export function getEffectiveSceneDuration(scene: StoryScene): number {
  const spokenDuration =
    scene.narrationDurationSec && scene.narrationDurationSec > 0
      ? Math.ceil(scene.narrationDurationSec + 0.8)
      : 0;

  if (scene.motionMode === 'ai-video' && scene.videoClipUrl && scene.videoDurationSec) {
    return Math.max(3, scene.videoDurationSec, spokenDuration);
  }

  if (spokenDuration > 0) {
    return Math.max(scene.durationSec || 6, spokenDuration);
  }
  return Math.max(4, scene.durationSec || 6);
}

export function getSceneCaptionLines(
  scene: StoryScene,
  captionMode: CaptionMode,
  language: StoryLanguage
): string[] {
  if (captionMode === 'off') return [];

  const nativeLine = scene.narrationText || '';
  const translatedLine = scene.translationText || '';
  const enLine = language === 'en' ? nativeLine : translatedLine;
  const zhLine = language === 'zh' ? nativeLine : translatedLine;

  if (captionMode === 'en') return [enLine || nativeLine].filter(Boolean);
  if (captionMode === 'zh') return [zhLine || nativeLine].filter(Boolean);
  if (captionMode === 'native') return [nativeLine].filter(Boolean);

  // bilingual: single source voiceover/native line first, paired translation second
  return [nativeLine, translatedLine].filter(
    (line, idx, arr) => Boolean(line) && arr.indexOf(line) === idx
  );
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  // Handle both space-delimited Latin and character-delimited CJK smoothly
  const hasSpaces = /\s/.test(text);
  const tokens = hasSpaces ? text.split(/(\s+)/) : Array.from(text);
  const lines: string[] = [];
  let current = '';

  for (const token of tokens) {
    const test = current + token;
    if (ctx.measureText(test).width > maxWidth && current.trim()) {
      lines.push(current.trim());
      current = token.trimStart();
    } else {
      current = test;
    }
  }
  if (current.trim()) {
    lines.push(current.trim());
  }
  return lines;
}

function drawSceneVisualLayer(params: {
  ctx: CanvasRenderingContext2D;
  scene: StoryScene;
  sceneProgress: number;
  mediaElement: HTMLImageElement | HTMLVideoElement | null;
  storyTitle: string;
  alpha: number;
}) {
  const { ctx, scene, sceneProgress, mediaElement, storyTitle, alpha } = params;
  const w = CANVAS_WIDTH;
  const h = CANVAS_HEIGHT;

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));

  // Base archival paper surface for this layer
  ctx.fillStyle =
    scene.backgroundTone === 'moonlit-indigo'
      ? '#162038'
      : scene.backgroundTone === 'warm-dusk'
        ? '#F7EFE4'
        : '#FAF8F3';
  ctx.fillRect(0, 0, w, h);

  if (mediaElement) {
    const isVideo = mediaElement instanceof HTMLVideoElement;
    const natW = isVideo ? mediaElement.videoWidth || w : mediaElement.naturalWidth || w;
    const natH = isVideo ? mediaElement.videoHeight || h : mediaElement.naturalHeight || h;

    if (natW > 0 && natH > 0) {
      const coverScale = Math.max(w / natW, h / natH);
      let drawScale = coverScale;
      let offsetX = 0;
      let offsetY = 0;
      let rotRad = 0;

      if (!isVideo) {
        // 2D Paper-Cutout Motion: gentle stepped storybook breath + directional Ken Burns drift
        const steppedTime = Math.floor(sceneProgress * 48) / 48; // Charming handcrafted 12fps-feel cadence
        const direction = scene.index % 2 === 0 ? -1 : 1;
        drawScale = coverScale * (1.03 + 0.045 * sceneProgress);
        offsetX = direction * (sceneProgress - 0.5) * 32;
        offsetY = Math.sin(steppedTime * Math.PI * 2) * 5;
        rotRad = direction * Math.sin(steppedTime * Math.PI) * 0.0045;
      }

      const drawW = natW * drawScale;
      const drawH = natH * drawScale;

      ctx.translate(w / 2 + offsetX, h / 2 + offsetY);
      if (rotRad !== 0) {
        ctx.rotate(rotRad);
      }
      ctx.drawImage(mediaElement, -drawW / 2, -drawH / 2, drawW, drawH);
    }
  } else {
    // Graceful archival paper placeholder for scenes not yet illustrated
    ctx.strokeStyle = 'rgba(24, 24, 27, 0.12)';
    ctx.lineWidth = 2;
    ctx.strokeRect(48, 48, w - 96, h - 96);

    ctx.fillStyle = scene.backgroundTone === 'moonlit-indigo' ? '#F4F1EA' : '#27272A';
    ctx.font = '600 34px "Fraunces", "Noto Serif SC", Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText(`Scene ${scene.index}: ${scene.title}`, w / 2, h / 2 - 18);

    ctx.fillStyle = scene.backgroundTone === 'moonlit-indigo' ? 'rgba(244,241,234,0.72)' : '#57534E';
    ctx.font = '400 20px "Plus Jakarta Sans", "Noto Sans SC", sans-serif';
    ctx.fillText(
      `Generate collage keyframe in Stage 3 to illustrate "${storyTitle}"`,
      w / 2,
      h / 2 + 24
    );
  }

  ctx.restore();
}

export function drawStoryFrame(params: {
  ctx: CanvasRenderingContext2D;
  scene: StoryScene;
  sceneProgress: number; // 0..1 within current scene
  mediaElement: HTMLImageElement | HTMLVideoElement | null;
  captionMode: CaptionMode;
  language: StoryLanguage;
  storyTitle: string;
  outgoingScene?: StoryScene | null;
  outgoingMediaElement?: HTMLImageElement | HTMLVideoElement | null;
  crossfadeProgress?: number; // 0..1 when blending from outgoingScene into scene
  isFirstScene?: boolean;
  isFinalScene?: boolean;
  isPlaying?: boolean;
}) {
  const {
    ctx,
    scene,
    sceneProgress,
    mediaElement,
    captionMode,
    language,
    storyTitle,
    outgoingScene,
    outgoingMediaElement,
    crossfadeProgress = 1,
    isFirstScene = false,
    isFinalScene = false,
    isPlaying = false,
  } = params;
  const w = CANVAS_WIDTH;
  const h = CANVAS_HEIGHT;

  // Base archival backdrop
  ctx.fillStyle =
    scene.backgroundTone === 'moonlit-indigo'
      ? '#162038'
      : scene.backgroundTone === 'warm-dusk'
        ? '#F7EFE4'
        : '#FAF8F3';
  ctx.fillRect(0, 0, w, h);

  // Smooth picture-book cross-dissolve between consecutive scenes (instead of flashing blank paper)
  if (outgoingScene && crossfadeProgress < 1) {
    const t = Math.max(0, Math.min(1, crossfadeProgress));
    const smoothBlend = t * t * (3 - 2 * t);
    drawSceneVisualLayer({
      ctx,
      scene: outgoingScene,
      sceneProgress: 1,
      mediaElement: outgoingMediaElement ?? null,
      storyTitle,
      alpha: 1,
    });
    drawSceneVisualLayer({
      ctx,
      scene,
      sceneProgress,
      mediaElement,
      storyTitle,
      alpha: smoothBlend,
    });
  } else {
    // Keep Scene 1 crisp at full vibrancy when paused on the poster frame; gentle book-opening fade when actively playing
    const openAlpha =
      isFirstScene && isPlaying && sceneProgress > 0
        ? Math.min(1, sceneProgress / 0.06)
        : 1;

    drawSceneVisualLayer({
      ctx,
      scene,
      sceneProgress,
      mediaElement,
      storyTitle,
      alpha: openAlpha,
    });
  }

  // Soft archival paper border vignette
  ctx.save();
  ctx.strokeStyle = 'rgba(24, 24, 27, 0.08)';
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, w - 1, h - 1);
  ctx.restore();

  // Measured contrast scrim & smoothly crossfaded storybook captions
  const incomingCaptions = getSceneCaptionLines(scene, captionMode, language);
  const outgoingCaptions =
    outgoingScene && crossfadeProgress < 1
      ? getSceneCaptionLines(outgoingScene, captionMode, language)
      : [];

  const isCrossfading = Boolean(outgoingScene && crossfadeProgress < 1);
  const t = Math.max(0, Math.min(1, crossfadeProgress));
  const smoothBlend = t * t * (3 - 2 * t);

  // On the final scene, gently clear captions over the last 12% so they fade gracefully before the End Card dissolve
  const finalCaptionFade =
    isFinalScene && sceneProgress > 0.88
      ? Math.max(0, Math.min(1, (0.98 - sceneProgress) / 0.1))
      : 1;

  const outgoingCaptionAlpha =
    isCrossfading && outgoingCaptions.length > 0 ? Math.max(0, 1 - smoothBlend * 2) : 0;
  const incomingCaptionAlpha =
    incomingCaptions.length > 0
      ? (isCrossfading
          ? Math.max(0, Math.min(1, (smoothBlend - 0.35) / 0.65))
          : 1) * finalCaptionFade
      : 0;

  const baseScrimAlpha =
    incomingCaptions.length > 0 && outgoingCaptions.length > 0
      ? 1
      : incomingCaptions.length > 0
        ? isCrossfading
          ? smoothBlend
          : 1
        : outgoingCaptions.length > 0
          ? 1 - smoothBlend
          : 0;
  const scrimAlpha = baseScrimAlpha * (isFinalScene && !isCrossfading ? finalCaptionFade : 1);

  if (scrimAlpha > 0.01) {
    ctx.save();
    ctx.globalAlpha = scrimAlpha;
    const scrimGrad = ctx.createLinearGradient(0, h - 220, 0, h);
    scrimGrad.addColorStop(0, 'rgba(18, 18, 22, 0)');
    scrimGrad.addColorStop(0.45, 'rgba(18, 18, 22, 0.52)');
    scrimGrad.addColorStop(1, 'rgba(18, 18, 22, 0.84)');
    ctx.fillStyle = scrimGrad;
    ctx.fillRect(0, h - 220, w, 220);
    ctx.restore();
  }

  const drawCaptionText = (lines: string[], alpha: number) => {
    if (lines.length === 0 || alpha <= 0.01) return;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.textAlign = 'center';
    const maxTextWidth = w - 180;
    const renderedBlocks: Array<{ text: string; isSecondary: boolean }> = [];

    lines.forEach((rawLine, idx) => {
      const isSecondary = idx > 0;
      ctx.font = isSecondary
        ? '400 22px "Plus Jakarta Sans", "Noto Sans SC", sans-serif'
        : '600 28px "Fraunces", "Noto Serif SC", Georgia, serif';
      const wrapped = wrapCanvasText(ctx, rawLine, maxTextWidth);
      wrapped.forEach((line) => renderedBlocks.push({ text: line, isSecondary }));
    });

    const lineHeights = renderedBlocks.map((b) => (b.isSecondary ? 30 : 38));
    const totalHeight = lineHeights.reduce((sum, val) => sum + val, 0);
    let y = h - 34 - totalHeight + (lineHeights[0] || 34);

    renderedBlocks.forEach((block, i) => {
      ctx.font = block.isSecondary
        ? '400 22px "Plus Jakarta Sans", "Noto Sans SC", sans-serif'
        : '600 28px "Fraunces", "Noto Serif SC", Georgia, serif';
      ctx.fillStyle = block.isSecondary ? 'rgba(250, 250, 248, 0.86)' : '#FFFFFF';
      ctx.fillText(block.text, w / 2, y);
      y += lineHeights[i];
    });
    ctx.restore();
  };

  drawCaptionText(outgoingCaptions, outgoingCaptionAlpha);
  drawCaptionText(incomingCaptions, incomingCaptionAlpha);
}

export function drawEndCardFrame(params: {
  ctx: CanvasRenderingContext2D;
  storyTitle: string;
  nativeTitle: string;
  language: StoryLanguage;
  captionMode: CaptionMode;
  endCardProgress: number; // 0..1 across END_CARD_DURATION_SEC
  outgoingScene?: StoryScene | null;
  outgoingMediaElement?: HTMLImageElement | HTMLVideoElement | null;
  crossfadeProgress?: number; // 0..1 across END_CARD_CROSSFADE_SEC
}) {
  const {
    ctx,
    storyTitle,
    nativeTitle,
    language,
    captionMode,
    endCardProgress,
    outgoingScene,
    outgoingMediaElement,
    crossfadeProgress = 1,
  } = params;
  const w = CANVAS_WIDTH;
  const h = CANVAS_HEIGHT;

  // Warm archival paper closing spread
  ctx.fillStyle = '#FAF8F3';
  ctx.fillRect(0, 0, w, h);

  const t = Math.max(0, Math.min(1, crossfadeProgress));
  const smoothBlend = t * t * (3 - 2 * t);

  // Smoothly dissolve from the final scene artwork down to a whisper-soft 8% paper echo
  if (outgoingScene) {
    const residualEchoAlpha = 1 - smoothBlend * 0.92;
    drawSceneVisualLayer({
      ctx,
      scene: outgoingScene,
      sceneProgress: 1,
      mediaElement: outgoingMediaElement ?? null,
      storyTitle,
      alpha: Math.max(0.08, residualEchoAlpha),
    });
  }

  // Soft warm archival radial veil to ensure crisp legibility for the closing typography
  ctx.save();
  ctx.globalAlpha = smoothBlend;
  const radial = ctx.createRadialGradient(w / 2, h / 2, 120, w / 2, h / 2, w * 0.62);
  radial.addColorStop(0, 'rgba(250, 248, 243, 0.94)');
  radial.addColorStop(0.65, 'rgba(250, 248, 243, 0.86)');
  radial.addColorStop(1, 'rgba(244, 240, 232, 0.92)');
  ctx.fillStyle = radial;
  ctx.fillRect(0, 0, w, h);

  // Delicate archival bookplate inner hairline border
  ctx.strokeStyle = 'rgba(24, 24, 27, 0.1)';
  ctx.lineWidth = 1;
  ctx.strokeRect(36, 36, w - 72, h - 72);
  ctx.restore();

  // Fade in the closing colophon smoothly right as the final scene settles
  const textFade = Math.max(0, Math.min(1, (endCardProgress - 0.14) / 0.3));
  const textAlpha = textFade * textFade * (3 - 2 * textFade);
  const floatOffsetY = (1 - textAlpha) * 10;

  if (textAlpha > 0.01) {
    ctx.save();
    ctx.globalAlpha = textAlpha;
    ctx.textAlign = 'center';

    const primaryTitle =
      captionMode === 'en' ? storyTitle : nativeTitle || storyTitle;
    const showSecondaryTitle =
      Boolean(storyTitle && nativeTitle && storyTitle.trim() !== nativeTitle.trim()) &&
      captionMode !== 'en' &&
      captionMode !== 'native' &&
      captionMode !== 'zh';

    const closingLabel =
      language === 'zh'
        ? captionMode === 'en'
          ? 'T H E   E N D'
          : captionMode === 'zh' || captionMode === 'native'
            ? '完'
            : '完   ·   T H E   E N D'
        : 'T H E   E N D';

    const centerY = h / 2 + floatOffsetY;

    // Cinnabar red picture-book ornament rule
    ctx.fillStyle = '#D63A2A';
    ctx.fillRect(w / 2 - 28, centerY - 64, 56, 2.5);

    // Primary story title
    ctx.fillStyle = '#18181B';
    ctx.font = '600 46px "Fraunces", "Noto Serif SC", Georgia, serif';
    ctx.fillText(primaryTitle, w / 2, centerY - 6);

    // Optional paired bilingual title
    if (showSecondaryTitle) {
      ctx.fillStyle = '#57534E';
      ctx.font = '400 22px "Plus Jakarta Sans", "Noto Sans SC", sans-serif';
      ctx.fillText(storyTitle, w / 2, centerY + 34);
    }

    // Closing colophon ("完 · THE END" or "THE END")
    ctx.fillStyle = '#78716C';
    ctx.font = '500 16px "JetBrains Mono", "Noto Sans SC", monospace';
    ctx.fillText(closingLabel, w / 2, centerY + (showSecondaryTitle ? 82 : 52));
    ctx.restore();
  }

  // Outer frame edge
  ctx.save();
  ctx.strokeStyle = 'rgba(24, 24, 27, 0.08)';
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, w - 1, h - 1);
  ctx.restore();
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load image asset'));
    img.src = src;
  });
}

export function loadVideoElement(src: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.crossOrigin = 'anonymous';
    video.muted = true;
    video.playsInline = true;
    // Never loop mid-scene: each AI clip plays once from start to finish cleanly
    video.loop = false;
    video.preload = 'auto';
    video.onloadeddata = () => resolve(video);
    video.onerror = () => reject(new Error('Failed to load video clip'));
    video.src = src;
    video.load();
  });
}

async function decodeDataUrlAudio(
  audioCtx: AudioContext,
  dataUrl: string
): Promise<AudioBuffer | null> {
  try {
    const res = await fetch(dataUrl);
    const arr = await res.arrayBuffer();
    return await audioCtx.decodeAudioData(arr.slice(0));
  } catch {
    return null;
  }
}

export async function exportStoryFilmWebm(params: {
  project: StoryProject;
  onProgress: (percent: number, label: string) => void;
  signal: AbortSignal;
}): Promise<Blob> {
  const { project, onProgress, signal } = params;
  const scenes = project.scenes;
  if (scenes.length === 0) {
    throw new Error('No scenes available to export.');
  }

  if (typeof MediaRecorder === 'undefined') {
    throw new Error('This browser does not support MediaRecorder video export.');
  }

  onProgress(3, 'Loading collage frames and audio tracks...');

  const canvas = document.createElement('canvas');
  canvas.width = CANVAS_WIDTH;
  canvas.height = CANVAS_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize 2D export canvas.');
  }

  const audioCtx = new AudioContext();
  if (audioCtx.state === 'suspended') {
    await audioCtx.resume();
  }
  const audioDest = audioCtx.createMediaStreamDestination();

  // Preload all visual & audio assets (strictly single-shot <= 15s per beat)
  const sceneAssets = await Promise.all(
    scenes.map(async (scene) => {
      let visual: HTMLImageElement | HTMLVideoElement | null = null;
      if (scene.motionMode === 'ai-video' && scene.videoClipUrl) {
        try {
          visual = await loadVideoElement(scene.videoClipUrl);
        } catch {
          visual = scene.keyframeImage ? await loadImageElement(scene.keyframeImage).catch(() => null) : null;
        }
      } else if (scene.keyframeImage) {
        visual = await loadImageElement(scene.keyframeImage).catch(() => null);
      }
      const narrationBuf = scene.narrationAudio
        ? await decodeDataUrlAudio(audioCtx, scene.narrationAudio)
        : null;
      return {
        scene,
        visual,
        narrationBuf,
        durationSec: getEffectiveSceneDuration(scene),
      };
    })
  );

  const musicBuffer = project.musicAudio
    ? await decodeDataUrlAudio(audioCtx, project.musicAudio)
    : null;

  if (signal.aborted) {
    await audioCtx.close();
    throw new Error('Export cancelled.');
  }

  // Pick best supported WebM MIME type
  const mimeCandidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ];
  const chosenMime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';

  const canvasStream = canvas.captureStream(30);
  const combinedTracks: MediaStreamTrack[] = [
    ...canvasStream.getVideoTracks(),
    ...audioDest.stream.getAudioTracks(),
  ];
  const combinedStream = new MediaStream(combinedTracks);

  const chunks: Blob[] = [];
  const recorder = chosenMime
    ? new MediaRecorder(combinedStream, { mimeType: chosenMime, videoBitsPerSecond: 4_500_000 })
    : new MediaRecorder(combinedStream);

  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) {
      chunks.push(ev.data);
    }
  };

  const recorderStopped = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: chosenMime || 'video/webm' }));
    recorder.onerror = () => reject(new Error('Video encoder failed during export.'));
  });

  // Start looping background music if available
  let musicSource: AudioBufferSourceNode | null = null;
  let musicGain: GainNode | null = null;
  if (musicBuffer) {
    musicSource = audioCtx.createBufferSource();
    musicSource.buffer = musicBuffer;
    musicSource.loop = true;
    musicGain = audioCtx.createGain();
    musicGain.gain.value = Math.max(0.04, Math.min(0.85, project.musicVolume));
    musicSource.connect(musicGain);
    musicGain.connect(audioDest);
    musicSource.start();
  }

  recorder.start(250);

  const totalDurationSec =
    sceneAssets.reduce((sum, item) => sum + item.durationSec, 0) + END_CARD_DURATION_SEC;
  let elapsedBeforeScene = 0;

  try {
    for (let i = 0; i < sceneAssets.length; i++) {
      if (signal.aborted) {
        throw new Error('Export cancelled.');
      }
      const { scene, visual, narrationBuf, durationSec } = sceneAssets[i];
      const previousAsset = i > 0 ? sceneAssets[i - 1] : null;

      if (visual instanceof HTMLVideoElement) {
        visual.loop = false;
        visual.currentTime = 0;
        await visual.play().catch(() => {});
      }

      // Play scene voiceover after brief picture-book breathing pre-roll & duck music smoothly underneath
      let narrationSource: AudioBufferSourceNode | null = null;
      const preRollSec = i > 0 ? NARRATION_PREROLL_SEC : 0.15;
      if (narrationBuf) {
        if (musicGain) {
          musicGain.gain.setTargetAtTime(
            Math.max(0.04, project.musicVolume * 0.45),
            audioCtx.currentTime,
            0.15
          );
        }
        narrationSource = audioCtx.createBufferSource();
        narrationSource.buffer = narrationBuf;
        narrationSource.connect(audioDest);
        narrationSource.start(audioCtx.currentTime + preRollSec);
      } else if (musicGain) {
        musicGain.gain.setTargetAtTime(project.musicVolume, audioCtx.currentTime, 0.15);
      }

      const startTime = performance.now();
      const durationMs = durationSec * 1000;
      const crossfadeMs = Math.min(CROSSFADE_DURATION_SEC * 1000, durationMs * 0.35);

      await new Promise<void>((resolve) => {
        const tick = () => {
          if (signal.aborted) {
            resolve();
            return;
          }
          const elapsedMs = performance.now() - startTime;
          const sceneProgress = Math.min(1, elapsedMs / durationMs);
          const crossfadeProgress =
            previousAsset && crossfadeMs > 0 ? Math.min(1, elapsedMs / crossfadeMs) : 1;

          drawStoryFrame({
            ctx,
            scene,
            sceneProgress,
            mediaElement: visual,
            captionMode: project.captionMode,
            language: project.language,
            storyTitle: project.title,
            outgoingScene: previousAsset?.scene ?? null,
            outgoingMediaElement: previousAsset?.visual ?? null,
            crossfadeProgress,
            isFirstScene: i === 0,
            isFinalScene: i === sceneAssets.length - 1,
            isPlaying: true,
          });

          const globalPercent = Math.min(
            98,
            Math.round(((elapsedBeforeScene + elapsedMs / 1000) / totalDurationSec) * 95) + 3
          );
          onProgress(
            globalPercent,
            `Recording scene ${i + 1} of ${sceneAssets.length}: ${scene.title}`
          );

          if (elapsedMs >= durationMs) {
            resolve();
          } else {
            requestAnimationFrame(tick);
          }
        };
        requestAnimationFrame(tick);
      });

      if (narrationSource) {
        try {
          narrationSource.stop();
        } catch {
          // Already ended
        }
      }
      if (visual instanceof HTMLVideoElement) {
        visual.pause();
      }
      elapsedBeforeScene += durationSec;
    }

    // Render graceful picture-book closing plate + smooth acoustic soundtrack fade-out
    if (!signal.aborted && sceneAssets.length > 0) {
      const lastAsset = sceneAssets[sceneAssets.length - 1];
      if (musicGain) {
        const now = audioCtx.currentTime;
        const swellVol = Math.max(0.05, Math.min(0.85, project.musicVolume * 0.75));
        musicGain.gain.cancelScheduledValues(now);
        musicGain.gain.setValueAtTime(musicGain.gain.value, now);
        musicGain.gain.linearRampToValueAtTime(swellVol, now + 0.6);
        musicGain.gain.linearRampToValueAtTime(0.0001, now + END_CARD_DURATION_SEC - 0.15);
      }

      const endStart = performance.now();
      const endDurationMs = END_CARD_DURATION_SEC * 1000;
      const endCrossfadeMs = END_CARD_CROSSFADE_SEC * 1000;

      await new Promise<void>((resolve) => {
        const tick = () => {
          if (signal.aborted) {
            resolve();
            return;
          }
          const elapsedMs = performance.now() - endStart;
          const endCardProgress = Math.min(1, elapsedMs / endDurationMs);
          const crossfadeProgress = Math.min(1, elapsedMs / endCrossfadeMs);

          drawEndCardFrame({
            ctx,
            storyTitle: project.title,
            nativeTitle: project.nativeTitle,
            language: project.language,
            captionMode: project.captionMode,
            endCardProgress,
            outgoingScene: lastAsset.scene,
            outgoingMediaElement: lastAsset.visual,
            crossfadeProgress,
          });

          const globalPercent = Math.min(
            98,
            Math.round(((elapsedBeforeScene + elapsedMs / 1000) / totalDurationSec) * 95) + 3
          );
          onProgress(globalPercent, 'Recording closing picture-book plate...');

          if (elapsedMs >= endDurationMs) {
            resolve();
          } else {
            requestAnimationFrame(tick);
          }
        };
        requestAnimationFrame(tick);
      });
    }

    onProgress(99, 'Finalizing WebM storybook film...');
    recorder.stop();
    const blob = await recorderStopped;
    onProgress(100, 'Export complete');
    return blob;
  } finally {
    if (musicSource) {
      try {
        musicSource.stop();
      } catch {
        // Ignore
      }
    }
    if (recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        // Ignore
      }
    }
    await audioCtx.close().catch(() => {});
  }
}
