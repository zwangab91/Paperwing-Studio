import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  CharacterProfile,
  LocaleAudioBundle,
  LocaleSceneAudio,
  MoodCueTrack,
  SceneMusicMood,
  StoryLanguage,
  StoryProject,
  StoryScene,
  StyleProfile,
} from '../src/types/studio.ts';

export const ARCHIVE_BASE_DIR = path.resolve(process.cwd(), 'public', 'assets', 'aistudio');
const PILOT_IMAGES_DIR = path.resolve(process.cwd(), 'src', 'assets', 'images');

const TITLE_CARD_DURATION_SEC = 2.6;
const END_CARD_DURATION_SEC = 3.5;
const NARRATION_PREROLL_SEC = 0.15;
const CROSSFADE_DURATION_SEC = 0.9;

const ALLOWED_MIME_EXT: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/wave': '.wav',
  'audio/mpeg': '.mp3',
  'audio/mp3': '.mp3',
  'audio/ogg': '.ogg',
};

const ALLOWED_BINARY_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.mp4', '.webm', '.wav', '.mp3', '.ogg']);
const ALLOWED_HISTORY_EXTS = new Set([...ALLOWED_BINARY_EXTS, '.txt']);
const HISTORY_DIR_NAME = '_history';
const HISTORY_FILE_REGEX = /^(v(\d{3,}))_(\d{8}-\d{6})_(.+)$/;

const MUSIC_MOODS: SceneMusicMood[] = ['heroic-warm', 'somber-tense', 'joyful-finale'];

export class ArchiveLockedError extends Error {
  statusCode = 423;
  constructor(archiveKey: string) {
    super(
      `Studio archive "${archiveKey}" is locked as a Golden Master. Unlock it or save to a new folder (e.g., ${archiveKey}_v2).`
    );
    this.name = 'ArchiveLockedError';
  }
}

export function sanitizeSlug(raw: unknown, fallback: string): string {
  const cleaned = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return fallback;
  }
  return cleaned;
}

export function resolveArchiveDir(seriesRaw: unknown, projectRaw: unknown): {
  series: string;
  project: string;
  dir: string;
  publicBaseUrl: string;
} {
  const series = sanitizeSlug(seriesRaw, 'custom');
  const project = sanitizeSlug(projectRaw, 'story');
  const dir = path.resolve(ARCHIVE_BASE_DIR, series, project);
  if (!dir.startsWith(ARCHIVE_BASE_DIR + path.sep)) {
    throw new Error('Invalid archive path outside studio root.');
  }
  return {
    series,
    project,
    dir,
    publicBaseUrl: `/assets/aistudio/${series}/${project}`,
  };
}

