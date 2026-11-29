import type { MoodCueTrack, SceneMusicMood, StoryLanguage, StoryProject, StoryScene } from '../types/studio';

export const MUSIC_MOOD_ORDER: SceneMusicMood[] = [
  'heroic-warm',
  'somber-tense',
  'joyful-finale',
];

export const MUSIC_MOOD_META: Record<
  SceneMusicMood,
  { label: string; shortLabel: string; description: string }
> = {
  'heroic-warm': {
    label: 'Warm & Adventurous',
    shortLabel: 'Warm',
    description: 'Curiosity, opening wonder, and active journey beats.',
  },
  'somber-tense': {
    label: 'Somber & Tense',
    shortLabel: 'Somber',
    description: 'Storms, thirst, danger, exhaustion, and tender sacrifice.',
  },
  'joyful-finale': {
    label: 'Joyful & Uplifting',
    shortLabel: 'Uplifting',
    description: 'Blooming transformation, reunion, and warm closing resolution.',
  },
};

export function normalizeSceneMusicMood(value: unknown): SceneMusicMood {
  if (value === 'somber-tense' || value === 'joyful-finale' || value === 'heroic-warm') {
    return value;
  }
  return 'heroic-warm';
}

export function getSceneMusicMood(scene: Pick<StoryScene, 'musicMood'>): SceneMusicMood {
  return normalizeSceneMusicMood(scene.musicMood);
}

export function deriveDefaultMoodPrompt(
  baseMusicPrompt: string,
  mood: SceneMusicMood,
  language: StoryLanguage
): string {
  const cleanBase = (baseMusicPrompt || '').trim();
  const ensembleFallback =
    language === 'zh'
      ? 'gentle Chinese guzheng, warm bamboo flute, soft chamber strings, and light wooden percussion'
      : 'warm wooden glockenspiel, soft clarinet, gentle harp, and delicate pizzicato strings';

  const core = cleanBase || `Acoustic children storybook chamber score with ${ensembleFallback}`;

  if (mood === 'somber-tense') {
    return `Poignant, hushed minor-key acoustic storybook chamber variation rooted in the same instrumental palette (${core}): slow reflective legato phrasing, sustained low strings or resonant solo flute/guzheng, tender dramatic tension and emotional restraint, zero bouncy percussion, no vocals, 30 seconds loopable.`;
  }

  if (mood === 'joyful-finale') {
    return `Radiant, heartwarming acoustic storybook finale rooted in the same instrumental palette (${core}): blooming major-key resolution, shimmering delicate glockenspiel and woodwinds, peaceful uplifting wonder, soft dynamics under narration, no vocals, 30 seconds loopable.`;
  }

  return `${core} Warm, curious, gently rhythmic storybook pulse for opening and journey scenes, soft dynamics under narration, no vocals, 30 seconds loopable.`;
}

export function getActiveProjectMoods(project: Pick<StoryProject, 'scenes'>): SceneMusicMood[] {
  const used = new Set<SceneMusicMood>();
  for (const scene of project.scenes) {
    used.add(getSceneMusicMood(scene));
  }
  const ordered = MUSIC_MOOD_ORDER.filter((m) => used.has(m));
  return ordered.length > 0 ? ordered : ['heroic-warm'];
}

export function getMoodCueTrack(
  project: Pick<StoryProject, 'musicCues' | 'musicPrompt' | 'musicAudio' | 'musicStatus' | 'musicError' | 'language'>,
  mood: SceneMusicMood
): MoodCueTrack {
  const existing = project.musicCues?.[mood];
  if (existing) {
    return {
      ...existing,
      prompt: existing.prompt || deriveDefaultMoodPrompt(project.musicPrompt, mood, project.language),
    };
  }
  // Backward compatibility: surface legacy single soundtrack on heroic-warm if no per-mood cues exist yet
  const hasAnyCueAudio = Boolean(
    project.musicCues && Object.values(project.musicCues).some((c) => Boolean(c?.audio))
  );
  if (mood === 'heroic-warm' && !hasAnyCueAudio && project.musicAudio) {
    return {
      prompt: project.musicPrompt || deriveDefaultMoodPrompt('', mood, project.language),
      audio: project.musicAudio,
      status: project.musicStatus || 'ready',
      error: project.musicError,
    };
  }
  return {
    prompt: deriveDefaultMoodPrompt(project.musicPrompt, mood, project.language),
    status: 'idle',
  };
}

/**
 * Resolves the best available audio data URL for a scene's mood, gracefully falling back
 * to the legacy single soundtrack or any already-composed cue so partial scores always play smoothly.
 */
export function resolveAudioForMood(
  project: Pick<StoryProject, 'musicCues' | 'musicAudio'>,
  mood: SceneMusicMood
): { key: string; url: string } | null {
  const exact = project.musicCues?.[mood]?.audio;
  if (exact) {
    return { key: mood, url: exact };
  }
  if (project.musicAudio) {
    return { key: 'legacy-default', url: project.musicAudio };
  }
  for (const fallbackMood of MUSIC_MOOD_ORDER) {
    const candidate = project.musicCues?.[fallbackMood]?.audio;
    if (candidate) {
      return { key: fallbackMood, url: candidate };
    }
  }
  return null;
}

export function countReadyActiveMoodCues(project: StoryProject): {
  ready: number;
  total: number;
  activeMoods: SceneMusicMood[];
} {
  const activeMoods = getActiveProjectMoods(project);
  const ready = activeMoods.filter((m) => Boolean(getMoodCueTrack(project, m).audio)).length;
  return { ready, total: activeMoods.length, activeMoods };
}
