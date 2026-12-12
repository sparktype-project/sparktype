import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useAppStore } from '@/core/state/useAppStore';
import type { AppStore } from '@/core/state/useAppStore';
import { findNodeByPath } from '@/core/services/fileTree.service';
import { getPageAddress } from '@/core/services/pageAddress.service';
import { slugify } from '@/core/libraries/utils';
import { Input } from '@/core/components/ui/input';
import { Label } from '@/core/components/ui/label';
import { EditorContext } from '@/features/editor/contexts/EditorContext';
import ConfirmMoveDialog from '@/features/menus/ConfirmMoveDialog';
import { commitMove } from '@/features/menus/commitMove';
import type { StructureNode } from '@/core/types';

interface AddressFieldProps {
  siteId: string;
  filePath: string;
  /** The page's slug, including a pending one that will be applied by the next save. */
  slug?: string;
  /**
   * Hold the address change in the working copy and apply it on Update, instead of renaming
   * the file now. Used for a published page on a cloud site.
   */
  holdChanges?: boolean;
  onSlugChange?: (slug: string) => void;
}

const NO_FILES: Array<{ path: string }> = [];
const NO_COLLECTIONS: Array<{ contentPath: string }> = [];

function pathsUnder(nodes: StructureNode[], into: Set<string>) {
  for (const node of nodes) {
    into.add(node.path);
    if (node.children) pathsUnder(node.children, into);
  }
}

function countDescendants(node: StructureNode): number {
  return (node.children ?? []).reduce((total, child) => total + 1 + countDescendants(child), 0);
}

/**
 * A saved page's address: the parent is plain text (the Parent page picker moves a page), the last
 * segment is editable. Changing it renames the page's file and the pages under it, so it asks first.
 */
/** Keyed by page, so switching pages in the editor shows that page's address, not the last one's. */
export default function AddressField(props: AddressFieldProps) {
  return <AddressFieldForPage key={props.filePath} {...props} />;
}

