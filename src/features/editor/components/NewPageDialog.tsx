// src/features/editor/components/NewPageDialog.tsx

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom'; // Import the navigate hook
import { useAppStore } from '@/core/state/useAppStore';
import { slugify } from '@/core/libraries/utils';
import { toast } from 'sonner';
import yaml from 'js-yaml';

// UI & Type Imports
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger, DialogClose } from "@/core/components/ui/dialog";
import { Button } from "@/core/components/ui/button";
import { Input } from "@/core/components/ui/input";
import { Label } from "@/core/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/core/components/ui/select";
import { FileText, LayoutList, Plus } from 'lucide-react';
import { type MarkdownFrontmatter } from '@/core/types';
import { DEFAULT_PAGE_LAYOUT_PATH } from '@/config/editorConfig';
import { cleanPageAddress, isSlugTaken } from '@/core/services/collectionPage.service';
import { getCollections } from '@/core/services/collections.service';
import CreateCollectionDialog from '@/features/editor/components/CreateCollectionDialog';

type PageKind = 'page' | 'collection';

interface NewPageDialogProps {
  siteId: string;
  /** The element that opens the dialog. Omit when the dialog is controlled with `open`. */
  children?: ReactNode;
  onComplete?: () => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Preselect the collection page kind and a collection, used from a collection screen. */
  initial?: { kind: 'collection'; collectionId: string };
}

