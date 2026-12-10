import { useRef, useState } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, Home, Layers, FileText, MoreHorizontal } from 'lucide-react';
import { Button } from '@/core/components/ui/button';
import { Input } from '@/core/components/ui/input';
import { Badge } from '@/core/components/ui/badge';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/core/components/ui/dropdown-menu';
import type { MenuRow } from './menuTree';

const INDENT = 24;

interface MenuRowItemProps {
  row: MenuRow;
  onRename: (path: string, label: string) => void;
  onRemove: (row: MenuRow) => void;
}

export default function MenuRowItem({ row, onRename, onRemove }: MenuRowItemProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: row.path,
    disabled: row.isHomepage || row.isDraft,
  });
  const [draft, setDraft] = useState<string | null>(null);
  const renameRequested = useRef(false);

  const finishRename = (save: boolean) => {
    if (save && draft !== null) onRename(row.path, draft.trim());
    setDraft(null);
  };

  const Icon = row.isHomepage ? Home : row.isCollection ? Layers : FileText;

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition, paddingLeft: row.depth * INDENT }}
      className={`flex items-center gap-2 border-b py-2 ${isDragging ? 'opacity-50' : ''}`}
    >
      {row.isHomepage || row.isDraft ? (
        <span className="w-4" aria-hidden="true" />
      ) : (
        <button
          type="button"
          className="cursor-grab text-muted-foreground"
          aria-label={`Move ${row.label}`}
          {...attributes}
          {...listeners}
        >
          <GripVertical className="h-4 w-4" />
        </button>
      )}
      <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      {draft === null ? (
        <>
          <span className="font-medium">{row.label}</span>
          <span className="text-xs text-muted-foreground">{row.address}</span>
          {row.isDraft && <Badge variant="secondary">Draft</Badge>}
        </>
      ) : (
        <Input
          autoFocus
          aria-label={`Menu label for ${row.label}`}
          className="h-8 max-w-64"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={() => finishRename(true)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') finishRename(true);
            if (event.key === 'Escape') finishRename(false);
          }}
        />
      )}
      <div className="ml-auto">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" className="h-8 w-8 p-0" aria-label={`Actions for ${row.label}`}>
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" onCloseAutoFocus={(event) => {
              // Start renaming once the menu has closed, so closing it doesn't blur the new field.
              event.preventDefault();
              if (renameRequested.current) {
                renameRequested.current = false;
                setDraft(row.label);
              }
            }}>
            {!row.isDraft && (
              <DropdownMenuItem onSelect={() => { renameRequested.current = true; }}>Rename</DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={() => onRemove(row)} className="text-destructive">
              Remove from header
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </li>
  );
}