function AddressFieldForPage({ siteId, filePath, slug, holdChanges = false, onSlugChange }: AddressFieldProps) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;
  // Present in the editor; absent elsewhere, where there is nothing unsaved to flush.
  const editor = useContext(EditorContext);

  const site = useAppStore(useCallback((state: AppStore) => state.getSiteById(siteId), [siteId]));
  const renamePage = useAppStore((state: AppStore) => state.renamePageKeepingAddress);
  const node = site ? findNodeByPath(site.manifest.structure, filePath) : undefined;
  const file = site?.contentFiles?.find((f) => f.path === filePath);
  const isHomepage = !!site && site.manifest.structure[0]?.path === filePath;
  const isCollectionPage = !!file?.frontmatter.collection;

  const segments = (slug ?? node?.slug ?? '').split('/');
  const lastSegment = segments[segments.length - 1] ?? '';
  const parentSlug = segments.slice(0, -1).join('/');
  const prefix = parentSlug ? `/${parentSlug}/` : '/';

  const [value, setValue] = useState(lastSegment);
  const [error, setError] = useState<string | null>(null);

  // Follow the working copy: a held address change (and a discard) updates the field.
  useEffect(() => {
    setValue(lastSegment);
    setError(null);
  }, [lastSegment]);
  const [pending, setPending] = useState<{ next: string; fullSlug: string } | null>(null);
  // Set from confirming until the rename ends, so Enter again can't start a second one.
  const renaming = useRef(false);

  const existingPaths = useMemo(() => {
    const paths = new Set<string>();
    if (site) pathsUnder(site.manifest.structure, paths);
    for (const f of site?.contentFiles ?? NO_FILES) paths.add(f.path);
    return paths;
  }, [site]);

  const collections = site?.manifest.collections ?? NO_COLLECTIONS;
  // Addresses the built site already serves, other than this page's own.
  const takenAddresses = useMemo(() => {
    const taken = new Set<string>();
    if (!site) return taken;
    const walk = (nodes: StructureNode[]) => {
      for (const n of nodes) {
        if (n.path !== filePath) taken.add(getPageAddress(n, site));
        if (n.children) walk(n.children);
      }
    };
    walk(site.manifest.structure);
    return taken;
  }, [site, filePath]);

  if (!site || !node) return null;

  if (isHomepage || isCollectionPage) {
    return (
      <div className="space-y-1.5">
        <Label>Address</Label>
        <p className="rounded-md border bg-muted/40 px-3 py-2 text-sm" data-testid="page-address">{getPageAddress(node, site)}</p>
      </div>
    );
  }

  const revert = () => { setValue(lastSegment); setError(null); };

  const commit = () => {
    if (pending || renaming.current) return;
    const next = slugify(value);
    if (!next) {
      setError(value.trim() ? 'Use letters or numbers in the address' : "Address can't be empty");
      return;
    }
    if (next === lastSegment) { revert(); return; }
    const fullSlug = parentSlug ? `${parentSlug}/${next}` : next;
    const newPath = `content/${fullSlug}.md`;
    const folder = `content/${fullSlug}`;
    if (existingPaths.has(newPath) || takenAddresses.has(`/${fullSlug}`)) { setError('Another page has that address'); return; }
    if (collections.some((c) => c.contentPath === folder || c.contentPath.startsWith(`${folder}/`) || folder.startsWith(`${c.contentPath}/`))) {
      setError('A collection uses that address');
      return;
    }
    setError(null);
    setValue(next);
    setPending({ next, fullSlug });
  };

  const confirm = (keepOldAddress: boolean) => {
    if (!pending) return;
    const { next, fullSlug } = pending;
    if (holdChanges) {
      // The file is renamed when the page is updated, so the held edits and the new address
      // go live together.
      setPending(null);
      setValue(next);
      setError(null);
      onSlugChange?.(fullSlug);
      return;
    }
    const openedAt = pathname;
    setPending(null);
    renaming.current = true;
    let renameFailure: string | null = null;
    void commitMove({
      saveFailedMessage: "Your changes couldn't be saved, so the address wasn't changed.",
      // Unsaved edits would otherwise be written to the old path after the file moves.
      saveFirst: editor ? () => editor.triggerSave() : undefined,
      move: async () => {
        const result = await renamePage(siteId, filePath, fullSlug, keepOldAddress);
        if (!result.success) {
          renameFailure = result.error ?? "Couldn't change the address";
          throw new Error(renameFailure);
        }
      },
      isStillHere: () => pathnameRef.current === openedAt,
      follow: () => navigate(`/sites/${siteId}/edit/content/${fullSlug}`, { replace: true }),
    }).catch((failure: Error) => {
      revert();
      // The page's own refusal reads best next to the field. The store already toasts a crash.
      if (renameFailure) setError(renameFailure);
      else toast.error(failure.message);
    }).finally(() => { renaming.current = false; });
  };

  const label = node.menuTitle || node.title;

  return (
    <div className="space-y-1.5">
      <Label htmlFor="page-address-input">Address</Label>
      <div className="flex items-center rounded-md border bg-background focus-within:ring-[3px] focus-within:ring-ring/50">
        <span className="whitespace-nowrap pl-3 text-sm text-muted-foreground">{prefix}</span>
        <Input
          id="page-address-input"
          aria-invalid={!!error}
          aria-describedby={error ? 'page-address-error' : undefined}
          className="border-0 pl-0 shadow-none focus-visible:ring-0"
          value={value}
          onChange={(event) => { setValue(event.target.value); setError(null); }}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') { event.preventDefault(); commit(); }
            if (event.key === 'Escape') revert();
          }}
        />
      </div>
      {error && <p id="page-address-error" role="alert" className="text-xs text-destructive">{error}</p>}
      {pending && (
        <ConfirmMoveDialog
          open
          title={`Change the address of ${label}?`}
          description="Its address will change."
          from={`${prefix}${lastSegment}`}
          to={`${prefix}${pending.next}`}
          confirmLabel="Change address"
          affectedCount={countDescendants(node)}
          showKeepOldAddress={!holdChanges}
          onCancel={() => { setPending(null); revert(); }}
          onConfirm={({ keepOldAddress }) => confirm(keepOldAddress)}
        />
      )}
    </div>
  );
}
