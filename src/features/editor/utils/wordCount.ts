const WORD = /[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu;

/** The number of words in a markdown document, ignoring syntax, images, code fences and link addresses. */
export function countWords(markdown: string): number {
  const text = markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ');
  return text.match(WORD)?.length ?? 0;
}
