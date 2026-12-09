import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search } from 'lucide-react';
import { useAppStore } from '@/core/state/useAppStore';
import type { AppStore } from '@/core/state/useAppStore';
import { Button } from '@/core/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/core/components/ui/dialog';
import { Command, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { buildSearchIndex, filterSearchEntries, type SearchEntry } from './searchIndex';

const GROUPS: Array<{ kind: SearchEntry['kind']; heading: string }> = [
  { kind: 'page', heading: 'Pages' },
  { kind: 'item', heading: 'Items' },
  { kind: 'collection', heading: 'Collections' },
  { kind: 'tag-group', heading: 'Tags' },
];

const isMac = () => typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform);

interface SiteSearchProps {
  siteId: string;
}

/** The header search box: pages, items, collections and tags, opened with Ctrl/Cmd+K. */
export function SiteSearch({ siteId }: SiteSearchProps) {
  const navigate = useNavigate();
  const site = useAppStore(useCallback((state: AppStore) => state.getSiteById(siteId), [siteId]));
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const entries = useMemo(() => (site ? buildSearchIndex(site) : []), [site]);
  const results = useMemo(() => filterSearchEntries(entries, query), [entries, query]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen((current) => !current);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) setQuery('');
  };

  const choose = (entry: SearchEntry) => {
    handleOpenChange(false);
    navigate(entry.to);
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        className="h-9 w-9 justify-center rounded-full px-0 text-muted-foreground md:w-72 md:justify-between md:px-3"
        aria-label="Search"
        onClick={() => setOpen(true)}
      >
        <span className="flex items-center gap-2">
          <Search className="h-4 w-4" aria-hidden="true" />
          <span className="hidden md:inline">Search</span>
        </span>
        <kbd className="hidden text-xs md:inline">{isMac() ? '⌘K' : 'Ctrl K'}</kbd>
      </Button>

      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="overflow-hidden p-0" showCloseButton={false}>
          <DialogHeader className="sr-only">
            <DialogTitle>Search</DialogTitle>
            <DialogDescription>Find a page, item, collection or tag</DialogDescription>
          </DialogHeader>
          <Command shouldFilter={false}>
            <CommandInput placeholder="Search" value={query} onValueChange={setQuery} />
            <CommandList>
              {query.trim() && results.length === 0 && (
                <p className="py-6 text-center text-sm">{`No results for "${query.trim()}"`}</p>
              )}
              {GROUPS.map(({ kind, heading }) => {
                const group = results.filter((entry) => entry.kind === kind);
                if (group.length === 0) return null;
                return (
                  <CommandGroup key={kind} heading={heading}>
                    {group.map((entry) => (
                      <CommandItem key={entry.id} value={entry.id} onSelect={() => choose(entry)}>
                        <span className="truncate">{entry.title}</span>
                        <span className="ml-auto truncate text-xs text-muted-foreground">{entry.subtitle}</span>
                      </CommandItem>
                    ))}
                  </CommandGroup>
                );
              })}
            </CommandList>
          </Command>
        </DialogContent>
      </Dialog>
    </>
  );
}
