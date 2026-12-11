/**
 * The one safe order for changing a page's address from the editor: save what the person has
 * typed (or it would be written to the old path after the file moves), make the change, then
 * follow the page to its new address, unless the person has already gone somewhere else.
 * Errors from saving or moving are thrown and nothing after them runs. A failed save throws
 * `saveFailedMessage`, so the person is told their change was not made.
 */
export async function commitMove(args: {
  saveFirst?: () => Promise<void>;
  saveFailedMessage?: string;
  move: () => Promise<void>;
  isStillHere: () => boolean;
  follow?: () => void;
}): Promise<void> {
  try {
    await args.saveFirst?.();
  } catch {
    throw new Error(args.saveFailedMessage ?? "Your changes couldn't be saved, so nothing was moved.");
  }
  await args.move();
  if (args.follow && args.isStillHere()) args.follow();
}
