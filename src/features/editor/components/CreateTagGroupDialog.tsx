// src/features/editor/components/CreateTagGroupDialog.tsx

import { useState, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAppStore } from '@/core/state/useAppStore';
import { getCollections } from '@/core/services/collections.service';
import type { TagGroup } from '@/core/types';

// UI Components
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/core/components/ui/dialog';
import { Button } from '@/core/components/ui/button';
import { Input } from '@/core/components/ui/input';
import { Label } from '@/core/components/ui/label';
import { Textarea } from '@/core/components/ui/textarea';
import { Checkbox } from '@/core/components/ui/checkbox';

interface CreateTagGroupDialogProps {
  siteId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export default function CreateTagGroupDialog({ siteId, open, onOpenChange }: CreateTagGroupDialogProps) {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [selectedCollections, setSelectedCollections] = useState<string[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const getSiteById = useAppStore(state => state.getSiteById);
  const createTagGroup = useAppStore(state => state.createTagGroup);
  const siteData = getSiteById(siteId);

  const collections = useMemo(() => siteData ? getCollections(siteData.manifest) : [], [siteData]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!name.trim()) return;

    setIsSubmitting(true);

    try {
      const tagGroupData: Omit<TagGroup, 'id'> = {
        name: name.trim(),
        description: description.trim() || undefined,
        applicableCollections: selectedCollections,
        settings: {}
      };

      const created = await createTagGroup(siteId, tagGroupData);

      // Reset form
      setName('');
      setDescription('');
      setSelectedCollections([]);
      onOpenChange(false);
      if (created) navigate(`/sites/${siteId}/taggroups/${created.id}`);
    } catch {
      // Error handling is done in the store
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCollectionToggle = (collectionId: string, checked: boolean) => {
    if (checked) {
      setSelectedCollections(prev => [...prev, collectionId]);
    } else {
      setSelectedCollections(prev => prev.filter(id => id !== collectionId));
    }
  };

  const handleCancel = () => {
    setName('');
    setDescription('');
    setSelectedCollections([]);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[500px]">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>Create tag group</DialogTitle>
            <DialogDescription>
              Create a new tag group that can be applied to specific collections. Tags in this group will appear in the sidebar when editing content from the selected collections.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 py-4">
            <div className="grid gap-2">
              <Label htmlFor="name">Name</Label>
              <Input
                id="name"
                placeholder="e.g. Blog Tags, Product Categories"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>

            <div className="grid gap-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="description">Description</Label>
                <span className="text-xs text-muted-foreground">Optional</span>
              </div>
              <Textarea
                id="description"
                placeholder="Optional description of this tag group"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={2}
              />
            </div>

            <div className="grid gap-2">
              <Label>Used by</Label>

              {collections.length === 0 ? (
                <div className="space-y-2 rounded-md border bg-muted/50 p-3 text-sm text-muted-foreground">
                  <p>
                    You have no collections yet. Make one first, then choose it here. You can also add it to this group later.
                  </p>
                  <Link
                    to={`/sites/${siteId}/collections`}
                    className="font-medium text-foreground underline hover:no-underline"
                  >
                    Go to Collections
                  </Link>
                </div>
              ) : (
                <div className="space-y-2 max-h-32 overflow-y-auto border rounded-md p-2">
                  {collections.map((collection) => (
                    <div key={collection.id} className="flex items-center space-x-2">
                      <Checkbox
                        id={`collection-${collection.id}`}
                        checked={selectedCollections.includes(collection.id)}
                        onCheckedChange={(checked) => handleCollectionToggle(collection.id, !!checked)}
                      />
                      <Label htmlFor={`collection-${collection.id}`} className="text-sm font-normal cursor-pointer">
                        {collection.name}
                      </Label>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={handleCancel}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting || !name.trim()}>
              {isSubmitting ? 'Creating...' : 'Create tag group'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
