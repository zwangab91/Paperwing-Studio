import { X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { StoryLanguage } from '../types/studio';

interface CustomStoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreate: (input: {
    title: string;
    nativeTitle: string;
    language: StoryLanguage;
    sourceText: string;
    targetSceneCount: number;
  }) => void;
}

export function CustomStoryModal({ isOpen, onClose, onCreate }: CustomStoryModalProps) {
  const [title, setTitle] = useState('');
  const [nativeTitle, setNativeTitle] = useState('');
  const [language, setLanguage] = useState<StoryLanguage>('en');
  const [targetSceneCount, setTargetSceneCount] = useState(5);
  const [sourceText, setSourceText] = useState('');
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Please enter a story title.');
      return;
    }
    if (!sourceText.trim() || sourceText.trim().length < 20) {
      setError('Please write or paste at least a short paragraph for the story.');
      return;
    }
    onCreate({
      title: title.trim(),
      nativeTitle: nativeTitle.trim() || title.trim(),
      language,
      sourceText: sourceText.trim(),
      targetSceneCount,
    });
    setTitle('');
    setNativeTitle('');
    setSourceText('');
    setError('');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="custom-story-heading"
    >
      <div className="w-full max-w-xl rounded-2xl border border-[#E4E1DA] bg-[#FAFAF8] shadow-xl">
        <div className="flex items-center justify-between border-b border-[#E4E1DA] px-6 py-4">
          <h2 id="custom-story-heading" className="font-display text-xl font-semibold text-[#18181B]">
            New Custom Story
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#57534E] hover:bg-[#F2F0EB] hover:text-[#18181B] cursor-pointer"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5 p-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="story-title" className="block text-xs font-medium text-[#57534E]">
                Story Title (English)
              </label>
              <input
                id="story-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. The Moon Rabbit"
                className="w-full rounded-lg border border-[#E4E1DA] bg-white px-3 py-2 text-sm text-[#18181B] focus:border-[#18181B] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="story-native-title" className="block text-xs font-medium text-[#57534E]">
                Original / Native Title (Optional)
              </label>
              <input
                id="story-native-title"
                type="text"
                value={nativeTitle}
                onChange={(e) => setNativeTitle(e.target.value)}
                placeholder="e.g. 玉兔捣药"
                className="w-full rounded-lg border border-[#E4E1DA] bg-white px-3 py-2 text-sm text-[#18181B] focus:border-[#18181B] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-[#57534E]">Narration Language</span>
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-[#F2F0EB] p-1">
                <button
                  type="button"
                  onClick={() => setLanguage('en')}
                  className={`rounded-md py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    language === 'en' ? 'bg-white text-[#18181B] shadow-xs' : 'text-[#57534E]'
                  }`}
                >
                  English
                </button>
                <button
                  type="button"
                  onClick={() => setLanguage('zh')}
                  className={`rounded-md py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    language === 'zh' ? 'bg-white text-[#18181B] shadow-xs' : 'text-[#57534E]'
                  }`}
                >
                  中文 (Mandarin)
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-[#57534E]">Target Scene Beats</span>
              <div className="grid grid-cols-3 gap-1 rounded-lg bg-[#F2F0EB] p-1">
                {[4, 5, 6].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setTargetSceneCount(n)}
                    className={`rounded-md py-1.5 font-mono text-xs font-medium tabular-nums transition-colors cursor-pointer ${
                      targetSceneCount === n ? 'bg-white text-[#18181B] shadow-xs' : 'text-[#57534E]'
                    }`}
                  >
                    {n} beats
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="story-source" className="block text-xs font-medium text-[#57534E]">
              Story Text
            </label>
            <textarea
              id="story-source"
              rows={5}
              value={sourceText}
              onChange={(e) => setSourceText(e.target.value)}
              placeholder="Write or paste your fable, myth, or picture-book story here..."
              className="w-full rounded-lg border border-[#E4E1DA] bg-white px-3 py-2.5 text-sm leading-relaxed text-[#18181B] focus:border-[#18181B] focus:outline-none"
            />
          </div>

          {error && <p className="text-xs font-medium text-[#D63A2A]">{error}</p>}

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-[#E4E1DA]">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-[#E4E1DA] bg-white px-4 py-2 text-sm font-medium text-[#18181B] hover:bg-[#F2F0EB] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#D63A2A] px-5 py-2 text-sm font-medium text-white hover:bg-[#B92E20] cursor-pointer"
            >
              Create Story Pipeline
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
