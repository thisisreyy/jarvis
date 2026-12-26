export type SpeakingStyle = 'conversational' | 'precise' | 'measured';

/** Picks a delivery from the reply itself: steps are read exactly, warnings with weight. */
export function speakingStyle(text: string): SpeakingStyle {
  if (/\b(warning|important|careful|critical|urgent|do not|must not|unfortunately)\b/i.test(text)) {
    return 'measured';
  }
  if (/\b(first|second|then|next|step|click|run|install|open|set|type)\b[^.]*[.,;:].*\b(then|next|finally|after)\b/is.test(text)) {
    return 'precise';
  }
  return 'conversational';
}

/** Removes markup that would otherwise be read out character by character. */
export function toSpeakable(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, 'the link')
    .replace(/^[ \t]*(?:[-*•]|#{1,6})[ \t]+/gm, '')
    .replace(/[*_`#]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Long utterances get cut off by some browsers, so speak in sentence-sized pieces. */
export function splitIntoChunks(text: string, maxLength = 160): string[] {
  if (text.length <= maxLength) return text ? [text] : [];
  const chunks: string[] = [];
  let current = '';
  // Split after sentence punctuation only when whitespace follows, so "3.5" survives.
  for (const sentence of text.split(/(?<=[.!?])\s+/)) {
    if (current && current.length + sentence.length + 1 > maxLength) {
      chunks.push(current);
      current = sentence;
    } else {
      current = current ? `${current} ${sentence}` : sentence;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}