function resolveSafeChild(parentDir: string, ...segments: string[]): string {
  const target = path.resolve(parentDir, ...segments);
  if (target !== parentDir && !target.startsWith(parentDir + path.sep)) {
    throw new Error('Attempted path traversal outside studio archive.');
  }
  return target;
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

function sha256Buffer(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function formatHistoryTimestamp(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}-${pad(
    date.getUTCHours()
  )}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`;
}

function classifyHistoryMediaKind(ext: string): 'image' | 'video' | 'audio' | 'text' {
  if (['.png', '.jpg', '.jpeg', '.webp'].includes(ext)) return 'image';
  if (['.mp4', '.webm'].includes(ext)) return 'video';
  if (['.wav', '.mp3', '.ogg'].includes(ext)) return 'audio';
  return 'text';
}

async function isArchiveLocked(archiveDir: string): Promise<boolean> {
  const manifestPath = resolveSafeChild(archiveDir, 'project_manifest.json');
  if (!(await fileExists(manifestPath))) return false;
  try {
    const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
    return Boolean(manifest?.archiveRef?.locked);
  } catch {
    return false;
  }
}

async function assertArchiveUnlocked(archiveDir: string, archiveKey: string): Promise<void> {
  if (await isArchiveLocked(archiveDir)) {
    throw new ArchiveLockedError(archiveKey);
  }
}

/**
 * Non-destructive automatic take versioning:
 * Before overwriting an existing asset with different bytes, copies the previous file into
 * `<parentDir>/_history/v<NNN>_<YYYYMMDD-HHMMSS>_<filename>`.
 * Identical SHA-256 content returns `{ unchanged: true }` so duplicate takes are never created.
 */
async function archiveExistingFileIfChanged(params: {
  targetPath: string;
  incomingBuffer?: Buffer;
  forceArchive?: boolean;
}): Promise<{ archived: boolean; unchanged: boolean; historyPath?: string }> {
  const { targetPath, incomingBuffer, forceArchive = false } = params;
  if (!(await fileExists(targetPath))) {
    return { archived: false, unchanged: false };
  }

  let existingBuf: Buffer;
  try {
    existingBuf = await fs.readFile(targetPath);
  } catch {
    return { archived: false, unchanged: false };
  }

  if (!forceArchive && incomingBuffer) {
    if (
      existingBuf.length === incomingBuffer.length &&
      sha256Buffer(existingBuf) === sha256Buffer(incomingBuffer)
    ) {
      return { archived: false, unchanged: true };
    }
  }

  const parentDir = path.dirname(targetPath);
  const fileName = path.basename(targetPath);
  const historyDir = resolveSafeChild(parentDir, HISTORY_DIR_NAME);
  await fs.mkdir(historyDir, { recursive: true });

  let maxVer = 0;
  try {
    const entries = await fs.readdir(historyDir);
    for (const entry of entries) {
      const m = entry.match(HISTORY_FILE_REGEX);
      if (m) {
        const verNum = Number.parseInt(m[2], 10);
        if (Number.isFinite(verNum) && verNum > maxVer) {
          maxVer = verNum;
        }
      }
    }
  } catch {
    // Ignore
  }

  const nextVer = `v${String(maxVer + 1).padStart(3, '0')}`;
  const historyFileName = `${nextVer}_${formatHistoryTimestamp()}_${fileName}`;
  const historyPath = resolveSafeChild(historyDir, historyFileName);
  await fs.copyFile(targetPath, historyPath);
  return { archived: true, unchanged: false, historyPath };
}

async function countArchiveHistoryFiles(archiveDir: string): Promise<number> {
  let count = 0;
  const walk = async (dir: string) => {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink() || entry.name.startsWith('.')) continue;
      const full = resolveSafeChild(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === HISTORY_DIR_NAME) {
          try {
            const histFiles = await fs.readdir(full, { withFileTypes: true });
            for (const hf of histFiles) {
              if (hf.isFile() && HISTORY_FILE_REGEX.test(hf.name)) {
                count++;
              }
            }
          } catch {
            // Ignore
          }
        } else {
          await walk(full);
        }
      }
    }
  };
  await walk(archiveDir);
  return count;
}

async function getCacheBustedUrl(publicBaseUrl: string, archiveDir: string, relPath: string): Promise<string | undefined> {
  const full = resolveSafeChild(archiveDir, relPath);
  try {
    const stat = await fs.stat(full);
    if (!stat.isFile()) return undefined;
    const normalized = relPath.split(path.sep).join('/');
    return `${publicBaseUrl}/${normalized}?v=${Math.floor(stat.mtimeMs)}`;
  } catch {
    return undefined;
  }
}

async function findFirstExistingAsset(
  archiveDir: string,
  relBaseWithoutExt: string,
  exts: string[]
): Promise<string | undefined> {
  for (const ext of exts) {
    const rel = `${relBaseWithoutExt}${ext}`;
    if (await fileExists(resolveSafeChild(archiveDir, rel))) {
      return rel;
    }
  }
  return undefined;
}

function parseDataUrl(input: string): { mimeType: string; ext: string; buffer: Buffer } | null {
  const match = input.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) return null;
  const mimeType = match[1].toLowerCase().trim();
  const ext = ALLOWED_MIME_EXT[mimeType];
  if (!ext) return null;
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0) return null;
  return { mimeType, ext, buffer };
}

async function resolveLocalSourceFile(urlOrPath: string): Promise<{ fullPath: string; ext: string } | null> {
  const cleanUrl = urlOrPath.split('?')[0].trim();
  if (cleanUrl.startsWith('/assets/aistudio/')) {
    const rel = cleanUrl.slice('/assets/aistudio/'.length);
    const full = path.resolve(ARCHIVE_BASE_DIR, rel);
    if (!full.startsWith(ARCHIVE_BASE_DIR + path.sep)) return null;
    if (!(await fileExists(full))) return null;
    return { fullPath: full, ext: path.extname(full).toLowerCase() || '.bin' };
  }
  if (cleanUrl.startsWith('/src/assets/images/')) {
    const rel = cleanUrl.slice('/src/assets/images/'.length);
    const full = path.resolve(PILOT_IMAGES_DIR, rel);
    if (!full.startsWith(PILOT_IMAGES_DIR + path.sep)) return null;
    if (!(await fileExists(full))) return null;
    return { fullPath: full, ext: path.extname(full).toLowerCase() || '.jpg' };
  }
  return null;
}

/**
 * Persists a media value (data URL or local asset URL) into archiveDir/relBaseWithoutExt.<ext>.
 * Returns the relative path written or preserved, or undefined if no media exists.
 */
async function persistMediaAsset(params: {
  value: string | undefined;
  archiveDir: string;
  relBaseWithoutExt: string;
  preferredExts: string[];
  defaultExt: string;
}): Promise<{ relPath?: string; written: boolean }> {
  const { value, archiveDir, relBaseWithoutExt, preferredExts, defaultExt } = params;

  if (!value || !value.trim()) {
    const existing = await findFirstExistingAsset(archiveDir, relBaseWithoutExt, preferredExts);
    return { relPath: existing, written: false };
  }

  // Case 1: Inline data URL -> decode & write (non-destructively archiving previous take first)
  if (value.startsWith('data:')) {
    const parsed = parseDataUrl(value);
    if (!parsed) {
      return { relPath: undefined, written: false };
    }
    const relPath = `${relBaseWithoutExt}${parsed.ext}`;
    const targetPath = resolveSafeChild(archiveDir, relPath);
    await fs.mkdir(path.dirname(targetPath), { recursive: true });

    // Archive & remove older sibling extensions if extension changed (e.g., .jpg -> .png)
    for (const ext of preferredExts) {
      if (ext !== parsed.ext) {
        const altPath = resolveSafeChild(archiveDir, `${relBaseWithoutExt}${ext}`);
        if (await fileExists(altPath)) {
          await archiveExistingFileIfChanged({ targetPath: altPath, forceArchive: true }).catch(() => {});
          await fs.rm(altPath, { force: true }).catch(() => {});
        }
      }
    }

    const versionCheck = await archiveExistingFileIfChanged({
      targetPath,
      incomingBuffer: parsed.buffer,
    });
    if (versionCheck.unchanged) {
      return { relPath, written: false };
    }

    await fs.writeFile(targetPath, parsed.buffer);
    return { relPath, written: true };
  }

  // Case 2: Local workspace URL (/assets/aistudio/... or /src/assets/images/...)
  const localSrc = await resolveLocalSourceFile(value);
  if (localSrc) {
    const ext = preferredExts.includes(localSrc.ext) ? localSrc.ext : defaultExt;
    const relPath = `${relBaseWithoutExt}${ext}`;
    const targetPath = resolveSafeChild(archiveDir, relPath);
    if (path.resolve(localSrc.fullPath) === path.resolve(targetPath)) {
      return { relPath, written: false };
    }
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    const srcBuf = await fs.readFile(localSrc.fullPath);
    const versionCheck = await archiveExistingFileIfChanged({
      targetPath,
      incomingBuffer: srcBuf,
    });
    if (versionCheck.unchanged) {
      return { relPath, written: false };
    }
    await fs.writeFile(targetPath, srcBuf);
    return { relPath, written: true };
  }

  const existing = await findFirstExistingAsset(archiveDir, relBaseWithoutExt, preferredExts);
  return { relPath: existing, written: false };
}

function sceneFolderSlug(scene: StoryScene, idx: number): string {
  const num = String(idx + 1).padStart(2, '0');
  const asciiTitle = String(scene.title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);
  const safeId = sanitizeSlug(scene.id, `beat-${num}`).slice(0, 24);
  return `scene_${num}_${asciiTitle || safeId}`;
}

function computeSceneDurationSec(
  scene: StoryScene,
  isFinalScene: boolean,
  masterTracks?: Record<string, string>
): number {
  const closingTail = isFinalScene ? 0.45 : 0;
  if (
    scene.oneTakeTrackId &&
    masterTracks?.[scene.oneTakeTrackId] &&
    typeof scene.oneTakeStartSec === 'number' &&
    typeof scene.oneTakeEndSec === 'number' &&
    scene.oneTakeEndSec > scene.oneTakeStartSec + 0.1
  ) {
    return Math.max(2.0, Math.round((scene.oneTakeEndSec - scene.oneTakeStartSec + closingTail) * 100) / 100);
  }
  if (scene.narrationDurationSec && scene.narrationDurationSec > 0) {
    return Math.max(2.5, Math.round((scene.narrationDurationSec + NARRATION_PREROLL_SEC + closingTail) * 100) / 100);
  }
  if (scene.motionMode === 'ai-video' && scene.videoClipUrl && scene.videoDurationSec) {
    const dissolveLead = isFinalScene ? 0.45 : 0.65;
    return Math.max(3, Math.round(Math.max(3, scene.videoDurationSec - dissolveLead) * 100) / 100);
  }
  return Math.max(4, scene.durationSec || 6);
}

function formatSrtTime(sec: number): string {
  const safe = Math.max(0, sec);
  const msTotal = Math.round(safe * 1000);
  const hours = Math.floor(msTotal / 3_600_000);
  const minutes = Math.floor((msTotal % 3_600_000) / 60_000);
  const seconds = Math.floor((msTotal % 60_000) / 1000);
  const millis = msTotal % 1000;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')},${String(millis).padStart(3, '0')}`;
}

function buildSrtContent(entries: Array<{ startSec: number; endSec: number; lines: string[] }>): string {
  const blocks: string[] = [];
  let idx = 1;
  for (const entry of entries) {
    const cleanLines = entry.lines.map((l) => l.trim()).filter(Boolean);
    if (cleanLines.length === 0) continue;
    blocks.push(
      `${idx}\n${formatSrtTime(entry.startSec)} --> ${formatSrtTime(entry.endSec)}\n${cleanLines.join('\n')}`
    );
    idx++;
  }
  return blocks.join('\n\n') + (blocks.length ? '\n' : '');
}

function buildArtDirectionMarkdown(project: StoryProject): string {
  const paletteLines = (project.styleProfile.palette || [])
    .map((p) => `- **${p.name}** (\`${p.hex}\`): ${p.usage}`)
    .join('\n');

  const castLines = (project.characters || [])
    .map(
      (c) =>
        `### ${c.name} (\`${c.id}\`)\n- **Role**: ${c.role}\n- **Locked Visual Identity**: ${c.description}\n`
    )
    .join('\n');

  return [
    `# Art Direction & Visual Bible — ${project.nativeTitle} (${project.title})`,
    '',
    '## Paper Collage Craft Parameters',
    `- **Paper Texture**: \`${project.styleProfile.paperTexture}\``,
    `- **Cutout Edge Style**: \`${project.styleProfile.edgeStyle}\``,
    `- **Backdrop Board**: \`${project.styleProfile.backdropStyle}\``,
    '',
    '## Combined Character Bible',
    project.styleProfile.characterBible || '_Not set_',
    '',
    '## Art Direction Notes',
    project.styleProfile.styleNotes || '_Not set_',
    '',
    '## Painted Paper Swatch Palette',
    paletteLines || '_No swatches_',
    '',
    '## Character Cast Roster',
    castLines || '_No individual cast entries_',
    '',
  ].join('\n');
}

function buildScenePromptsTxt(scene: StoryScene, idx: number): string {
  return [
    `# Scene ${String(idx + 1).padStart(2, '0')} — ${scene.title}`,
    `Scene ID: ${scene.id}`,
    `Background Tone: ${scene.backgroundTone}`,
    `Music Mood: ${scene.musicMood || 'heroic-warm'}`,
    `Cast Character IDs: ${(scene.characterIds || []).join(', ') || '(none / scenery only)'}`,
    `Reference Mode: ${scene.referenceMode || 'auto'} (last resolved: ${scene.lastResolvedReferenceMode || 'n/a'})`,
    `Motion Mode: ${scene.motionMode}`,
    `Duration: ${scene.durationSec}s (recorded VO: ${scene.narrationDurationSec ?? 'n/a'}s, AI clip: ${scene.videoDurationSec ?? 'n/a'}s)`,
    '',
    '## Narration (Active Locale)',
    scene.narrationText || '',
    '',
    '## Paired Translation',
    scene.translationText || '',
    '',
    '## Stage 3 Visual Prompt (Frame 0 Keyframe)',
    scene.visualPrompt || '',
    '',
    '## Stage 4 Motion Choreography (Start -> Middle -> End)',
    scene.motionPrompt || '',
    '',
  ].join('\n');
}

function buildArchiveReadme(params: {
  project: StoryProject;
  series: string;
  projectSlug: string;
  locales: StoryLanguage[];
}): string {
  const { project, series, projectSlug, locales } = params;
  return [
    `# ${project.nativeTitle} (${project.title}) — Studio Production Archive`,
    '',
    `- **Archive Location**: \`public/assets/aistudio/${series}/${projectSlug}/\``,
    `- **Primary Language**: \`${project.language}\``,
    `- **Available Audio Locales**: ${locales.map((l) => `\`${l}\``).join(', ')}`,
    `- **Scenes**: ${project.scenes.length}`,
    `- **Cast Characters**: ${(project.characters || []).length}`,
    '',
    '## Studio Department Structure',
    '- `project_manifest.json` — Master production index linking all stage assets by relative path.',
    '- `01_story/` — Editable `manuscript.txt`, `pronunciation_guide.txt`, `grounding_trace.json`, `storyboard.json`, and per-locale `scripts/<locale>.json`.',
    '- `02_lookdev/` — `style_bible.json`, `art_direction.md`, `cover.*`, `master_reference_sheet.*`, and locked per-character turnaround kits under `characters/<id>/`.',
    '- `03_scenes/scene_XX_<slug>/` — One self-contained folder per scene storing `scene.json`, `prompts.txt`, `keyframe.*`, `clip.mp4`, and per-locale `vo_<locale>.wav`.',
    '- `04_audio/` — Full continuous One-Take narration masters (`narration/<locale>/one_take_*.wav` + `timing_map.json`) and mood-scored music cues (`music/*.mp3` + `cues.json`).',
    '- `05_subtitles/` — Standard SubRip subtitles (`captions_zh.srt`, `captions_en.srt`, `captions_bilingual.srt`).',
    '- `06_renders/` — Editorial `timeline.json` and exported `master_<locale>.mp4` / `.webm` films.',
    '- `scripts/` — Standalone offline FFmpeg assembly pipeline (`rebuild_film.sh` + `rebuild_film.mjs`).',
    '',
    '## Rebuilding the Film Offline with FFmpeg',
    '```bash',
    `cd public/assets/aistudio/${series}/${projectSlug}`,
    './scripts/rebuild_film.sh --locale zh',
    '# Or build the English-dubbed version over the exact same locked visuals:',
    './scripts/rebuild_film.sh --locale en --subtitles mux',
    '```',
    '',
    '## Editing Assets & Reloading in Paperwing Studio',
    'You can edit `01_story/manuscript.txt`, replace any `03_scenes/scene_XX_*/keyframe.png`, `clip.mp4`, or `vo_<locale>.wav`, then click **Load** in the Studio Archive panel inside Paperwing Studio to rehydrate your changes directly into the browser workspace.',
    '',
  ].join('\n');
}

function buildRebuildScriptMjs(): string {
  return `#!/usr/bin/env node
/**
 * Paperwing Studio — Standalone Offline FFmpeg Film Rebuilder
 *
 * Reconstructs a full H.264/AAC MP4 directly from this studio archive folder
 * without needing a browser. Swap any scene keyframe, AI video clip, locale
 * voiceover WAV, music cue MP3, or SRT subtitle on disk and run:
 *
 *   ./scripts/rebuild_film.sh --locale zh
 *   ./scripts/rebuild_film.sh --locale en --subtitles mux
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function parseArgs(argv) {
  const opts = { locale: null, subtitles: 'mux', output: null, musicVolume: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--locale' && argv[i + 1]) opts.locale = argv[++i];
    else if (arg === '--subtitles' && argv[i + 1]) opts.subtitles = argv[++i];
    else if (arg === '--output' && argv[i + 1]) opts.output = argv[++i];
    else if (arg === '--music-volume' && argv[i + 1]) opts.musicVolume = Number(argv[++i]);
  }
  return opts;
}

function runFfmpeg(args, label) {
  const res = spawnSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', ...args], {
    stdio: 'inherit',
    shell: false,
  });
  if (res.status !== 0) {
    throw new Error(\`FFmpeg failed during \${label} (exit \${res.status})\`);
  }
}

function resolveFile(rel) {
  if (!rel) return null;
  const p = path.resolve(ROOT, rel);
  return fs.existsSync(p) ? p : null;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const timelinePath = path.join(ROOT, '06_renders', 'timeline.json');
  if (!fs.existsSync(timelinePath)) {
    throw new Error('Missing 06_renders/timeline.json. Save the project from Paperwing Studio first.');
  }
  const timeline = JSON.parse(fs.readFileSync(timelinePath, 'utf8'));
  const locale = opts.locale || timeline.activeLocale || timeline.primaryLanguage || 'zh';
  const musicVol = Number.isFinite(opts.musicVolume)
    ? Math.max(0, Math.min(1, opts.musicVolume))
    : Number(timeline.musicVolume ?? 0.25);

  const localeTimeline = timeline.locales?.[locale] || timeline.locales?.[timeline.activeLocale] || null;
  const scenes = localeTimeline?.scenes || timeline.scenes || [];
  if (scenes.length === 0) {
    throw new Error('Timeline has no scenes to render.');
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'paperwing-rebuild-'));
  try {
    const renderedSegments = [];

    for (let i = 0; i < scenes.length; i++) {
      const seg = scenes[i];
      const dur = Math.max(2, Number(seg.durationSec) || 6);
      const outSeg = path.join(tmpDir, \`seg_\${String(i + 1).padStart(2, '0')}.mp4\`);
      const clipPath = resolveFile(seg.videoClipPath);
      const keyframePath = resolveFile(seg.keyframePath);
      const voPath = resolveFile(seg.voiceoverPath);

      const args = [];
      if (clipPath) {
        // Loop or trim clip cleanly to match exact target shot duration
        args.push('-stream_loop', '-1', '-i', clipPath);
      } else if (keyframePath) {
        args.push('-loop', '1', '-i', keyframePath);
      } else {
        args.push('-f', 'lavfi', '-i', \`color=c=0xFAF8F3:s=1280x720:r=30:d=\${dur}\`);
      }

      if (voPath) {
        args.push('-i', voPath);
      } else {
        args.push('-f', 'lavfi', '-i', \`anullsrc=channel_layout=stereo:sample_rate=48000\`);
      }

      const vf = 'scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720,fps=30,format=yuv420p';
      args.push(
        '-t', String(dur),
        '-map', '0:v:0',
        '-map', '1:a:0',
        '-vf', vf,
        '-af', \`apad=whole_dur=\${dur},aresample=48000\`,
        '-c:v', 'libx264',
        '-preset', 'veryfast',
        '-crf', '18',
        '-c:a', 'aac',
        '-b:a', '192k',
        '-ar', '48000',
        '-ac', '2',
        outSeg
      );

      runFfmpeg(args, \`scene \${i + 1}\`);
      renderedSegments.push(outSeg);
    }

    const concatListPath = path.join(tmpDir, 'concat.txt');
    fs.writeFileSync(
      concatListPath,
      renderedSegments.map((p) => \`file '\${p.replace(/'/g, "'\\\\''")}'\`).join('\\n') + '\\n',
      'utf8'
    );

    const stitchedPath = path.join(tmpDir, 'stitched.mp4');
    runFfmpeg(
      ['-f', 'concat', '-safe', '0', '-i', concatListPath, '-c', 'copy', stitchedPath],
      'scene concat'
    );

    // Optional background acoustic music mix
    const musicCandidate =
      resolveFile(timeline.music?.cues?.['heroic-warm']) ||
      resolveFile(timeline.music?.master) ||
      resolveFile(timeline.music?.cues?.['joyful-finale']) ||
      resolveFile(timeline.music?.cues?.['somber-tense']);

    const mixedPath = path.join(tmpDir, 'mixed.mp4');
    if (musicCandidate && musicVol > 0.01) {
      const duckedVol = (musicVol * 0.45).toFixed(3);
      runFfmpeg(
        [
          '-i', stitchedPath,
          '-stream_loop', '-1', '-i', musicCandidate,
          '-filter_complex',
          \`[1:a]volume=\${duckedVol},aresample=48000[bg];[0:a][bg]amix=inputs=2:duration=first:dropout_transition=2:normalize=0[aout]\`,
          '-map', '0:v:0',
          '-map', '[aout]',
          '-c:v', 'copy',
          '-c:a', 'aac',
          '-b:a', '192k',
          '-ar', '48000',
          '-ac', '2',
          '-shortest',
          mixedPath,
        ],
        'music mix'
      );
    } else {
      fs.copyFileSync(stitchedPath, mixedPath);
    }

    const outPath = opts.output
      ? path.resolve(process.cwd(), opts.output)
      : path.join(ROOT, '06_renders', \`rebuilt_\${locale}.mp4\`);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });

    const srtPath =
      resolveFile(\`05_subtitles/captions_\${locale}.srt\`) ||
      resolveFile('05_subtitles/captions_bilingual.srt');

    if (opts.subtitles === 'mux' && srtPath) {
      runFfmpeg(
        [
          '-i', mixedPath,
          '-i', srtPath,
          '-c:v', 'copy',
          '-c:a', 'copy',
          '-c:s', 'mov_text',
          '-metadata:s:s:0', \`language=\${locale === 'zh' ? 'zho' : 'eng'}\`,
          '-movflags', '+faststart',
          outPath,
        ],
        'subtitle mux'
      );
    } else {
      runFfmpeg(
        ['-i', mixedPath, '-c', 'copy', '-movflags', '+faststart', outPath],
        'final faststart'
      );
    }

    console.log(\`Rebuilt film saved to: \${outPath}\`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main();
`;
}

function buildRebuildScriptSh(): string {
  return `#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "\${BASH_SOURCE[0]}")" && pwd)"
exec node "\${SCRIPT_DIR}/rebuild_film.mjs" "$@"
`;
}

export interface StudioArchiveSummary {
  series: string;
  project: string;
  archiveKey: string;
  publicBaseUrl: string;
  title: string;
  nativeTitle: string;
  subtitle: string;
  language: StoryLanguage;
  activeAudioLocale: StoryLanguage;
  availableLocales: StoryLanguage[];
  sceneCount: number;
  keyframesReady: number;
  videosReady: number;
  voicesReady: number;
  characterCount: number;
  characterSheetsReady: number;
  coverImage?: string;
  renders: Array<{ file: string; url: string; format: 'mp4' | 'webm' }>;
  locked: boolean;
  historyCount: number;
  updatedAt: number;
}

export interface ArchiveHistoryTake {
  historyRelPath: string;
  activeRelPath: string;
  version: string;
  fileName: string;
  department: string;
  sizeBytes: number;
  savedAt: number;
  url: string;
  mediaKind: 'image' | 'video' | 'audio' | 'text';
}

export interface CastLibraryEntry {
  archiveKey: string;
  series: string;
  project: string;
  title: string;
  nativeTitle: string;
  coverImage?: string;
  styleProfile: StyleProfile;
  characters: Array<{
    id: string;
    name: string;
    role: string;
    description: string;
    referenceSheetImage?: string;
  }>;
  updatedAt: number;
}

function collectAllLocaleBundles(project: StoryProject): Record<StoryLanguage, LocaleAudioBundle> {
  const activeLocale: StoryLanguage =
    project.activeAudioLocale === 'en' || project.activeAudioLocale === 'zh'
      ? project.activeAudioLocale
      : project.language;

  const result: Partial<Record<StoryLanguage, LocaleAudioBundle>> = {};

  // Carry over non-active bundles first
  if (project.audioLocales) {
    for (const loc of ['zh', 'en'] as StoryLanguage[]) {
      const existing = project.audioLocales[loc];
      if (existing) {
        result[loc] = existing;
      }
    }
  }

  // Always refresh active locale from top-level project & scenes so edits are authoritative
  const activeScenes: Record<string, LocaleSceneAudio> = {};
  for (const scene of project.scenes) {
    activeScenes[scene.id] = {
      narrationText: scene.narrationText,
      translationText: scene.translationText,
      narrationAudio: scene.narrationAudio,
      narrationDurationSec: scene.narrationDurationSec,
      recordedNarrationText: scene.recordedNarrationText,
      recordedPronunciationGuide: scene.recordedPronunciationGuide,
      oneTakeTrackId: scene.oneTakeTrackId,
      oneTakeStartSec: scene.oneTakeStartSec,
      oneTakeEndSec: scene.oneTakeEndSec,
      pauseAfterSec: scene.pauseAfterSec,
      pronunciationNotes: scene.pronunciationNotes,
    };
  }
  result[activeLocale] = {
    language: activeLocale,
    voiceName: project.voiceName,
    pronunciationGuide: project.pronunciationGuide,
    masterNarrationTracks: project.masterNarrationTracks
      ? { ...project.masterNarrationTracks }
      : undefined,
    scenes: activeScenes,
    updatedAt: Date.now(),
  };

  return result as Record<StoryLanguage, LocaleAudioBundle>;
}

export async function saveProjectArchive(params: {
  series: string;
  projectSlug: string;
  project: StoryProject;
}): Promise<{
  series: string;
  project: string;
  archiveKey: string;
  publicBaseUrl: string;
  writtenFiles: number;
  syncedAt: number;
}> {
  const { series, project: projectSlug, dir: archiveDir, publicBaseUrl } = resolveArchiveDir(
    params.series,
    params.projectSlug
  );
  await assertArchiveUnlocked(archiveDir, `${series}/${projectSlug}`);

  const proj = params.project;
  const activeLocale: StoryLanguage =
    proj.activeAudioLocale === 'en' || proj.activeAudioLocale === 'zh'
      ? proj.activeAudioLocale
      : proj.language;

  // Create department directories
  for (const sub of [
    '01_story/scripts',
    '02_lookdev/characters',
    '03_scenes',
    '04_audio/narration',
    '04_audio/music',
    '05_subtitles',
    '06_renders',
    'scripts',
  ]) {
    await fs.mkdir(resolveSafeChild(archiveDir, sub), { recursive: true });
  }

  let writtenFiles = 0;
  const writeJson = async (rel: string, data: unknown) => {
    const full = resolveSafeChild(archiveDir, rel);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, JSON.stringify(data, null, 2) + '\n', 'utf8');
    writtenFiles++;
  };
  const writeText = async (rel: string, text: string, versionHistory = false) => {
    const full = resolveSafeChild(archiveDir, rel);
    await fs.mkdir(path.dirname(full), { recursive: true });
    if (versionHistory) {
      const check = await archiveExistingFileIfChanged({
        targetPath: full,
        incomingBuffer: Buffer.from(text, 'utf8'),
      });
      if (check.unchanged) return;
    }
    await fs.writeFile(full, text, 'utf8');
    writtenFiles++;
  };

  // --- Stage 01: Story Manuscript, Pronunciation Guide, Grounding Trace ---
  await writeText('01_story/manuscript.txt', (proj.sourceText || '').trim() + '\n', true);
  await writeText('01_story/pronunciation_guide.txt', (proj.pronunciationGuide || '').trim() + '\n');
  if (proj.groundingTrace || (proj.groundingSources && proj.groundingSources.length > 0)) {
    await writeJson('01_story/grounding_trace.json', {
      useSearchGrounding: Boolean(proj.useSearchGrounding),
      sources: proj.groundingSources ?? [],
      trace: proj.groundingTrace ?? null,
    });
  }

  // --- Stage 02: Lookdev, Style Bible, Cover & Per-Character Turnaround Kits ---
  const coverSaved = await persistMediaAsset({
    value: proj.coverImage,
    archiveDir,
    relBaseWithoutExt: '02_lookdev/cover',
    preferredExts: ['.jpg', '.png', '.webp'],
    defaultExt: '.jpg',
  });
  if (coverSaved.written) writtenFiles++;

  const masterSheetSaved = await persistMediaAsset({
    value: proj.referenceSheetImage,
    archiveDir,
    relBaseWithoutExt: '02_lookdev/master_reference_sheet',
    preferredExts: ['.png', '.jpg', '.webp'],
    defaultExt: '.png',
  });
  if (masterSheetSaved.written) writtenFiles++;

  await writeJson('02_lookdev/style_bible.json', proj.styleProfile);
  await writeText('02_lookdev/art_direction.md', buildArtDirectionMarkdown(proj));

  const manifestCharacters: Array<{
    id: string;
    name: string;
    role: string;
    description: string;
    folder: string;
    referenceSheetPath?: string;
    referenceSheetStatus: string;
  }> = [];

  for (const ch of proj.characters || []) {
    const safeCharId = sanitizeSlug(ch.id, 'character');
    const charFolder = `02_lookdev/characters/${safeCharId}`;
    const sheetSaved = await persistMediaAsset({
      value: ch.referenceSheetImage,
      archiveDir,
      relBaseWithoutExt: `${charFolder}/reference_sheet`,
      preferredExts: ['.png', '.jpg', '.webp'],
      defaultExt: '.png',
    });
    if (sheetSaved.written) writtenFiles++;

    const charRecord = {
      id: ch.id,
      name: ch.name,
      role: ch.role,
      description: ch.description,
      referenceSheetPath: sheetSaved.relPath,
      referenceSheetStatus: sheetSaved.relPath ? 'ready' : ch.referenceSheetStatus,
    };
    await writeJson(`${charFolder}/character.json`, charRecord);
    manifestCharacters.push({
      ...charRecord,
      folder: charFolder,
    });
  }

  // --- Stage 01 & 05: Multi-Locale Audio Bundles & Continuous One-Take Masters ---
  const localeBundles = collectAllLocaleBundles(proj);
  const availableLocales = Object.keys(localeBundles) as StoryLanguage[];

  const manifestLocales: Record<
    string,
    {
      language: StoryLanguage;
      voiceName: string;
      pronunciationGuide?: string;
      masterTracks: Record<string, string>;
      scriptPath: string;
      timingMapPath: string;
      updatedAt: number;
    }
  > = {};

  for (const loc of availableLocales) {
    const bundle = localeBundles[loc];
    const masterTrackPaths: Record<string, string> = {};

    if (bundle.masterNarrationTracks) {
      for (const [trackId, dataOrUrl] of Object.entries(bundle.masterNarrationTracks)) {
        const safeTrack = sanitizeSlug(trackId, 'master');
        const savedTrack = await persistMediaAsset({
          value: dataOrUrl,
          archiveDir,
          relBaseWithoutExt: `04_audio/narration/${loc}/one_take_${safeTrack}`,
          preferredExts: ['.wav', '.mp3', '.ogg'],
          defaultExt: '.wav',
        });
        if (savedTrack.written) writtenFiles++;
        if (savedTrack.relPath) {
          masterTrackPaths[trackId] = savedTrack.relPath;
        }
      }
    }

    const scriptPath = `01_story/scripts/${loc}.json`;
    const timingMapPath = `04_audio/narration/${loc}/timing_map.json`;

    await writeJson(scriptPath, {
      language: loc,
      voiceName: bundle.voiceName,
      pronunciationGuide: bundle.pronunciationGuide || '',
      scenes: proj.scenes.map((scene, idx) => {
        const ls = bundle.scenes?.[scene.id];
        return {
          sceneId: scene.id,
          index: idx + 1,
          title: scene.title,
          narrationText: ls?.narrationText ?? (loc === activeLocale ? scene.narrationText : scene.translationText),
          translationText: ls?.translationText ?? (loc === activeLocale ? scene.translationText : scene.narrationText),
          pronunciationNotes: ls?.pronunciationNotes || '',
        };
      }),
    });

    await writeJson(timingMapPath, {
      language: loc,
      voiceName: bundle.voiceName,
      masterTracks: masterTrackPaths,
      spans: proj.scenes.map((scene, idx) => {
        const ls = bundle.scenes?.[scene.id];
        return {
          sceneId: scene.id,
          index: idx + 1,
          oneTakeTrackId: ls?.oneTakeTrackId ?? null,
          oneTakeStartSec: ls?.oneTakeStartSec ?? null,
          oneTakeEndSec: ls?.oneTakeEndSec ?? null,
          pauseAfterSec: ls?.pauseAfterSec ?? null,
          narrationDurationSec: ls?.narrationDurationSec ?? null,
        };
      }),
    });

    manifestLocales[loc] = {
      language: loc,
      voiceName: bundle.voiceName,
      pronunciationGuide: bundle.pronunciationGuide,
      masterTracks: masterTrackPaths,
      scriptPath,
      timingMapPath,
      updatedAt: bundle.updatedAt,
    };
  }

  // --- Stage 03 & 04: Per-Scene Self-Contained Shot Folders ---
  const manifestScenes: Array<{
    id: string;
    index: number;
    title: string;
    folder: string;
    keyframePath?: string;
    videoClipPath?: string;
    voiceoverPaths: Record<string, string>;
    durationSec: number;
    narrationDurationSec?: number;
    videoDurationSec?: number;
    motionMode: StoryScene['motionMode'];
    backgroundTone: StoryScene['backgroundTone'];
    musicMood: SceneMusicMood;
    characterIds: string[];
    referenceMode: StoryScene['referenceMode'];
  }> = [];

  const storyboardExport: Array<Record<string, unknown>> = [];

  for (let idx = 0; idx < proj.scenes.length; idx++) {
    const scene = proj.scenes[idx];
    const folderName = sceneFolderSlug(scene, idx);
    const sceneFolder = `03_scenes/${folderName}`;

    const keyframeSaved = await persistMediaAsset({
      value: scene.keyframeImage,
      archiveDir,
      relBaseWithoutExt: `${sceneFolder}/keyframe`,
      preferredExts: ['.png', '.jpg', '.webp'],
      defaultExt: '.png',
    });
    if (keyframeSaved.written) writtenFiles++;

    const clipSaved = await persistMediaAsset({
      value: scene.videoClipUrl,
      archiveDir,
      relBaseWithoutExt: `${sceneFolder}/clip`,
      preferredExts: ['.mp4', '.webm'],
      defaultExt: '.mp4',
    });
    if (clipSaved.written) writtenFiles++;

    const voiceoverPaths: Record<string, string> = {};
    const localeSceneMeta: Record<string, Omit<LocaleSceneAudio, 'narrationAudio'> & { voiceoverPath?: string }> = {};

    for (const loc of availableLocales) {
      const ls = localeBundles[loc]?.scenes?.[scene.id];
      const voSaved = await persistMediaAsset({
        value: ls?.narrationAudio,
        archiveDir,
        relBaseWithoutExt: `${sceneFolder}/vo_${loc}`,
        preferredExts: ['.wav', '.mp3', '.ogg'],
        defaultExt: '.wav',
      });
      if (voSaved.written) writtenFiles++;
      if (voSaved.relPath) {
        voiceoverPaths[loc] = voSaved.relPath;
      }
      if (ls) {
        const { narrationAudio: _omitAudio, ...restMeta } = ls;
        localeSceneMeta[loc] = {
          ...restMeta,
          voiceoverPath: voSaved.relPath,
        };
      }
    }

    const sceneRecord = {
      id: scene.id,
      index: idx + 1,
      title: scene.title,
      narrationText: scene.narrationText,
      translationText: scene.translationText,
      visualPrompt: scene.visualPrompt,
      motionPrompt: scene.motionPrompt,
      backgroundTone: scene.backgroundTone,
      musicMood: scene.musicMood || 'heroic-warm',
      characterIds: scene.characterIds || [],
      referenceMode: scene.referenceMode || 'auto',
      lastResolvedReferenceMode: scene.lastResolvedReferenceMode,
      durationSec: scene.durationSec,
      motionMode: scene.motionMode,
      keyframePath: keyframeSaved.relPath,
      keyframeStatus: keyframeSaved.relPath ? 'ready' : scene.keyframeStatus,
      videoClipPath: clipSaved.relPath,
      videoDurationSec: scene.videoDurationSec,
      videoRenderedNarrationText: scene.videoRenderedNarrationText,
      videoInteractionId: scene.videoInteractionId,
      videoStatus: clipSaved.relPath ? 'ready' : scene.videoStatus,
      voiceoverPaths,
      narrationDurationSec: scene.narrationDurationSec,
      recordedNarrationText: scene.recordedNarrationText,
      recordedPronunciationGuide: scene.recordedPronunciationGuide,
      oneTakeTrackId: scene.oneTakeTrackId,
      oneTakeStartSec: scene.oneTakeStartSec,
      oneTakeEndSec: scene.oneTakeEndSec,
      pauseAfterSec: scene.pauseAfterSec,
      pronunciationNotes: scene.pronunciationNotes,
      locales: localeSceneMeta,
    };

    await writeJson(`${sceneFolder}/scene.json`, sceneRecord);
    await writeText(`${sceneFolder}/prompts.txt`, buildScenePromptsTxt(scene, idx));

    manifestScenes.push({
      id: scene.id,
      index: idx + 1,
      title: scene.title,
      folder: sceneFolder,
      keyframePath: keyframeSaved.relPath,
      videoClipPath: clipSaved.relPath,
      voiceoverPaths,
      durationSec: scene.durationSec,
      narrationDurationSec: scene.narrationDurationSec,
      videoDurationSec: scene.videoDurationSec,
      motionMode: scene.motionMode,
      backgroundTone: scene.backgroundTone,
      musicMood: scene.musicMood || 'heroic-warm',
      characterIds: scene.characterIds || [],
      referenceMode: scene.referenceMode || 'auto',
    });

    storyboardExport.push({
      id: scene.id,
      index: idx + 1,
      title: scene.title,
      folder: sceneFolder,
      backgroundTone: scene.backgroundTone,
      musicMood: scene.musicMood || 'heroic-warm',
      characterIds: scene.characterIds || [],
      referenceMode: scene.referenceMode || 'auto',
      durationSec: scene.durationSec,
      narrationText: scene.narrationText,
      translationText: scene.translationText,
      visualPrompt: scene.visualPrompt,
      motionPrompt: scene.motionPrompt,
    });
  }

  // Safely prune unreferenced empty placeholder scene folders (only if they have zero media files and no _history/)
  try {
    const activeSceneFolderNames = new Set(
      manifestScenes.map((ms) => path.basename(ms.folder))
    );
    const scenesRoot = resolveSafeChild(archiveDir, '03_scenes');
    const existingSceneDirs = await fs.readdir(scenesRoot, { withFileTypes: true });
    for (const dirEntry of existingSceneDirs) {
      if (!dirEntry.isDirectory() || activeSceneFolderNames.has(dirEntry.name)) continue;
      const candidateDir = resolveSafeChild(scenesRoot, dirEntry.name);
      const children = await fs.readdir(candidateDir, { withFileTypes: true }).catch(() => []);
      const hasMediaOrHistory = children.some((child) => {
        if (child.name === HISTORY_DIR_NAME) return true;
        if (child.isFile()) {
          return ALLOWED_BINARY_EXTS.has(path.extname(child.name).toLowerCase());
        }
        return false;
      });
      if (!hasMediaOrHistory) {
        await fs.rm(candidateDir, { recursive: true, force: true }).catch(() => {});
      }
    }
  } catch {
    // Non-fatal cleanup
  }

  await writeJson('01_story/storyboard.json', {
    title: proj.title,
    nativeTitle: proj.nativeTitle,
    language: proj.language,
    activeAudioLocale: activeLocale,
    scenes: storyboardExport,
  });

  // --- Stage 05: Acoustic Music Cues ---
  const musicMasterSaved = await persistMediaAsset({
    value: proj.musicAudio,
    archiveDir,
    relBaseWithoutExt: '04_audio/music/master',
    preferredExts: ['.mp3', '.wav', '.ogg'],
    defaultExt: '.mp3',
  });
  if (musicMasterSaved.written) writtenFiles++;

  const musicCuePaths: Partial<Record<SceneMusicMood, string>> = {};
  const musicCuesJson: Record<string, { prompt: string; path?: string; status: string }> = {};

  for (const mood of MUSIC_MOODS) {
    const cue = proj.musicCues?.[mood];
    const savedCue = await persistMediaAsset({
      value: cue?.audio,
      archiveDir,
      relBaseWithoutExt: `04_audio/music/${mood}`,
      preferredExts: ['.mp3', '.wav', '.ogg'],
      defaultExt: '.mp3',
    });
    if (savedCue.written) writtenFiles++;
    if (savedCue.relPath) {
      musicCuePaths[mood] = savedCue.relPath;
    }
    if (cue) {
      musicCuesJson[mood] = {
        prompt: cue.prompt,
        path: savedCue.relPath,
        status: savedCue.relPath ? 'ready' : cue.status,
      };
    }
  }

  await writeJson('04_audio/music/cues.json', {
    musicPrompt: proj.musicPrompt,
    musicVolume: proj.musicVolume,
    masterPath: musicMasterSaved.relPath,
    cues: musicCuesJson,
  });

  // --- Stage 05: Editorial Timeline + SubRip Subtitles (.srt) ---
  const buildTimelineForLocale = (loc: StoryLanguage) => {
    const bundle = localeBundles[loc];
    let cursor = proj.scenes.length > 0 ? TITLE_CARD_DURATION_SEC : 0;
    const entries = proj.scenes.map((scene, idx) => {
      const mScene = manifestScenes[idx];
      const ls = bundle?.scenes?.[scene.id];
      const virtualScene: StoryScene = ls
        ? {
            ...scene,
            narrationDurationSec: ls.narrationDurationSec,
            oneTakeTrackId: ls.oneTakeTrackId,
            oneTakeStartSec: ls.oneTakeStartSec,
            oneTakeEndSec: ls.oneTakeEndSec,
          }
        : scene;
      const dur = computeSceneDurationSec(
        virtualScene,
        idx === proj.scenes.length - 1,
        bundle?.masterNarrationTracks
      );
      const startSec = Math.round(cursor * 100) / 100;
      cursor += dur;
      const endSec = Math.round(cursor * 100) / 100;
      return {
        sceneId: scene.id,
        index: idx + 1,
        title: scene.title,
        folder: mScene.folder,
        startSec,
        endSec,
        durationSec: dur,
        keyframePath: mScene.keyframePath,
        videoClipPath: mScene.videoClipPath,
        motionMode: scene.motionMode,
        voiceoverPath: mScene.voiceoverPaths[loc] || null,
        oneTakeTrackPath:
          ls?.oneTakeTrackId && manifestLocales[loc]?.masterTracks?.[ls.oneTakeTrackId]
            ? manifestLocales[loc].masterTracks[ls.oneTakeTrackId]
            : null,
        oneTakeStartSec: ls?.oneTakeStartSec ?? null,
        oneTakeEndSec: ls?.oneTakeEndSec ?? null,
        musicMood: scene.musicMood || 'heroic-warm',
        narrationText: ls?.narrationText ?? scene.narrationText,
        translationText: ls?.translationText ?? scene.translationText,
      };
    });
    return {
      titleCardDurationSec: proj.scenes.length > 0 ? TITLE_CARD_DURATION_SEC : 0,
      crossfadeSec: CROSSFADE_DURATION_SEC,
      endCardStartSec: Math.round(cursor * 100) / 100,
      endCardDurationSec: END_CARD_DURATION_SEC,
      totalDurationSec: Math.round((cursor + END_CARD_DURATION_SEC) * 100) / 100,
      scenes: entries,
    };
  };

  const timelineByLocale: Record<string, ReturnType<typeof buildTimelineForLocale>> = {};
  for (const loc of availableLocales) {
    timelineByLocale[loc] = buildTimelineForLocale(loc);
  }
  const activeTimeline = timelineByLocale[activeLocale];

  // Generate zh, en, and bilingual SRT files
  const zhSrtEntries = activeTimeline.scenes.map((s) => {
    const zhLine =
      activeLocale === 'zh'
        ? s.narrationText
        : localeBundles.zh?.scenes?.[s.sceneId]?.narrationText || s.translationText;
    return { startSec: s.startSec, endSec: s.endSec, lines: [zhLine || ''] };
  });
  const enSrtEntries = activeTimeline.scenes.map((s) => {
    const enLine =
      activeLocale === 'en'
        ? s.narrationText
        : localeBundles.en?.scenes?.[s.sceneId]?.narrationText || s.translationText;
    return { startSec: s.startSec, endSec: s.endSec, lines: [enLine || ''] };
  });
  const bilingualSrtEntries = activeTimeline.scenes.map((s) => ({
    startSec: s.startSec,
    endSec: s.endSec,
    lines: [s.narrationText || '', s.translationText || ''].filter(
      (line, i, arr) => Boolean(line) && arr.indexOf(line) === i
    ),
  }));

  await writeText('05_subtitles/captions_zh.srt', buildSrtContent(zhSrtEntries));
  await writeText('05_subtitles/captions_en.srt', buildSrtContent(enSrtEntries));
  await writeText('05_subtitles/captions_bilingual.srt', buildSrtContent(bilingualSrtEntries));

  await writeJson('06_renders/timeline.json', {
    schemaVersion: 1,
    projectTitle: proj.title,
    nativeTitle: proj.nativeTitle,
    primaryLanguage: proj.language,
    activeLocale,
    musicVolume: proj.musicVolume,
    captionMode: proj.captionMode,
    music: {
      master: musicMasterSaved.relPath || null,
      cues: musicCuePaths,
    },
    scenes: activeTimeline.scenes,
    locales: timelineByLocale,
    generatedAt: new Date().toISOString(),
  });

  // --- Offline FFmpeg Assembly Scripts ---
  await writeText('scripts/rebuild_film.mjs', buildRebuildScriptMjs());
  const shPath = resolveSafeChild(archiveDir, 'scripts/rebuild_film.sh');
  await fs.writeFile(shPath, buildRebuildScriptSh(), 'utf8');
  await fs.chmod(shPath, 0o755).catch(() => {});
  writtenFiles++;

  // --- Discover existing renders in 06_renders/ ---
  const renders: Array<{ file: string; path: string; format: 'mp4' | 'webm' }> = [];
  const rendersDir = resolveSafeChild(archiveDir, '06_renders');
  try {
    const renderFiles = await fs.readdir(rendersDir);
    for (const f of renderFiles.sort()) {
      if (f.endsWith('.mp4') || f.endsWith('.webm')) {
        renders.push({
          file: f,
          path: `06_renders/${f}`,
          format: f.endsWith('.mp4') ? 'mp4' : 'webm',
        });
      }
    }
  } catch {
    // Ignore
  }

  // --- Root Production Manifest & README ---
  const syncedAt = Date.now();
  await writeJson('project_manifest.json', {
    schemaVersion: 1,
    studio: 'Paperwing Studio',
    archiveRef: {
      series,
      project: projectSlug,
      autoSave: false,
      locked: false,
      lastSyncedAt: syncedAt,
    },
    project: {
      id: proj.id,
      slug: proj.slug,
      title: proj.title,
      nativeTitle: proj.nativeTitle,
      subtitle: proj.subtitle,
      language: proj.language,
      activeAudioLocale: activeLocale,
      isPilot: proj.isPilot,
      voiceName: proj.voiceName,
      imageQuality: proj.imageQuality,
      videoClipDuration: proj.videoClipDuration,
      musicPrompt: proj.musicPrompt,
      musicVolume: proj.musicVolume,
      captionMode: proj.captionMode,
      useSearchGrounding: Boolean(proj.useSearchGrounding),
      castLocked: Boolean(proj.castLocked),
      castSourceArchive: proj.castSourceArchive || undefined,
      updatedAt: syncedAt,
    },
    departments: {
      story: {
        manuscriptPath: '01_story/manuscript.txt',
        pronunciationGuidePath: '01_story/pronunciation_guide.txt',
        storyboardPath: '01_story/storyboard.json',
        groundingTracePath:
          proj.groundingTrace || (proj.groundingSources && proj.groundingSources.length > 0)
            ? '01_story/grounding_trace.json'
            : undefined,
      },
      lookdev: {
        styleBiblePath: '02_lookdev/style_bible.json',
        artDirectionPath: '02_lookdev/art_direction.md',
        coverPath: coverSaved.relPath,
        masterReferenceSheetPath: masterSheetSaved.relPath,
        characters: manifestCharacters,
      },
      scenes: manifestScenes,
      audio: {
        locales: manifestLocales,
        musicCuesPath: '04_audio/music/cues.json',
        musicMasterPath: musicMasterSaved.relPath,
        musicCuePaths,
      },
      subtitles: {
        zh: '05_subtitles/captions_zh.srt',
        en: '05_subtitles/captions_en.srt',
        bilingual: '05_subtitles/captions_bilingual.srt',
      },
      renders: {
        timelinePath: '06_renders/timeline.json',
        files: renders,
      },
      scripts: {
        rebuildSh: 'scripts/rebuild_film.sh',
        rebuildMjs: 'scripts/rebuild_film.mjs',
      },
    },
  });

  await writeText(
    'README.md',
    buildArchiveReadme({
      project: proj,
      series,
      projectSlug,
      locales: availableLocales,
    })
  );

  return {
    series,
    project: projectSlug,
    archiveKey: `${series}/${projectSlug}`,
    publicBaseUrl,
    writtenFiles,
    syncedAt,
  };
}

export async function loadProjectArchive(
  seriesRaw: string,
  projectRaw: string
): Promise<StoryProject> {
  const { series, project: projectSlug, dir: archiveDir, publicBaseUrl } = resolveArchiveDir(
    seriesRaw,
    projectRaw
  );
  const manifestPath = resolveSafeChild(archiveDir, 'project_manifest.json');
  if (!(await fileExists(manifestPath))) {
    throw new Error(`Studio archive "${series}/${projectSlug}" was not found.`);
  }

  const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  const projMeta = manifest.project || {};
  const deps = manifest.departments || {};

  // Always read live editable text files directly from disk so external edits are picked up immediately
  let sourceText = '';
  const manuscriptPath = resolveSafeChild(archiveDir, deps.story?.manuscriptPath || '01_story/manuscript.txt');
  if (await fileExists(manuscriptPath)) {
    sourceText = (await fs.readFile(manuscriptPath, 'utf8')).trim();
  }

  let pronunciationGuide = '';
  const guidePath = resolveSafeChild(
    archiveDir,
    deps.story?.pronunciationGuidePath || '01_story/pronunciation_guide.txt'
  );
  if (await fileExists(guidePath)) {
    pronunciationGuide = (await fs.readFile(guidePath, 'utf8')).trim();
  }

  let groundingSources = [];
  let groundingTrace = undefined;
  const groundingPath = resolveSafeChild(archiveDir, '01_story/grounding_trace.json');
  if (await fileExists(groundingPath)) {
    try {
      const g = JSON.parse(await fs.readFile(groundingPath, 'utf8'));
      groundingSources = Array.isArray(g.sources) ? g.sources : [];
      groundingTrace = g.trace || undefined;
    } catch {
      // Ignore malformed optional grounding file
    }
  }

  // Stage 02 Lookdev & Characters
  const styleBiblePath = resolveSafeChild(archiveDir, deps.lookdev?.styleBiblePath || '02_lookdev/style_bible.json');
  const styleProfile: StyleProfile = JSON.parse(await fs.readFile(styleBiblePath, 'utf8'));

  const coverRel =
    deps.lookdev?.coverPath ||
    (await findFirstExistingAsset(archiveDir, '02_lookdev/cover', ['.jpg', '.png', '.webp']));
  const coverImage = coverRel ? (await getCacheBustedUrl(publicBaseUrl, archiveDir, coverRel)) || '' : '';

  const masterRefRel =
    deps.lookdev?.masterReferenceSheetPath ||
    (await findFirstExistingAsset(archiveDir, '02_lookdev/master_reference_sheet', ['.png', '.jpg', '.webp']));
  const referenceSheetImage = masterRefRel
    ? await getCacheBustedUrl(publicBaseUrl, archiveDir, masterRefRel)
    : undefined;

  const characters: CharacterProfile[] = [];
  for (const chEntry of deps.lookdev?.characters || []) {
    const chFolder = chEntry.folder || `02_lookdev/characters/${sanitizeSlug(chEntry.id, 'character')}`;
    let chData = chEntry;
    const chJsonPath = resolveSafeChild(archiveDir, `${chFolder}/character.json`);
    if (await fileExists(chJsonPath)) {
      try {
        chData = { ...chEntry, ...JSON.parse(await fs.readFile(chJsonPath, 'utf8')) };
      } catch {
        // Keep manifest entry
      }
    }
    const sheetRel =
      chData.referenceSheetPath ||
      (await findFirstExistingAsset(archiveDir, `${chFolder}/reference_sheet`, ['.png', '.jpg', '.webp']));
    const sheetUrl = sheetRel ? await getCacheBustedUrl(publicBaseUrl, archiveDir, sheetRel) : undefined;
    characters.push({
      id: chData.id,
      name: chData.name,
      role: chData.role,
      description: chData.description,
      referenceSheetImage: sheetUrl,
      referenceSheetStatus: sheetUrl ? 'ready' : 'idle',
    });
  }

  // Stage 04 Audio Locales & Master One-Take Tracks
  const activeLocale: StoryLanguage =
    projMeta.activeAudioLocale === 'en' || projMeta.activeAudioLocale === 'zh'
      ? projMeta.activeAudioLocale
      : projMeta.language === 'zh'
        ? 'zh'
        : 'en';

  const audioLocales: Partial<Record<StoryLanguage, LocaleAudioBundle>> = {};
  const manifestLocales = deps.audio?.locales || {};
  const localeKeys = Object.keys(manifestLocales).filter(
    (k): k is StoryLanguage => k === 'en' || k === 'zh'
  );
  if (!localeKeys.includes(activeLocale)) {
    localeKeys.push(activeLocale);
  }

  for (const loc of localeKeys) {
    const locMeta = manifestLocales[loc] || {};
    const masterTracks: Record<string, string> = {};
    for (const [trackId, rel] of Object.entries(locMeta.masterTracks || {})) {
      if (typeof rel === 'string') {
        const url = await getCacheBustedUrl(publicBaseUrl, archiveDir, rel);
        if (url) masterTracks[trackId] = url;
      }
    }
    audioLocales[loc] = {
      language: loc,
      voiceName: locMeta.voiceName || projMeta.voiceName || 'Kore',
      pronunciationGuide: locMeta.pronunciationGuide ?? (loc === activeLocale ? pronunciationGuide : ''),
      masterNarrationTracks: Object.keys(masterTracks).length > 0 ? masterTracks : undefined,
      scenes: {},
      updatedAt: locMeta.updatedAt || Date.now(),
    };
  }

  // Stage 03 & 04 Scenes
  const scenes: StoryScene[] = [];
  for (let i = 0; i < (deps.scenes || []).length; i++) {
    const sEntry = deps.scenes[i];
    const folder = sEntry.folder;
    let sceneJson = sEntry;
    const sceneJsonPath = resolveSafeChild(archiveDir, `${folder}/scene.json`);
    if (await fileExists(sceneJsonPath)) {
      try {
        sceneJson = { ...sEntry, ...JSON.parse(await fs.readFile(sceneJsonPath, 'utf8')) };
      } catch {
        // Fallback to manifest entry
      }
    }

    const keyframeRel =
      (await findFirstExistingAsset(archiveDir, `${folder}/keyframe`, ['.png', '.jpg', '.webp'])) ||
      sceneJson.keyframePath;
    const keyframeUrl = keyframeRel
      ? await getCacheBustedUrl(publicBaseUrl, archiveDir, keyframeRel)
      : undefined;

    const clipRel =
      (await findFirstExistingAsset(archiveDir, `${folder}/clip`, ['.mp4', '.webm'])) ||
      sceneJson.videoClipPath;
    const clipUrl = clipRel ? await getCacheBustedUrl(publicBaseUrl, archiveDir, clipRel) : undefined;

    // Hydrate per-locale voiceovers for this scene
    for (const loc of localeKeys) {
      const voRel =
        (await findFirstExistingAsset(archiveDir, `${folder}/vo_${loc}`, ['.wav', '.mp3', '.ogg'])) ||
        sceneJson.voiceoverPaths?.[loc];
      const voUrl = voRel ? await getCacheBustedUrl(publicBaseUrl, archiveDir, voRel) : undefined;
      const savedLocMeta = sceneJson.locales?.[loc];
      const bundle = audioLocales[loc]!;
      bundle.scenes[sceneJson.id] = {
        narrationText:
          savedLocMeta?.narrationText ??
          (loc === activeLocale ? sceneJson.narrationText : sceneJson.translationText) ??
          '',
        translationText:
          savedLocMeta?.translationText ??
          (loc === activeLocale ? sceneJson.translationText : sceneJson.narrationText) ??
          '',
        narrationAudio: voUrl,
        narrationDurationSec: savedLocMeta?.narrationDurationSec ?? (loc === activeLocale ? sceneJson.narrationDurationSec : undefined),
        recordedNarrationText: savedLocMeta?.recordedNarrationText ?? (loc === activeLocale ? sceneJson.recordedNarrationText : undefined),
        recordedPronunciationGuide:
          savedLocMeta?.recordedPronunciationGuide ??
          (loc === activeLocale ? sceneJson.recordedPronunciationGuide : undefined),
        oneTakeTrackId: savedLocMeta?.oneTakeTrackId ?? (loc === activeLocale ? sceneJson.oneTakeTrackId : undefined),
        oneTakeStartSec: savedLocMeta?.oneTakeStartSec ?? (loc === activeLocale ? sceneJson.oneTakeStartSec : undefined),
        oneTakeEndSec: savedLocMeta?.oneTakeEndSec ?? (loc === activeLocale ? sceneJson.oneTakeEndSec : undefined),
        pauseAfterSec: savedLocMeta?.pauseAfterSec ?? (loc === activeLocale ? sceneJson.pauseAfterSec : undefined),
        pronunciationNotes: savedLocMeta?.pronunciationNotes ?? (loc === activeLocale ? sceneJson.pronunciationNotes : undefined),
      };
    }

    const activeSceneAudio = audioLocales[activeLocale]?.scenes?.[sceneJson.id];
    scenes.push({
      id: sceneJson.id,
      index: i + 1,
      title: sceneJson.title,
      narrationText: activeSceneAudio?.narrationText ?? sceneJson.narrationText ?? '',
      translationText: activeSceneAudio?.translationText ?? sceneJson.translationText ?? '',
      visualPrompt: sceneJson.visualPrompt || '',
      motionPrompt: sceneJson.motionPrompt || '',
      backgroundTone: sceneJson.backgroundTone || 'daylight-paper',
      musicMood: sceneJson.musicMood || 'heroic-warm',
      characterIds: Array.isArray(sceneJson.characterIds) ? sceneJson.characterIds : [],
      referenceMode: sceneJson.referenceMode || 'auto',
      lastResolvedReferenceMode: sceneJson.lastResolvedReferenceMode,
      durationSec: Number(sceneJson.durationSec) || 6,
      keyframeImage: keyframeUrl,
      keyframeStatus: keyframeUrl ? 'ready' : 'idle',
      videoClipUrl: clipUrl,
      videoDurationSec: sceneJson.videoDurationSec,
      videoRenderedNarrationText: sceneJson.videoRenderedNarrationText,
      videoInteractionId: sceneJson.videoInteractionId,
      videoStatus: clipUrl ? 'ready' : 'idle',
      motionMode: clipUrl ? 'ai-video' : sceneJson.motionMode || 'cutout-2d',
      narrationAudio: activeSceneAudio?.narrationAudio,
      narrationDurationSec: activeSceneAudio?.narrationDurationSec,
      recordedNarrationText: activeSceneAudio?.recordedNarrationText,
      recordedPronunciationGuide: activeSceneAudio?.recordedPronunciationGuide,
      oneTakeTrackId: activeSceneAudio?.oneTakeTrackId,
      oneTakeStartSec: activeSceneAudio?.oneTakeStartSec,
      oneTakeEndSec: activeSceneAudio?.oneTakeEndSec,
      pauseAfterSec: activeSceneAudio?.pauseAfterSec,
      pronunciationNotes: activeSceneAudio?.pronunciationNotes,
      narrationStatus: activeSceneAudio?.narrationAudio ? 'ready' : 'idle',
    });
  }

  // Stage 05 Music Cues
  let musicPrompt = projMeta.musicPrompt || '';
  let musicVolume = typeof projMeta.musicVolume === 'number' ? projMeta.musicVolume : 0.28;
  const musicCues: Partial<Record<SceneMusicMood, MoodCueTrack>> = {};
  const cuesJsonPath = resolveSafeChild(archiveDir, '04_audio/music/cues.json');
  let rawCues: Record<string, { prompt?: string; path?: string }> = {};
  if (await fileExists(cuesJsonPath)) {
    try {
      const parsed = JSON.parse(await fs.readFile(cuesJsonPath, 'utf8'));
      if (parsed.musicPrompt) musicPrompt = parsed.musicPrompt;
      if (typeof parsed.musicVolume === 'number') musicVolume = parsed.musicVolume;
      rawCues = parsed.cues || {};
    } catch {
      // Keep defaults
    }
  }

  for (const mood of MUSIC_MOODS) {
    const rel =
      (await findFirstExistingAsset(archiveDir, `04_audio/music/${mood}`, ['.mp3', '.wav', '.ogg'])) ||
      rawCues[mood]?.path;
    const url = rel ? await getCacheBustedUrl(publicBaseUrl, archiveDir, rel) : undefined;
    if (rawCues[mood]?.prompt || url) {
      musicCues[mood] = {
        prompt: rawCues[mood]?.prompt || musicPrompt,
        audio: url,
        status: url ? 'ready' : 'idle',
      };
    }
  }

  const masterMusicRel =
    (await findFirstExistingAsset(archiveDir, '04_audio/music/master', ['.mp3', '.wav', '.ogg'])) ||
    deps.audio?.musicMasterPath;
  const musicAudio = masterMusicRel
    ? await getCacheBustedUrl(publicBaseUrl, archiveDir, masterMusicRel)
    : musicCues['heroic-warm']?.audio;

  const activeBundle = audioLocales[activeLocale];

  return {
    id: projMeta.id || `archive-${series}-${projectSlug}`,
    slug: projMeta.slug || projectSlug,
    title: projMeta.title || projectSlug,
    nativeTitle: projMeta.nativeTitle || projMeta.title || projectSlug,
    subtitle: projMeta.subtitle || `${series} / ${projectSlug}`,
    language: activeLocale,
    activeAudioLocale: activeLocale,
    audioLocales,
    archiveRef: {
      series,
      project: projectSlug,
      autoSave: false,
      locked: Boolean(manifest.archiveRef?.locked),
      lastSyncedAt: manifest.archiveRef?.lastSyncedAt || Date.now(),
    },
    castLocked: Boolean(projMeta.castLocked),
    castSourceArchive: projMeta.castSourceArchive,
    isPilot: Boolean(projMeta.isPilot),
    coverImage,
    sourceText,
    useSearchGrounding: Boolean(projMeta.useSearchGrounding),
    groundingSources,
    groundingTrace,
    voiceName: activeBundle?.voiceName || projMeta.voiceName || 'Kore',
    pronunciationGuide: activeBundle?.pronunciationGuide ?? pronunciationGuide,
    masterNarrationTracks: activeBundle?.masterNarrationTracks,
    imageQuality: projMeta.imageQuality === 'standard' ? 'standard' : 'high',
    videoClipDuration: projMeta.videoClipDuration || 'auto',
    styleProfile,
    characters: characters.length > 0 ? characters : undefined,
    referenceSheetImage,
    referenceSheetStatus: referenceSheetImage ? 'ready' : 'idle',
    musicPrompt,
    musicAudio,
    musicStatus: musicAudio ? 'ready' : 'idle',
    musicCues: Object.keys(musicCues).length > 0 ? musicCues : undefined,
    musicVolume,
    captionMode: projMeta.captionMode || 'bilingual',
    scenes,
    updatedAt: projMeta.updatedAt || Date.now(),
  };
}

export async function listArchives(): Promise<StudioArchiveSummary[]> {
  if (!(await fileExists(ARCHIVE_BASE_DIR))) {
    return [];
  }

  const summaries: StudioArchiveSummary[] = [];
  const seriesEntries = await fs.readdir(ARCHIVE_BASE_DIR, { withFileTypes: true });
  for (const sEntry of seriesEntries) {
    if (!sEntry.isDirectory() || sEntry.name.startsWith('.')) continue;
    const seriesDir = resolveSafeChild(ARCHIVE_BASE_DIR, sEntry.name);
    const projectEntries = await fs.readdir(seriesDir, { withFileTypes: true });
    for (const pEntry of projectEntries) {
      if (!pEntry.isDirectory() || pEntry.name.startsWith('.')) continue;
      const projDir = resolveSafeChild(seriesDir, pEntry.name);
      const manifestPath = resolveSafeChild(projDir, 'project_manifest.json');
      if (!(await fileExists(manifestPath))) continue;

      try {
        const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
        const projMeta = manifest.project || {};
        const deps = manifest.departments || {};
        const publicBaseUrl = `/assets/aistudio/${sEntry.name}/${pEntry.name}`;
        const sceneList = Array.isArray(deps.scenes) ? deps.scenes : [];
        const charList = Array.isArray(deps.lookdev?.characters) ? deps.lookdev.characters : [];
        const activeLocale: StoryLanguage =
          projMeta.activeAudioLocale === 'en' || projMeta.activeAudioLocale === 'zh'
            ? projMeta.activeAudioLocale
            : projMeta.language === 'zh'
              ? 'zh'
              : 'en';
        const availableLocales = Object.keys(deps.audio?.locales || {}).filter(
          (k): k is StoryLanguage => k === 'en' || k === 'zh'
        );
        if (!availableLocales.includes(activeLocale)) availableLocales.push(activeLocale);

        const coverRel =
          deps.lookdev?.coverPath ||
          (await findFirstExistingAsset(projDir, '02_lookdev/cover', ['.jpg', '.png', '.webp']));
        const coverImage = coverRel
          ? await getCacheBustedUrl(publicBaseUrl, projDir, coverRel)
          : undefined;

        const renders: StudioArchiveSummary['renders'] = [];
        const rendersDir = resolveSafeChild(projDir, '06_renders');
        if (await fileExists(rendersDir)) {
          const files = await fs.readdir(rendersDir);
          for (const f of files.sort()) {
            if (f.endsWith('.mp4') || f.endsWith('.webm')) {
              const url = await getCacheBustedUrl(publicBaseUrl, projDir, `06_renders/${f}`);
              if (url) {
                renders.push({ file: f, url, format: f.endsWith('.mp4') ? 'mp4' : 'webm' });
              }
            }
          }
        }

        const historyCount = await countArchiveHistoryFiles(projDir);

        summaries.push({
          series: sEntry.name,
          project: pEntry.name,
          archiveKey: `${sEntry.name}/${pEntry.name}`,
          publicBaseUrl,
          title: projMeta.title || pEntry.name,
          nativeTitle: projMeta.nativeTitle || projMeta.title || pEntry.name,
          subtitle: projMeta.subtitle || '',
          language: projMeta.language === 'zh' ? 'zh' : 'en',
          activeAudioLocale: activeLocale,
          availableLocales,
          sceneCount: sceneList.length,
          keyframesReady: sceneList.filter((s: { keyframePath?: string }) => Boolean(s.keyframePath)).length,
          videosReady: sceneList.filter((s: { videoClipPath?: string }) => Boolean(s.videoClipPath)).length,
          voicesReady: sceneList.filter(
            (s: { voiceoverPaths?: Record<string, string> }) =>
              Boolean(s.voiceoverPaths && Object.keys(s.voiceoverPaths).length > 0)
          ).length,
          characterCount: charList.length,
          characterSheetsReady: charList.filter((c: { referenceSheetPath?: string }) => Boolean(c.referenceSheetPath)).length,
          coverImage,
          renders,
          locked: Boolean(manifest.archiveRef?.locked),
          historyCount,
          updatedAt: manifest.archiveRef?.lastSyncedAt || projMeta.updatedAt || 0,
        });
      } catch {
        // Skip corrupt archive
      }
    }
  }

  return summaries.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function listCastLibrary(): Promise<CastLibraryEntry[]> {
  const archives = await listArchives();
  const entries: CastLibraryEntry[] = [];

  for (const arc of archives) {
    try {
      const loaded = await loadProjectArchive(arc.series, arc.project);
      if (loaded.characters && loaded.characters.length > 0) {
        entries.push({
          archiveKey: arc.archiveKey,
          series: arc.series,
          project: arc.project,
          title: loaded.title,
          nativeTitle: loaded.nativeTitle,
          coverImage: loaded.coverImage || undefined,
          styleProfile: loaded.styleProfile,
          characters: loaded.characters.map((c) => ({
            id: c.id,
            name: c.name,
            role: c.role,
            description: c.description,
            referenceSheetImage: c.referenceSheetImage,
          })),
          updatedAt: arc.updatedAt,
        });
      }
    } catch {
      // Ignore unreadable archive
    }
  }

  return entries;
}

export async function saveArchiveRender(params: {
  series: string;
  projectSlug: string;
  locale: StoryLanguage;
  format: 'mp4' | 'webm';
  buffer: Buffer;
}): Promise<{ file: string; url: string }> {
  const { series, project: projectSlug, dir: archiveDir, publicBaseUrl } = resolveArchiveDir(
    params.series,
    params.projectSlug
  );
  await assertArchiveUnlocked(archiveDir, `${series}/${projectSlug}`);

  const loc = params.locale === 'en' ? 'en' : 'zh';
  const ext = params.format === 'webm' ? 'webm' : 'mp4';

  // Validate container magic bytes
  if (params.buffer.length < 16) {
    throw new Error('Render file is empty or corrupted.');
  }
  const isEbml =
    params.buffer[0] === 0x1a &&
    params.buffer[1] === 0x45 &&
    params.buffer[2] === 0xdf &&
    params.buffer[3] === 0xa3;
  const isMp4 = params.buffer.subarray(4, 8).toString('ascii') === 'ftyp';
  if ((ext === 'mp4' && !isMp4) || (ext === 'webm' && !isEbml)) {
    throw new Error(`Invalid .${ext} container header.`);
  }

  const rendersDir = resolveSafeChild(archiveDir, '06_renders');
  await fs.mkdir(rendersDir, { recursive: true });
  const file = `master_${loc}.${ext}`;
  const fullPath = resolveSafeChild(rendersDir, file);
  const versionCheck = await archiveExistingFileIfChanged({
    targetPath: fullPath,
    incomingBuffer: params.buffer,
  });
  if (!versionCheck.unchanged) {
    await fs.writeFile(fullPath, params.buffer);
  }

  return {
    file,
    url: `${publicBaseUrl}/06_renders/${file}?v=${Date.now()}`,
  };
}

/**
 * Writes a single binary media asset (or chunk) directly into an archive's allowed department path.
 * Avoids hitting Cloud Run's 32MB single-request body limit when syncing full video/audio projects.
 * Automatically archives previous versions into `<parentDir>/_history/vNNN_...` before overwriting.
 */
export async function writeArchiveAssetChunk(params: {
  series: string;
  projectSlug: string;
  relPath: string;
  chunkIndex: number;
  totalChunks?: number;
  buffer: Buffer;
}): Promise<{ relPath: string; url: string }> {
  const { series, project: projectSlug, dir: archiveDir, publicBaseUrl } = resolveArchiveDir(
    params.series,
    params.projectSlug
  );
  await assertArchiveUnlocked(archiveDir, `${series}/${projectSlug}`);

  // Normalize & validate relative path: must stay inside approved media department folders
  const normalizedRel = String(params.relPath || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .trim();

  if (
    !normalizedRel ||
    normalizedRel.includes('..') ||
    normalizedRel.includes(`/${HISTORY_DIR_NAME}/`) ||
    !/^(02_lookdev|03_scenes|04_audio|06_renders)\/[a-zA-Z0-9._/-]+$/.test(normalizedRel)
  ) {
    throw new Error('Invalid archive asset path.');
  }

  const ext = path.extname(normalizedRel).toLowerCase();
  if (!ALLOWED_BINARY_EXTS.has(ext)) {
    throw new Error(`Unsupported archive media file extension: ${ext || '(none)'}`);
  }

  const targetPath = resolveSafeChild(archiveDir, normalizedRel);
  await fs.mkdir(path.dirname(targetPath), { recursive: true });

  if (params.chunkIndex <= 0) {
    const isMultiChunk = (params.totalChunks ?? 1) > 1;
    // Archive & clean up stale sibling image/video/audio extensions with the same base name on first chunk
    const baseWithoutExt = normalizedRel.slice(0, -ext.length);
    const siblingGroups = [
      ['.png', '.jpg', '.jpeg', '.webp'],
      ['.mp4', '.webm'],
      ['.wav', '.mp3', '.ogg'],
    ];
    const group = siblingGroups.find((g) => g.includes(ext));
    if (group && !normalizedRel.startsWith('06_renders/')) {
      for (const altExt of group) {
        if (altExt !== ext) {
          const altPath = resolveSafeChild(archiveDir, `${baseWithoutExt}${altExt}`);
          if (await fileExists(altPath)) {
            await archiveExistingFileIfChanged({ targetPath: altPath, forceArchive: true }).catch(() => {});
            await fs.rm(altPath, { force: true }).catch(() => {});
          }
        }
      }
    }

    const versionCheck = await archiveExistingFileIfChanged({
      targetPath,
      incomingBuffer: isMultiChunk ? undefined : params.buffer,
      forceArchive: isMultiChunk,
    });
    if (!versionCheck.unchanged) {
      await fs.writeFile(targetPath, params.buffer);
    }
  } else {
    await fs.appendFile(targetPath, params.buffer);
  }

  return {
    relPath: normalizedRel,
    url: `${publicBaseUrl}/${normalizedRel}?v=${Date.now()}`,
  };
}

/**
 * Toggles the persistent Golden Master read-only lock in project_manifest.json.
 * When locked, server-side writes (save, chunk upload, render overwrite, restore) return HTTP 423.
 */
export async function setArchiveLock(params: {
  series: string;
  projectSlug: string;
  locked: boolean;
}): Promise<{ series: string; project: string; archiveKey: string; locked: boolean }> {
  const { series, project: projectSlug, dir: archiveDir } = resolveArchiveDir(
    params.series,
    params.projectSlug
  );
  const manifestPath = resolveSafeChild(archiveDir, 'project_manifest.json');
  if (!(await fileExists(manifestPath))) {
    throw new Error(`Studio archive "${series}/${projectSlug}" was not found. Save it first before locking.`);
  }

  const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  const nextLocked = Boolean(params.locked);
  manifest.archiveRef = {
    ...(manifest.archiveRef || {}),
    series,
    project: projectSlug,
    locked: nextLocked,
    autoSave: false,
  };
  await fs.writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');

  return {
    series,
    project: projectSlug,
    archiveKey: `${series}/${projectSlug}`,
    locked: nextLocked,
  };
}

/**
 * Lists all non-destructively archived previous takes inside `_history/` folders of a studio archive.
 */
export async function listArchiveHistory(
  seriesRaw: string,
  projectRaw: string
): Promise<{ series: string; project: string; locked: boolean; takes: ArchiveHistoryTake[] }> {
  const { series, project: projectSlug, dir: archiveDir, publicBaseUrl } = resolveArchiveDir(
    seriesRaw,
    projectRaw
  );
  if (!(await fileExists(archiveDir))) {
    return { series, project: projectSlug, locked: false, takes: [] };
  }

  const locked = await isArchiveLocked(archiveDir);
  const takes: ArchiveHistoryTake[] = [];

  const walk = async (dir: string) => {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink() || entry.name.startsWith('.')) continue;
      const full = resolveSafeChild(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === HISTORY_DIR_NAME) {
          const parentRel = path.relative(archiveDir, dir).split(path.sep).join('/');
          let histEntries;
          try {
            histEntries = await fs.readdir(full, { withFileTypes: true });
          } catch {
            continue;
          }
          for (const hf of histEntries) {
            if (!hf.isFile() || hf.isSymbolicLink()) continue;
            const match = hf.name.match(HISTORY_FILE_REGEX);
            if (!match) continue;
            const version = match[1];
            const originalName = match[4];
            if (originalName.includes('/') || originalName.includes('\\')) continue;
            const ext = path.extname(originalName).toLowerCase();
            if (!ALLOWED_HISTORY_EXTS.has(ext)) continue;

            const histFull = resolveSafeChild(full, hf.name);
            const stat = await fs.stat(histFull).catch(() => null);
            if (!stat || !stat.isFile()) continue;

            const historyRelPath = parentRel
              ? `${parentRel}/${HISTORY_DIR_NAME}/${hf.name}`
              : `${HISTORY_DIR_NAME}/${hf.name}`;
            const activeRelPath = parentRel ? `${parentRel}/${originalName}` : originalName;

            takes.push({
              historyRelPath,
              activeRelPath,
              version,
              fileName: originalName,
              department: parentRel || 'root',
              sizeBytes: stat.size,
              savedAt: Math.floor(stat.mtimeMs),
              url: `${publicBaseUrl}/${historyRelPath}?v=${Math.floor(stat.mtimeMs)}`,
              mediaKind: classifyHistoryMediaKind(ext),
            });
          }
        } else {
          await walk(full);
        }
      }
    }
  };

  await walk(archiveDir);
  takes.sort((a, b) => b.savedAt - a.savedAt || b.version.localeCompare(a.version));

  return {
    series,
    project: projectSlug,
    locked,
    takes,
  };
}