export default function NewPageDialog({ siteId, children, onComplete, open, onOpenChange, initial }: NewPageDialogProps) {
  const navigate = useNavigate(); // Use the navigate hook for routing
  const [internalOpen, setInternalOpen] = useState(false);
  const isOpen = open ?? internalOpen;
  const [kind, setKind] = useState<PageKind>('page');
  const [title, setTitle] = useState('');
  const [collectionId, setCollectionId] = useState('');
  const [collectionTitle, setCollectionTitle] = useState('');
  const [address, setAddress] = useState('');
  const [addressEdited, setAddressEdited] = useState(false);
  const [createCollectionOpen, setCreateCollectionOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const pageCardRef = useRef<HTMLDivElement>(null);
  const collectionCardRef = useRef<HTMLDivElement>(null);
  const appliedInitialRef = useRef<string | null>(null);
  const hasAutoFocusedTitleRef = useRef(false);

  const site = useAppStore((state) => state.getSiteById(siteId));
  const { addOrUpdateContentFile, createCollectionPage } = useAppStore.getState();
  const collections = useMemo(
    () => (site?.manifest ? getCollections(site.manifest) : []),
    [site],
  );

  useEffect(() => {
    if (!isOpen) {
      hasAutoFocusedTitleRef.current = false;
      return;
    }
    if (kind === 'page') hasAutoFocusedTitleRef.current = true;
  }, [isOpen, kind]);

  useEffect(() => {
    if (!isOpen) {
      appliedInitialRef.current = null;
      return;
    }
    if (initial?.kind !== 'collection') return;
    if (appliedInitialRef.current === initial.collectionId) return;
    const target = collections.find((collection) => collection.id === initial.collectionId);
    if (!target) return;

    appliedInitialRef.current = initial.collectionId;
    let candidate = target.id;
    let suffix = 2;
    while (isSlugTaken({ manifest: site?.manifest, contentFiles: site?.contentFiles }, candidate)) {
      candidate = `${target.id}-${suffix}`;
      suffix += 1;
    }
    setKind('collection');
    setCollectionId(target.id);
    setCollectionTitle(target.name);
    setAddress(candidate);
    setAddressEdited(false);
  }, [isOpen, initial?.kind, initial?.collectionId, collections]);

  useEffect(() => {
    if (kind !== 'collection' || collections.length === 0) return;
    if (collectionId && collections.some((collection) => collection.id === collectionId)) return;

    const first = collections[0];
    setCollectionId(first.id);
    setCollectionTitle(first.name);
    if (!addressEdited) setAddress(slugify(first.name));
  }, [kind, collections, collectionId, addressEdited]);

  const selectKind = (next: PageKind) => {
    setKind(next);
    if (next === 'collection' && collections.length > 0 && !collectionId) {
      const first = collections[0];
      setCollectionId(first.id);
      setCollectionTitle(first.name);
      setAddress(slugify(first.name));
      setAddressEdited(false);
    }
  };

  const handleRadioKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        event.preventDefault();
        selectKind('collection');
        collectionCardRef.current?.focus();
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        event.preventDefault();
        selectKind('page');
        pageCardRef.current?.focus();
        break;
      default:
        break;
    }
  };

  const handleOpenChange = (next: boolean) => {
    setInternalOpen(next);
    onOpenChange?.(next);
    if (!next) {
      setKind('page');
      setTitle('');
      setCollectionId('');
      setCollectionTitle('');
      setAddress('');
      setAddressEdited(false);
      setCreateCollectionOpen(false);
      setIsSubmitting(false);
    }
  };

  const handleCollectionChange = (nextId: string) => {
    setCollectionId(nextId);
    const collection = collections.find((candidate) => candidate.id === nextId);
    if (collection) {
      setCollectionTitle(collection.name);
      setAddress(slugify(collection.name));
      setAddressEdited(false);
    }
  };

  const handleCollectionTitleChange = (value: string) => {
    setCollectionTitle(value);
    if (!addressEdited) setAddress(slugify(value));
  };

  const trimmedAddress = address.trim();
  const cleanedAddress = kind === 'collection' && trimmedAddress !== '' ? cleanPageAddress(trimmedAddress) : '';
  const slashInvalid = kind === 'collection' && cleanedAddress === null;
  const effectiveAddress = cleanedAddress ?? '';
  const addressTaken =
    kind === 'collection' &&
    effectiveAddress !== '' &&
    isSlugTaken({ manifest: site?.manifest, contentFiles: site?.contentFiles }, effectiveAddress);
  const collectionInvalid =
    kind === 'collection' &&
    (collections.length === 0 ||
      !collectionId ||
      !collectionTitle.trim() ||
      !trimmedAddress ||
      effectiveAddress === '' ||
      addressTaken);

  const handleCreatePage = async (e?: React.FormEvent) => {
    e?.preventDefault();

    if (kind === 'collection') {
      if (collectionInvalid) return;
      setIsSubmitting(true);
      try {
        const result = await createCollectionPage(siteId, {
          collectionId,
          title: collectionTitle.trim(),
          slug: effectiveAddress,
        });
        if (!result.ok) {
          if (result.reason === 'address-taken') {
            toast.error(`A page at /${effectiveAddress} already exists. Choose another address.`);
          } else if (result.reason === 'no-such-collection') {
            toast.error('That collection no longer exists.');
          } else {
            toast.error('Failed to create page.');
          }
          setIsSubmitting(false);
          return;
        }
        toast.success(`Page "${collectionTitle.trim()}" created!`);
        handleOpenChange(false);
        onComplete?.();
        navigate(`/sites/${siteId}/edit/content/${result.slug}`);
      } catch (error) {
        toast.error(`Failed to create page: ${(error as Error).message}`);
        setIsSubmitting(false);
      }
      return;
    }

    if (!title.trim()) {
      toast.error("Page title cannot be empty.");
      return;
    }
    setIsSubmitting(true);
    const slug = slugify(title);
    const filePath = `content/${slug}.md`;

    if (isSlugTaken({ manifest: site?.manifest, contentFiles: site?.contentFiles }, slug)) {
      toast.error(`A page with the slug "${slug}" already exists.`);
      setIsSubmitting(false);
      return;
    }

    const frontmatter: MarkdownFrontmatter = {
      title: title.trim(),
      layout: DEFAULT_PAGE_LAYOUT_PATH,
      date: new Date().toISOString().split('T')[0],
      // New content starts as a draft; the first page of a new site is made the published
      // homepage by the content store so the site is never stuck.
      published: false,
    };

    const initialContent = `---\n${yaml.dump(frontmatter)}---\n\nStart writing your content here.\n`;

    try {
      const success = await addOrUpdateContentFile(siteId, filePath, initialContent);
      if (success) {
        toast.success(`Page "${title}" created!`);
        handleOpenChange(false);
        onComplete?.();

        // --- CHANGE: Use navigate to redirect to the new page's editor ---
        navigate(`/sites/${siteId}/edit/content/${slug}`);
      } else {
        throw new Error("Failed to update manifest or save file.");
      }
    } catch (error) {
      toast.error(`Failed to create page: ${(error as Error).message}`);
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <Dialog open={isOpen} onOpenChange={handleOpenChange}>
        {children && <DialogTrigger asChild>{children}</DialogTrigger>}
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>Create a new page</DialogTitle>
            <DialogDescription>
              Give your new page a title. You can add content and change settings later.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreatePage}>
            <div className="grid gap-4 py-4">
              <div
                role="radiogroup"
                aria-label="Page kind"
                className="grid gap-3 sm:grid-cols-2"
                onKeyDown={handleRadioKeyDown}
              >
                <div
                  ref={pageCardRef}
                  role="radio"
                  aria-label="Page"
                  aria-checked={kind === 'page'}
                  tabIndex={kind === 'page' ? 0 : -1}
                  onClick={() => selectKind('page')}
                  onKeyDown={(event) => {
                    if (event.key === ' ' || event.key === 'Enter') {
                      event.preventDefault();
                      selectKind('page');
                    }
                  }}
                  className={`cursor-pointer rounded-lg border p-3 transition-colors ${
                    kind === 'page'
                      ? 'border-foreground ring-1 ring-foreground'
                      : 'border-border hover:border-foreground/40'
                  }`}
                >
                  <FileText className="h-4 w-4" aria-hidden="true" />
                  <p className="mt-2 font-medium">Page</p>
                  <p className="mt-1 text-sm text-muted-foreground">Text, images and cards.</p>
                </div>
                <div
                  ref={collectionCardRef}
                  role="radio"
                  aria-label="Collection page"
                  aria-checked={kind === 'collection'}
                  tabIndex={kind === 'collection' ? 0 : -1}
                  onClick={() => selectKind('collection')}
                  onKeyDown={(event) => {
                    if (event.key === ' ' || event.key === 'Enter') {
                      event.preventDefault();
                      selectKind('collection');
                    }
                  }}
                  className={`cursor-pointer rounded-lg border p-3 transition-colors ${
                    kind === 'collection'
                      ? 'border-foreground ring-1 ring-foreground'
                      : 'border-border hover:border-foreground/40'
                  }`}
                >
                  <LayoutList className="h-4 w-4" aria-hidden="true" />
                  <p className="mt-2 font-medium">Collection page</p>
                  <p className="mt-1 text-sm text-muted-foreground">Lists the items of a collection.</p>
                </div>
              </div>

              {kind === 'page' ? (
                <div className="space-y-1">
                  <Label htmlFor="title">Page title</Label>
                  <Input
                    id="title"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g., About us"
                    autoFocus={!hasAutoFocusedTitleRef.current}
                  />
                </div>
              ) : collections.length === 0 ? (
                <div className="space-y-3 rounded-md border p-3">
                  <p className="text-sm text-muted-foreground">You have no collections yet.</p>
                  <Button type="button" variant="outline" onClick={() => setCreateCollectionOpen(true)}>
                    New collection
                  </Button>
                </div>
              ) : (
                <>
                  <div className="space-y-1">
                    <Label htmlFor="collection-select">Collection</Label>
                    <Select value={collectionId} onValueChange={handleCollectionChange}>
                      <SelectTrigger id="collection-select" aria-label="Collection" className="w-full">
                        <SelectValue placeholder="Choose a collection" />
                      </SelectTrigger>
                      <SelectContent>
                        {collections.map((collection) => (
                          <SelectItem key={collection.id} value={collection.id}>
                            {collection.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="collection-title">Title</Label>
                    <Input
                      id="collection-title"
                      value={collectionTitle}
                      onChange={(e) => handleCollectionTitleChange(e.target.value)}
                      placeholder="e.g., Latest news"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="collection-address">Address</Label>
                    <Input
                      id="collection-address"
                      value={address}
                      onChange={(e) => {
                        setAddress(e.target.value);
                        setAddressEdited(true);
                      }}
                      placeholder="e.g., news"
                      aria-invalid={slashInvalid || addressTaken || undefined}
                      aria-describedby={slashInvalid || addressTaken ? 'collection-address-error' : undefined}
                    />
                    {slashInvalid ? (
                      <p id="collection-address-error" role="alert" className="text-sm text-destructive">
                        Address can&apos;t contain a slash.
                      </p>
                    ) : addressTaken ? (
                      <p id="collection-address-error" role="alert" className="text-sm text-destructive">
                        A page at /{effectiveAddress} already exists. Choose another address.
                      </p>
                    ) : null}
                  </div>
                </>
              )}
            </div>
            <DialogFooter>
              <DialogClose asChild><Button type="button" variant="outline">Cancel</Button></DialogClose>
              <Button
                type="submit"
                disabled={isSubmitting || (kind === 'collection' ? collectionInvalid : !title.trim())}
              >
                {isSubmitting ? 'Creating...' : <><Plus className="mr-2 h-4 w-4" /> Create page</>}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      {createCollectionOpen && (
        <CreateCollectionDialog
          siteId={siteId}
          open={createCollectionOpen}
          onOpenChange={setCreateCollectionOpen}
          onCreated={() => {
            setCreateCollectionOpen(false);
            handleOpenChange(false);
          }}
        />
      )}
    </>
  );
}
