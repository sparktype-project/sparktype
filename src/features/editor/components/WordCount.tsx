interface WordCountProps {
  count: number;
}

/** The running word count, bottom right of the writing area. */
export default function WordCount({ count }: WordCountProps) {
  return (
    <p className="pointer-events-none sticky bottom-2 ml-auto w-fit pr-2 text-xs text-muted-foreground">
      {count} {count === 1 ? 'word' : 'words'}
    </p>
  );
}
