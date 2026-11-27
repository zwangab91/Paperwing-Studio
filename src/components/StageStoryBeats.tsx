import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Globe,
  Loader2,
  Plus,
  Trash2,
  Wand2,
} from 'lucide-react';
import { useState } from 'react';
import type { StoryLanguage, StoryProject, StoryScene } from '../types/studio';
import { requestStoryboard } from '../utils/apiClient';

interface StageStoryBeatsProps {
  project: StoryProject;
  onUpdateProject: (updater: (prev: StoryProject) => StoryProject) => void;
  onNextStage: () => void;
}

export function StageStoryBeats({ project, onUpdateProject, onNextStage }: StageStoryBeatsProps) {
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showPromptDiff, setShowPromptDiff] = useState(true);
  const [diffTab, setDiffTab] = useState<'prompt' | 'character-bible'>('prompt');

  const handleGenerateStoryboard = async () => {
    setError(null);
    setIsGenerating(true);
    try {
      const result = await requestStoryboard({
        title: project.title,
        nativeTitle: project.nativeTitle,
        language: project.language,
        sourceText: project.sourceText,
        targetSceneCount: project.targetSceneCount,
        useSearchGrounding: Boolean(project.useSearchGrounding),
      });

      const nextScenes: StoryScene[] = result.scenes.map((scene, idx) => ({
        id: `${project.id}-s-${Date.now()}-${idx + 1}`,
        index: idx + 1,
        title: scene.title,
        narrationText: scene.narrationText,
        translationText: scene.translationText || '',
        visualPrompt: scene.visualPrompt,
        motionPrompt: scene.motionPrompt,
        backgroundTone:
          scene.backgroundTone === 'moonlit-indigo' || scene.backgroundTone === 'warm-dusk'
            ? scene.backgroundTone
            : 'daylight-paper',
        referenceMode: 'auto',
        durationSec: Math.max(4, Math.min(10, Number(scene.durationSec) || 6)),
        keyframeStatus: 'idle',
        videoStatus: 'idle',
        motionMode: 'cutout-2d',
        narrationStatus: 'idle',
      }));

      onUpdateProject((prev) => {
        const nextCharacterBible = result.characterBible || prev.styleProfile.characterBible;
        const hasGroundingTrace = Boolean(
          result.groundingNotes ||
            (result.groundingSources && result.groundingSources.length > 0) ||
            (result.promptBeforeGrounding && result.promptAfterGrounding)
        );
        return {
          ...prev,
          musicPrompt: result.musicPrompt || prev.musicPrompt,
          groundingSources: result.groundingSources ?? [],
          groundingTrace: hasGroundingTrace
            ? {
                notes: result.groundingNotes || '',
                sources: result.groundingSources ?? [],
                promptBeforeGrounding: result.promptBeforeGrounding || '',
                promptAfterGrounding: result.promptAfterGrounding || '',
                characterBibleBefore: prev.styleProfile.characterBible,
                characterBibleAfter: nextCharacterBible,
                generatedAt: Date.now(),
              }
            : undefined,
          styleProfile: {
            ...prev.styleProfile,
            characterBible: nextCharacterBible,
            styleNotes: result.styleNotes || prev.styleProfile.styleNotes,
            palette: result.palette?.length ? result.palette.slice(0, 5) : prev.styleProfile.palette,
          },
          scenes: nextScenes,
          updatedAt: Date.now(),
        };
      });
      if (result.groundingNotes) {
        setShowPromptDiff(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate storyboard.');
    } finally {
      setIsGenerating(false);
    }
  };

  const updateScene = (sceneId: string, patch: Partial<StoryScene>) => {
    onUpdateProject((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s) => (s.id === sceneId ? { ...s, ...patch } : s)),
      updatedAt: Date.now(),
    }));
  };

  const addScene = () => {
    onUpdateProject((prev) => {
      const nextIndex = prev.scenes.length + 1;
      const newScene: StoryScene = {
        id: `${prev.id}-custom-${Date.now()}`,
        index: nextIndex,
        title: `Scene ${nextIndex}`,
        narrationText: '',
        translationText: '',
        visualPrompt: '',
        motionPrompt: 'Gentle 2D paper-cutout stop-motion animation.',
        backgroundTone: 'daylight-paper',
        referenceMode: 'auto',
        durationSec: 6,
        keyframeStatus: 'idle',
        videoStatus: 'idle',
        motionMode: 'cutout-2d',
        narrationStatus: 'idle',
      };
      return {
        ...prev,
        scenes: [...prev.scenes, newScene],
        updatedAt: Date.now(),
      };
    });
  };

  const removeScene = (sceneId: string) => {
    onUpdateProject((prev) => {
      if (prev.scenes.length <= 1) return prev;
      const remaining = prev.scenes
        .filter((s) => s.id !== sceneId)
        .map((s, idx) => ({ ...s, index: idx + 1 }));
      return { ...prev, scenes: remaining, updatedAt: Date.now() };
    });
  };

  return (
    <div className="space-y-8">
      {/* Stage header */}
      <div className="flex flex-col gap-4 border-b border-[#E4E1DA] pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <p className="font-mono text-xs text-[#57534E] tabular-nums">Stage 01</p>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-[#18181B]">
            Story & Beat Breakdown
          </h1>
          <p className="text-sm text-[#57534E]">
            Edit the source story, generate a structured Eric Carle collage beat board, and refine bilingual captions.
          </p>
        </div>

        <button
          type="button"
          onClick={onNextStage}
          className="inline-flex items-center gap-2 rounded-lg border border-[#E4E1DA] bg-white px-4 py-2 text-sm font-medium text-[#18181B] hover:bg-[#F2F0EB] whitespace-nowrap shrink-0 cursor-pointer"
        >
          Next: Collage Style
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>

      {/* Source Story Editor */}
      <section className="rounded-2xl border border-[#E4E1DA] bg-white p-6 space-y-5">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
          <div className="md:col-span-5 space-y-1.5">
            <label htmlFor="edit-native-title" className="block text-xs font-medium text-[#57534E]">
              Display Title
            </label>
            <input
              id="edit-native-title"
              type="text"
              value={project.nativeTitle}
              onChange={(e) =>
                onUpdateProject((prev) => ({
                  ...prev,
                  nativeTitle: e.target.value,
                  title: prev.language === 'en' ? e.target.value : prev.title,
                  updatedAt: Date.now(),
                }))
              }
              className="w-full rounded-lg border border-[#E4E1DA] bg-[#FAFAF8] px-3 py-2 text-sm font-medium text-[#18181B] focus:border-[#18181B] focus:bg-white focus:outline-none"
            />
          </div>

          <div className="md:col-span-4 space-y-1.5">
            <span className="block text-xs font-medium text-[#57534E]">Native Narration Language</span>
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#F2F0EB] p-1">
              {(['en', 'zh'] as StoryLanguage[]).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() =>
                    onUpdateProject((prev) => ({ ...prev, language: lang, updatedAt: Date.now() }))
                  }
                  className={`rounded-md py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    project.language === lang
                      ? 'bg-white text-[#18181B] shadow-xs'
                      : 'text-[#57534E] hover:text-[#18181B]'
                  }`}
                >
                  {lang === 'en' ? 'English' : '中文 (Mandarin)'}
                </button>
              ))}
            </div>
          </div>

          <div className="md:col-span-3 space-y-1.5">
            <span className="block text-xs font-medium text-[#57534E]">Target Beats</span>
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-[#F2F0EB] p-1">
              {[4, 5, 6].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() =>
                    onUpdateProject((prev) => ({
                      ...prev,
                      targetSceneCount: n,
                      updatedAt: Date.now(),
                    }))
                  }
                  className={`rounded-md py-1.5 font-mono text-xs font-medium tabular-nums transition-colors cursor-pointer ${
                    project.targetSceneCount === n
                      ? 'bg-white text-[#18181B] shadow-xs'
                      : 'text-[#57534E] hover:text-[#18181B]'
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="source-story-text" className="block text-xs font-medium text-[#57534E]">
            Source Story Manuscript
          </label>
          <textarea
            id="source-story-text"
            rows={4}
            value={project.sourceText}
            onChange={(e) =>
              onUpdateProject((prev) => ({
                ...prev,
                sourceText: e.target.value,
                updatedAt: Date.now(),
              }))
            }
            className="w-full rounded-lg border border-[#E4E1DA] bg-[#FAFAF8] px-3.5 py-2.5 text-sm leading-relaxed text-[#18181B] focus:border-[#18181B] focus:bg-white focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
          <div className="space-y-1.5">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-[#18181B] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={Boolean(project.useSearchGrounding)}
                onChange={(e) =>
                  onUpdateProject((prev) => ({
                    ...prev,
                    useSearchGrounding: e.target.checked,
                    updatedAt: Date.now(),
                  }))
                }
                className="h-3.5 w-3.5 rounded border-[#E4E1DA] accent-[#D63A2A] cursor-pointer"
              />
              <Globe className="h-3.5 w-3.5 text-[#57534E]" />
              <span>Verify canonical details with Google Search before storyboarding</span>
            </label>
            <p className="text-xs text-[#57534E]">
              Re-running the Story Director replaces the beats below and updates character notes and palette suggestions.
            </p>
          </div>
          <button
            type="button"
            disabled={isGenerating || !project.sourceText.trim()}
            onClick={handleGenerateStoryboard}
            className="inline-flex items-center gap-2 rounded-lg bg-[#D63A2A] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#B92E20] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isGenerating ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Wand2 className="h-4 w-4" />
            )}
            {isGenerating ? 'Generating Storyboard...' : 'Generate Storyboard'}
          </button>
        </div>

        {(project.groundingTrace || (project.groundingSources && project.groundingSources.length > 0)) && (
          <div className="border-t border-[#E4E1DA] pt-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <p className="text-xs font-semibold text-[#18181B]">
                  {project.groundingTrace?.notes
                    ? 'Google Search Grounding Notes & Prompt Trace'
                    : 'Last Storyboard Prompt Trace'}
                </p>
                <p className="text-[11px] text-[#57534E]">
                  {project.groundingTrace?.notes
                    ? 'Inspect the exact canonical notes retrieved from Google Search and compare the prompt before vs. after grounding.'
                    : 'Search grounding was off for the last generation (before and after prompts are identical).'}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setShowPromptDiff((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E1DA] bg-[#FAFAF8] px-3 py-1.5 text-xs font-medium text-[#18181B] hover:bg-[#F2F0EB] whitespace-nowrap shrink-0 cursor-pointer"
              >
                {showPromptDiff ? (
                  <>
                    Hide Details
                    <ChevronUp className="h-3.5 w-3.5" />
                  </>
                ) : (
                  <>
                    Show Grounding & Prompt Diff
                    <ChevronDown className="h-3.5 w-3.5" />
                  </>
                )}
              </button>
            </div>

            {showPromptDiff && (
              <div className="space-y-4">
                {project.groundingTrace?.notes && (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-medium text-[#57534E]">
                      Search Grounding Notes (Verified Canonical Fact Sheet)
                    </p>
                    <div className="max-h-56 overflow-y-auto rounded-lg border border-[#E4E1DA] bg-[#FAFAF8] p-3.5 text-xs leading-relaxed text-[#18181B] whitespace-pre-wrap">
                      {project.groundingTrace.notes}
                    </div>
                  </div>
                )}

                {((project.groundingTrace?.sources && project.groundingTrace.sources.length > 0) ||
                  (project.groundingSources && project.groundingSources.length > 0)) && (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-medium text-[#57534E]">
                      Google Search Sources (
                      {(project.groundingTrace?.sources || project.groundingSources || []).length})
                    </p>
                    <div className="flex flex-wrap gap-x-4 gap-y-1">
                      {(project.groundingTrace?.sources || project.groundingSources || [])
                        .slice(0, 8)
                        .map((src) => (
                          <a
                            key={src.uri}
                            href={src.uri}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-xs text-[#18181B] underline decoration-[#E4E1DA] underline-offset-2 hover:decoration-[#18181B]"
                          >
                            <span className="max-w-[260px] truncate">{src.title}</span>
                            <ExternalLink className="h-3 w-3 text-[#57534E] shrink-0" />
                          </a>
                        ))}
                    </div>
                  </div>
                )}

                {project.groundingTrace && (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-[#57534E]">
                        Before vs. After Grounded Search Modification
                      </span>
                      <div className="inline-flex rounded-lg bg-[#F2F0EB] p-0.5">
                        <button
                          type="button"
                          onClick={() => setDiffTab('prompt')}
                          className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            diffTab === 'prompt'
                              ? 'bg-white text-[#18181B] shadow-xs'
                              : 'text-[#57534E] hover:text-[#18181B]'
                          }`}
                        >
                          Storyboard Prompt
                        </button>
                        <button
                          type="button"
                          onClick={() => setDiffTab('character-bible')}
                          className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            diffTab === 'character-bible'
                              ? 'bg-white text-[#18181B] shadow-xs'
                              : 'text-[#57534E] hover:text-[#18181B]'
                          }`}
                        >
                          Character Bible Output
                        </button>
                      </div>
                    </div>

                    {diffTab === 'prompt' ? (
                      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                        <div className="space-y-1">
                          <p className="font-mono text-[11px] text-[#57534E]">
                            Before Grounding (Base Prompt)
                          </p>
                          <pre className="max-h-64 overflow-y-auto rounded-lg border border-[#E4E1DA] bg-[#FAFAF8] p-3 font-mono text-[11px] leading-relaxed text-[#18181B] whitespace-pre-wrap break-words">
                            {project.groundingTrace.promptBeforeGrounding || '(not recorded)'}
                          </pre>
                        </div>
                        <div className="space-y-1">
                          <p className="font-mono text-[11px] text-[#D63A2A]">
                            After Grounding (Prompt Sent to Storyboard Model)
                          </p>
                          <pre className="max-h-64 overflow-y-auto rounded-lg border border-[#E4E1DA] bg-white p-3 font-mono text-[11px] leading-relaxed text-[#18181B] whitespace-pre-wrap break-words">
                            {project.groundingTrace.promptAfterGrounding || '(not recorded)'}
                          </pre>
                        </div>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                        <div className="space-y-1">
                          <p className="font-mono text-[11px] text-[#57534E]">
                            Character Bible (Before)
                          </p>
                          <div className="max-h-56 overflow-y-auto rounded-lg border border-[#E4E1DA] bg-[#FAFAF8] p-3 text-xs leading-relaxed text-[#18181B] whitespace-pre-wrap">
                            {project.groundingTrace.characterBibleBefore || '(none)'}
                          </div>
                        </div>
                        <div className="space-y-1">
                          <p className="font-mono text-[11px] text-[#D63A2A]">
                            Character Bible (After Grounded Generation)
                          </p>
                          <div className="max-h-56 overflow-y-auto rounded-lg border border-[#E4E1DA] bg-white p-3 text-xs leading-relaxed text-[#18181B] whitespace-pre-wrap">
                            {project.groundingTrace.characterBibleAfter || '(none)'}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-[#D63A2A]/30 bg-[#D63A2A]/5 px-4 py-3 text-xs text-[#D63A2A]">
            {error}
          </div>
        )}
      </section>

      {/* Editable Scene Beats */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display text-xl font-semibold text-[#18181B]">
              Scene Storyboard
            </h2>
            <p className="text-xs text-[#57534E] tabular-nums">
              {project.scenes.length} illustrated beats · all scripts and collage prompts editable inline
            </p>
          </div>
          <button
            type="button"
            onClick={addScene}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4E1DA] bg-white px-3.5 py-1.5 text-xs font-medium text-[#18181B] hover:bg-[#F2F0EB] cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Beat
          </button>
        </div>

        <div className="space-y-4">
          {project.scenes.map((scene) => (
            <div
              key={scene.id}
              className="rounded-2xl border border-[#E4E1DA] bg-white p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E4E1DA] pb-3">
                <div className="flex items-center gap-3 flex-1 min-w-[220px]">
                  <span className="font-mono text-xs font-medium text-[#D63A2A] tabular-nums">
                    0{scene.index}
                  </span>
                  <input
                    type="text"
                    value={scene.title}
                    onChange={(e) => updateScene(scene.id, { title: e.target.value })}
                    aria-label={`Scene ${scene.index} title`}
                    className="flex-1 bg-transparent font-display text-base font-semibold text-[#18181B] focus:outline-none border-b border-transparent focus:border-[#18181B]/30 pb-0.5"
                  />
                </div>

                <div className="flex items-center gap-3 text-xs text-[#57534E]">
                  <select
                    value={scene.backgroundTone}
                    onChange={(e) =>
                      updateScene(scene.id, {
                        backgroundTone: e.target.value as StoryScene['backgroundTone'],
                      })
                    }
                    aria-label={`Scene ${scene.index} paper backdrop`}
                    className="rounded-md border border-[#E4E1DA] bg-[#FAFAF8] px-2.5 py-1 text-xs text-[#18181B]"
                  >
                    <option value="daylight-paper">Archival Cream Paper</option>
                    <option value="moonlit-indigo">Moonlit Indigo Paper</option>
                    <option value="warm-dusk">Warm Dusk Wash</option>
                  </select>

                  <label className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                    <input
                      type="number"
                      min={4}
                      max={12}
                      value={scene.durationSec}
                      onChange={(e) =>
                        updateScene(scene.id, {
                          durationSec: Math.max(4, Math.min(12, Number(e.target.value) || 6)),
                        })
                      }
                      className="w-12 rounded-md border border-[#E4E1DA] bg-[#FAFAF8] px-2 py-1 text-right text-xs text-[#18181B]"
                    />
                    <span>s</span>
                  </label>

                  {project.scenes.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeScene(scene.id)}
                      className="p-1 text-[#57534E] hover:text-[#D63A2A] cursor-pointer"
                      aria-label={`Remove scene ${scene.index}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="space-y-3">
                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-[#57534E]">
                      Voiceover & Caption Script ({project.language === 'zh' ? '中文' : 'English'})
                    </label>
                    <textarea
                      rows={2}
                      value={scene.narrationText}
                      onChange={(e) => updateScene(scene.id, { narrationText: e.target.value })}
                      className="w-full rounded-lg border border-[#E4E1DA] bg-[#FAFAF8] px-3 py-2 text-sm text-[#18181B] focus:border-[#18181B] focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-[#57534E]">
                      Translated Subtitle ({project.language === 'zh' ? 'English' : '中文'})
                    </label>
                    <input
                      type="text"
                      value={scene.translationText}
                      onChange={(e) => updateScene(scene.id, { translationText: e.target.value })}
                      placeholder={
                        project.language === 'zh'
                          ? 'Optional English translation for bilingual captions'
                          : 'Optional Chinese translation for bilingual captions'
                      }
                      className="w-full rounded-lg border border-[#E4E1DA] bg-[#FAFAF8] px-3 py-1.5 text-xs text-[#18181B] focus:border-[#18181B] focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-[#57534E]">
                      Collage Illustration Prompt (Visual Direction)
                    </label>
                    <textarea
                      rows={2}
                      value={scene.visualPrompt}
                      onChange={(e) => updateScene(scene.id, { visualPrompt: e.target.value })}
                      className="w-full rounded-lg border border-[#E4E1DA] bg-[#FAFAF8] px-3 py-2 text-xs leading-relaxed text-[#18181B] focus:border-[#18181B] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-[#57534E]">
                      Cutout Animation Choreography
                    </label>
                    <input
                      type="text"
                      value={scene.motionPrompt}
                      onChange={(e) => updateScene(scene.id, { motionPrompt: e.target.value })}
                      className="w-full rounded-lg border border-[#E4E1DA] bg-[#FAFAF8] px-3 py-1.5 text-xs text-[#18181B] focus:border-[#18181B] focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
