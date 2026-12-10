/**
 * The one safe order for changing a page's address from the editor: save what the person has
 * typed (or it would be written to the old path after the file moves), make the change, then
 * follow the page to its new address, unless the person has already gone somewhere else.
 * Errors from saving or moving are thrown and nothing after them runs.
 */
export async function commitMove(args: {
  saveFirst?: () => Promise<void>;
  move: () => Promise<void>;
  isStillHere: () => boolean;
  follow?: () => void;
}): Promise<void> {
  await args.saveFirst?.();
  await args.move();
  if (args.follow && args.isStillHere()) args.follow();
}