export interface ArchiveFileHashEntry {
  sha256: string;
  sizeBytes: number;
  url: string;
}

/**
 * Returns SHA-256 hashes and byte sizes of all active binary media assets currently on disk
 * inside approved media departments (excluding `_history/`), enabling rsync-style cross-reload saves.
 */
export async function listArchiveFileHashes(
  seriesRaw: string,
  projectRaw: string
): Promise<{
  series: string;
  project: string;
  hashes: Record<string, ArchiveFileHashEntry>;
}> {
  const { series, project: projectSlug, dir: archiveDir, publicBaseUrl } = resolveArchiveDir(
    seriesRaw,
    projectRaw
  );
  const hashes: Record<string, ArchiveFileHashEntry> = {};
  if (!(await fileExists(archiveDir))) {
    return { series, project: projectSlug, hashes };
  }

  const walk = async (dir: string) => {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink() || entry.name.startsWith('.') || entry.name === HISTORY_DIR_NAME) {
        continue;
      }
      const full = resolveSafeChild(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (!ALLOWED_BINARY_EXTS.has(ext)) continue;
        try {
          const [stat, buf] = await Promise.all([fs.stat(full), fs.readFile(full)]);
          const relPath = path.relative(archiveDir, full).split(path.sep).join('/');
          hashes[relPath] = {
            sha256: sha256Buffer(buf),
            sizeBytes: stat.size,
            url: `${publicBaseUrl}/${relPath}?v=${Math.floor(stat.mtimeMs)}`,
          };
        } catch {
          // Skip unreadable file
        }
      }
    }
  };

  for (const dept of ['02_lookdev', '03_scenes', '04_audio', '06_renders']) {
    const deptDir = resolveSafeChild(archiveDir, dept);
    if (await fileExists(deptDir)) {
      await walk(deptDir);
    }
  }

  return { series, project: projectSlug, hashes };
}

