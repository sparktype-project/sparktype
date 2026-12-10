import { useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/core/components/ui/dialog';
import { Input } from '@/core/components/ui/input';
import { Button } from '@/core/components/ui/button';

interface AddToMenuDialogProps {
  open: boolean;
  pages: Array<{ path: string; title: string; address: string }>;
  onAdd: (path: string) => void;
  onOpenChange: (open: boolean) => void;
}

export default function AddToMenuDialog({ open, pages, onAdd, onOpenChange }: AddToMenuDialogProps) {
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const shown = needle ? pages.filter((p) => p.title.toLowerCase().includes(needle)) : pages;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add to menu</DialogTitle>
          <DialogDescription>
            Pages inside a page that isn&apos;t in the header can&apos;t be added.
          </DialogDescription>
        </DialogHeader>
        <Input
          type="search"
          aria-label="Search pages"
          placeholder="Search pages"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <div className="max-h-72 overflow-y-auto">
          {pages.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Every page is already in the menu</p>
          ) : shown.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No pages match</p>
          ) : (
            <ul className="divide-y">
              {shown.map((page) => (
                <li key={page.path} className="flex items-center justify-between gap-3 py-2">
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{page.title}</span>
                    <span className="block truncate text-xs text-muted-foreground">{page.address}</span>
                  </span>
                  <Button size="sm" variant="outline" aria-label={`Add ${page.title}`} onClick={() => onAdd(page.path)}>
                    Add
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
