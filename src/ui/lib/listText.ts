/** Parses a one-entry-per-line text into a list: trims each line and drops empty ones. */
export function parseListText(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

/** Formats a list as one entry per line. */
export function formatListText(list: readonly string[]): string {
  return list.join('\n');
}