export interface LocalArchiveExtraFile {
  relPath: string;
  sizeBytes: number;
  sha256: string;
  url: string;
  mimeType: string;
}

function guessArchiveMimeType(ext: string): string {
  switch (ext) {
    case '.mp4':
      return 'video/mp4';
    case '.webm':
      return 'video/webm';
    case '.sh':
      return 'text/x-shellscript';
    case '.mjs':
    case '.js':
      return 'text/javascript';
    default:
      return 'application/octet-stream';
  }
}

/**
 * Lists local rendered films (06_renders/*.mp4|webm) and rebuild scripts (scripts/rebuild_film.*)
 * so Google Drive cloud sync can include them alongside browser project assets.
 */
export async function listArchiveExtraFiles(
  seriesRaw: string,
  projectRaw: string
): Promise<{ series: string; project: string; files: LocalArchiveExtraFile[] }> {
  const { series, project: projectSlug, dir: archiveDir, publicBaseUrl } = resolveArchiveDir(
    seriesRaw,
    projectRaw
  );
  const files: LocalArchiveExtraFile[] = [];
  if (!(await fileExists(archiveDir))) {
    return { series, project: projectSlug, files };
  }

  const scanDir = async (subDir: string, allowedExts: Set<string>) => {
    const fullDir = resolveSafeChild(archiveDir, subDir);
    if (!(await fileExists(fullDir))) return;
    const entries = await fs.readdir(fullDir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (!entry.isFile() || entry.isSymbolicLink() || entry.name.startsWith('.')) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!allowedExts.has(ext)) continue;
      const full = resolveSafeChild(fullDir, entry.name);
      try {
        const [stat, buf] = await Promise.all([fs.stat(full), fs.readFile(full)]);
        const relPath = `${subDir}/${entry.name}`;
        files.push({
          relPath,
          sizeBytes: stat.size,
          sha256: sha256Buffer(buf),
          url: `${publicBaseUrl}/${relPath}?v=${Math.floor(stat.mtimeMs)}`,
          mimeType: guessArchiveMimeType(ext),
        });
      } catch {
        // Skip unreadable
      }
    }
  };

  await scanDir('06_renders', new Set(['.mp4', '.webm']));
  await scanDir('scripts', new Set(['.sh', '.mjs']));

  return { series, project: projectSlug, files };
}

