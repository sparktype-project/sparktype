/**
 * Line-level three-way merge (diff3), in-house and dependency-free.
 *
 * Each side is diffed against the base into hunks that replace a base line range. Hunks from
 * the two sides that overlap are merged as a cluster: when both sides produce the same lines
 * the cluster merges cleanly, otherwise the file is in conflict and the local text is returned
 * with `conflict: true` (callers must not write a conflicted result).
 *
 * A trailing newline is preserved because the text is split and joined on `\n`; a final empty
 * element represents the trailing newline.
 */

interface Hunk {
  start: number;
  end: number;
  lines: string[];
}

interface TaggedHunk {
  side: 'local' | 'remote';
  hunk: Hunk;
}

/** Above this many LCS cells, treat the changed middle as one hunk instead of diffing it. */
const MAX_DIFF_CELLS = 1_000_000;

function computeHunks(base: string[], other: string[]): Hunk[] {
  // Trim the common prefix and suffix first; a typical edit touches a small middle.
  let prefix = 0;
  while (prefix < base.length && prefix < other.length && base[prefix] === other[prefix]) {
    prefix += 1;
  }

  let suffix = 0;
  while (
    suffix < base.length - prefix &&
    suffix < other.length - prefix &&
    base[base.length - 1 - suffix] === other[other.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const baseMiddle = base.slice(prefix, base.length - suffix);
  const otherMiddle = other.slice(prefix, other.length - suffix);

  if (baseMiddle.length === 0 && otherMiddle.length === 0) return [];

  // Guard against quadratic memory on very large inputs: one coarse hunk still merges when
  // only one side changed, and conflicts when both changed.
  if (baseMiddle.length * otherMiddle.length > MAX_DIFF_CELLS) {
    return [{ start: prefix, end: prefix + baseMiddle.length, lines: otherMiddle }];
  }

  // LCS table over lines, walked forwards into matching pairs.
  const rows = baseMiddle.length;
  const cols = otherMiddle.length;
  const table: number[][] = Array.from({ length: rows + 1 }, () =>
    new Array<number>(cols + 1).fill(0),
  );

  for (let i = rows - 1; i >= 0; i -= 1) {
    for (let j = cols - 1; j >= 0; j -= 1) {
      table[i][j] =
        baseMiddle[i] === otherMiddle[j]
          ? table[i + 1][j + 1] + 1
          : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }

  const matches: Array<[number, number]> = [];
  let i = 0;
  let j = 0;
  while (i < rows && j < cols) {
    if (baseMiddle[i] === otherMiddle[j]) {
      matches.push([i, j]);
      i += 1;
      j += 1;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      i += 1;
    } else {
      j += 1;
    }
  }

  const hunks: Hunk[] = [];
  let baseIndex = 0;
  let otherIndex = 0;
  for (const [matchBase, matchOther] of matches) {
    if (matchBase > baseIndex || matchOther > otherIndex) {
      hunks.push({
        start: prefix + baseIndex,
        end: prefix + matchBase,
        lines: otherMiddle.slice(otherIndex, matchOther),
      });
    }
    baseIndex = matchBase + 1;
    otherIndex = matchOther + 1;
  }

  if (baseIndex < rows || otherIndex < cols) {
    hunks.push({
      start: prefix + baseIndex,
      end: prefix + rows,
      lines: otherMiddle.slice(otherIndex, cols),
    });
  }

  return hunks;
}

function overlaps(a: Hunk, b: Hunk): boolean {
  const aEmpty = a.start === a.end;
  const bEmpty = b.start === b.end;

  if (aEmpty && bEmpty) return a.start === b.start;
  if (aEmpty) return b.start < a.start && a.start < b.end;
  if (bEmpty) return a.start < b.start && b.start < a.end;
  return a.start < b.end && b.start < a.end;
}

function append(output: string[], lines: string[]): void {
  for (const line of lines) output.push(line);
}

function renderRegion(
  baseLines: string[],
  hunks: Hunk[],
  regionStart: number,
  regionEnd: number,
): string[] {
  const output: string[] = [];
  let position = regionStart;

  for (const hunk of hunks) {
    if (hunk.start > position) append(output, baseLines.slice(position, hunk.start));
    append(output, hunk.lines);
    position = Math.max(position, hunk.end);
  }

  if (position < regionEnd) append(output, baseLines.slice(position, regionEnd));
  return output;
}

function sameLines(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((line, index) => line === b[index]);
}

export function mergeText(
  base: string,
  local: string,
  remote: string,
): { text: string; conflict: boolean } {
  const baseLines = base.split('\n');
  const localLines = local.split('\n');
  const remoteLines = remote.split('\n');

  const events: TaggedHunk[] = [
    ...computeHunks(baseLines, localLines).map((hunk): TaggedHunk => ({ side: 'local', hunk })),
    ...computeHunks(baseLines, remoteLines).map((hunk): TaggedHunk => ({ side: 'remote', hunk })),
  ].sort((a, b) => a.hunk.start - b.hunk.start || a.hunk.end - b.hunk.end);

  const output: string[] = [];
  let basePosition = 0;
  let conflict = false;
  let index = 0;

  while (index < events.length) {
    const cluster: TaggedHunk[] = [events[index]];
    index += 1;

    let expanded = true;
    while (expanded && index < events.length) {
      expanded = false;
      const candidate = events[index];
      if (cluster.some((member) => overlaps(member.hunk, candidate.hunk))) {
        cluster.push(candidate);
        index += 1;
        expanded = true;
      }
    }

    const regionStart = Math.min(...cluster.map((member) => member.hunk.start));
    const regionEnd = Math.max(...cluster.map((member) => member.hunk.end));

    append(output, baseLines.slice(basePosition, regionStart));

    const localHunks = cluster.filter((member) => member.side === 'local').map((m) => m.hunk);
    const remoteHunks = cluster.filter((member) => member.side === 'remote').map((m) => m.hunk);

    const localText = renderRegion(baseLines, localHunks, regionStart, regionEnd);
    const remoteText = renderRegion(baseLines, remoteHunks, regionStart, regionEnd);

    if (localHunks.length > 0 && remoteHunks.length > 0 && !sameLines(localText, remoteText)) {
      conflict = true;
      append(output, localText);
    } else {
      append(output, localHunks.length > 0 ? localText : remoteText);
    }

    basePosition = regionEnd;
  }

  append(output, baseLines.slice(basePosition));

  return { text: output.join('\n'), conflict };
}
