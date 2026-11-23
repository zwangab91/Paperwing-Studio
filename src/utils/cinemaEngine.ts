import type { CaptionMode, StoryLanguage, StoryProject, StoryScene } from '../types/studio';

export const CANVAS_WIDTH = 1280;
export const CANVAS_HEIGHT = 720;

export function getEffectiveSceneDuration(scene: StoryScene): number {
  if (scene.narrationDurationSec && scene.narrationDurationSec > 0) {
    return Math.max(scene.durationSec, Math.ceil(scene.narrationDurationSec + 0.8));
  }
  return Math.max(4, scene.durationSec || 6);
}

export function getSceneCaptionLines(
  scene: StoryScene,
  captionMode: CaptionMode,
  language: StoryLanguage
): string[] {
  if (captionMode === 'off') return [];
  if (captionMode === 'en') return [scene.captionEn || scene.narrationText].filter(Boolean);
  if (captionMode === 'zh') return [scene.captionZh || scene.narrationText].filter(Boolean);
  if (captionMode === 'native') {
    return [language === 'zh' ? scene.captionZh || scene.narrationText : scene.captionEn || scene.narrationText].filter(
      Boolean
    );
  }
  // bilingual: primary native line first, paired translation second
  const primary = language === 'zh' ? scene.captionZh || scene.narrationText : scene.captionEn || scene.narrationText;
  const secondary = language === 'zh' ? scene.captionEn : scene.captionZh;
  return [primary, secondary].filter((line, idx, arr) => Boolean(line) && arr.indexOf(line) === idx);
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

export function drawStoryFrame(params: {
  ctx: CanvasRenderingContext2D;
  scene: StoryScene;
  sceneProgress: number; // 0..1 within current scene
  mediaElement: HTMLImageElement | HTMLVideoElement | null;
  captionMode: CaptionMode;
  language: StoryLanguage;
  storyTitle: string;
}) {
  const { ctx, scene, sceneProgress, mediaElement, captionMode, language, storyTitle } = params;
  const w = CANVAS_WIDTH;
  const h = CANVAS_HEIGHT;

  // Base archival paper surface
  ctx.fillStyle =
    scene.backgroundTone === 'moonlit-indigo'
      ? '#162038'
      : scene.backgroundTone === 'warm-dusk'
        ? '#F7EFE4'
        : '#FAF8F3';
  ctx.fillRect(0, 0, w, h);

  // Subtle fade-in / fade-out envelope for smooth picture-book page cadence
  const fadeIn = Math.min(1, sceneProgress / 0.08);
  const fadeOut = Math.min(1, (1 - sceneProgress) / 0.08);
  const alpha = Math.max(0.05, Math.min(fadeIn, fadeOut));

  ctx.save();
  ctx.globalAlpha = alpha;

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

  // Soft archival paper border vignette
  ctx.save();
  ctx.strokeStyle = 'rgba(24, 24, 27, 0.08)';
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, w - 1, h - 1);
  ctx.restore();

  // Measured contrast scrim & storybook captions
  const captionLines = getSceneCaptionLines(scene, captionMode, language);
  if (captionLines.length > 0) {
    const scrimGrad = ctx.createLinearGradient(0, h - 220, 0, h);
    scrimGrad.addColorStop(0, 'rgba(18, 18, 22, 0)');
    scrimGrad.addColorStop(0.45, 'rgba(18, 18, 22, 0.52)');
    scrimGrad.addColorStop(1, 'rgba(18, 18, 22, 0.84)');
    ctx.fillStyle = scrimGrad;
    ctx.fillRect(0, h - 220, w, 220);

    ctx.textAlign = 'center';
    const maxTextWidth = w - 180;
    const renderedBlocks: Array<{ text: string; isSecondary: boolean }> = [];

    captionLines.forEach((rawLine, idx) => {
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
  }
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
    video.loop = true;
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

  // Preload all visual & audio assets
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

  const totalDurationSec = sceneAssets.reduce((sum, item) => sum + item.durationSec, 0);
  let elapsedBeforeScene = 0;

  try {
    for (let i = 0; i < sceneAssets.length; i++) {
      if (signal.aborted) {
        throw new Error('Export cancelled.');
      }
      const { scene, visual, narrationBuf, durationSec } = sceneAssets[i];

      if (visual instanceof HTMLVideoElement) {
        visual.currentTime = 0;
        await visual.play().catch(() => {});
      }

      // Play scene voiceover & duck music smoothly underneath
      let narrationSource: AudioBufferSourceNode | null = null;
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
        narrationSource.start();
      } else if (musicGain) {
        musicGain.gain.setTargetAtTime(project.musicVolume, audioCtx.currentTime, 0.15);
      }

      const startTime = performance.now();
      const durationMs = durationSec * 1000;

      await new Promise<void>((resolve) => {
        const tick = () => {
          if (signal.aborted) {
            resolve();
            return;
          }
          const elapsedMs = performance.now() - startTime;
          const sceneProgress = Math.min(1, elapsedMs / durationMs);

          drawStoryFrame({
            ctx,
            scene,
            sceneProgress,
            mediaElement: visual,
            captionMode: project.captionMode,
            language: project.language,
            storyTitle: project.title,
          });

          const globalPercent = Math.min(
            98,
            Math.round(((elapsedBeforeScene + (elapsedMs / 1000)) / totalDurationSec) * 95) + 3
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