/**
 * Reversibly restores an archived take from `_history/` back into its active department slot.
 * Always archives the current active file into `_history/` first so no take is ever lost.
 */
export async function restoreArchiveTake(params: {
  series: string;
  projectSlug: string;
  historyRelPath: string;
}): Promise<{ activeRelPath: string; restoredFrom: string; url: string }> {
  const { series, project: projectSlug, dir: archiveDir, publicBaseUrl } = resolveArchiveDir(
    params.series,
    params.projectSlug
  );
  await assertArchiveUnlocked(archiveDir, `${series}/${projectSlug}`);

  const normalizedHistoryRel = String(params.historyRelPath || '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .trim();

  if (!normalizedHistoryRel || normalizedHistoryRel.includes('..')) {
    throw new Error('Invalid history take path.');
  }

  const parts = normalizedHistoryRel.split('/');
  if (parts.length < 2 || parts[parts.length - 2] !== HISTORY_DIR_NAME) {
    throw new Error('History take path must point to a file inside a _history directory.');
  }

  const histFileName = parts[parts.length - 1];
  const match = histFileName.match(HISTORY_FILE_REGEX);
  if (!match) {
    throw new Error('Unrecognized history take filename format.');
  }

  const originalName = match[4];
  if (!originalName || originalName.includes('/') || originalName.includes('\\')) {
    throw new Error('Invalid original filename in history take.');
  }

  const ext = path.extname(originalName).toLowerCase();
  if (!ALLOWED_HISTORY_EXTS.has(ext)) {
    throw new Error(`Unsupported file extension for take restore: ${ext}`);
  }

  const historyFullPath = resolveSafeChild(archiveDir, normalizedHistoryRel);
  if (!(await fileExists(historyFullPath))) {
    throw new Error('Selected history take was not found on disk.');
  }

  const parentParts = parts.slice(0, -2);
  const activeRelPath =
    parentParts.length > 0 ? `${parentParts.join('/')}/${originalName}` : originalName;
  const activeFullPath = resolveSafeChild(archiveDir, activeRelPath);

  const historyBuf = await fs.readFile(historyFullPath);

  // Clean up conflicting sibling extensions (e.g. active keyframe.jpg vs restored keyframe.png)
  if (!activeRelPath.startsWith('06_renders/')) {
    const siblingGroups = [
      ['.png', '.jpg', '.jpeg', '.webp'],
      ['.mp4', '.webm'],
      ['.wav', '.mp3', '.ogg'],
    ];
    const group = siblingGroups.find((g) => g.includes(ext));
    if (group) {
      const baseWithoutExt = activeRelPath.slice(0, -ext.length);
      for (const altExt of group) {
        if (altExt !== ext) {
          const altPath = resolveSafeChild(archiveDir, `${baseWithoutExt}${altExt}`);
          if (await fileExists(altPath)) {
            await archiveExistingFileIfChanged({ targetPath: altPath, forceArchive: true }).catch(() => {});
            await fs.rm(altPath, { force: true }).catch(() => {});
          }
        }
      }
    }
  }

  // Archive current active take into _history/ before restoring (100% reversible!)
  const check = await archiveExistingFileIfChanged({
    targetPath: activeFullPath,
    incomingBuffer: historyBuf,
  });
  if (!check.unchanged) {
    await fs.writeFile(activeFullPath, historyBuf);
  }

  return {
    activeRelPath,
    restoredFrom: normalizedHistoryRel,
    url: `${publicBaseUrl}/${activeRelPath}?v=${Date.now()}`,
  };
}

/**
 * Bootstraps public/assets/aistudio/shanhaijing/kuafu on first boot if not already created,
 * seeding the full animation studio structure + Kuafu template + any existing rendered films.
 */
export async function bootstrapKuafuArchive(kuafuTemplate: StoryProject): Promise<void> {
  const { dir: kuafuDir } = resolveArchiveDir('shanhaijing', 'kuafu');
  const manifestPath = resolveSafeChild(kuafuDir, 'project_manifest.json');
  if (await fileExists(manifestPath)) {
    return;
  }

  // Copy existing uploaded Kuafu rendered films into 06_renders/ if present at root of public/assets/aistudio
  const rendersDir = resolveSafeChild(kuafuDir, '06_renders');
  await fs.mkdir(rendersDir, { recursive: true });

  const legacyMp4 = resolveSafeChild(
    ARCHIVE_BASE_DIR,
    'kuafu-chases-the-sun-paperwing-collage__1__01d65a63.mp4'
  );
  if (await fileExists(legacyMp4)) {
    await fs.copyFile(legacyMp4, resolveSafeChild(rendersDir, 'master_zh.mp4')).catch(() => {});
  }
  const legacyWebm = resolveSafeChild(
    ARCHIVE_BASE_DIR,
    'kuafu-chases-the-sun-paperwing-collage_5ea9b674.webm'
  );
  if (await fileExists(legacyWebm)) {
    await fs.copyFile(legacyWebm, resolveSafeChild(rendersDir, 'master_zh.webm')).catch(() => {});
  }

  await saveProjectArchive({
    series: 'shanhaijing',
    projectSlug: 'kuafu',
    project: {
      ...kuafuTemplate,
      archiveRef: {
        series: 'shanhaijing',
        project: 'kuafu',
        autoSave: false,
      },
    },
  });
}
