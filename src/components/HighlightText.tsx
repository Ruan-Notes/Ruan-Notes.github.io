import { splitHighlightSegments } from '../utils/searchEngine';

interface HighlightTextProps {
  text: string;
  terms?: string[];
}

export function HighlightText({ text, terms }: HighlightTextProps) {
  const segments = splitHighlightSegments(text, terms);
  if (segments.length === 0) return null;

  return (
    <>
      {segments.map((seg, i) =>
        seg.highlighted ? (
          <mark
            key={i}
            className="rounded-xs px-0.5 font-semibold ruan-highlight"
          >
            {seg.text}
          </mark>
        ) : (
          <span key={i}>{seg.text}</span>
        )
      )}
    </>
  );
}
