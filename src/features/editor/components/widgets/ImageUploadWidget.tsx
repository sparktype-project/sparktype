// src/features/editor/components/ImageUploadWidget.tsx

import type { WidgetProps } from '@rjsf/utils';
import { Button } from '@/core/components/ui/button';
import { UploadCloud, XCircle } from 'lucide-react';
import { MEMORY_CONFIG } from '@/config/editorConfig';
import { useImageUpload } from '@/features/editor/hooks/useImageUpload';

export default function ImageUploadWidget(props: WidgetProps) {
  const { id, label, value: imageRef, onChange, formContext } = props;
  const siteId = formContext.siteId as string;
  const {
    previewUrl,
    isUploading,
    usesProviderWidget,
    providerName,
    handleProviderUpload,
    handleFileSelect,
    handleRemove,
  } = useImageUpload({ siteId, label, value: imageRef, onChange });

  return (
    <div className="space-y-2">


      {previewUrl ? (
        <div className="relative w-full aspect-video bg-muted rounded-md overflow-hidden">
          <img src={previewUrl} alt={`${label} preview`} className="absolute inset-0 w-full h-full object-contain" />
          <Button
            size="icon"
            variant="destructive"
            className="absolute top-2 right-2 h-7 w-7"
            onClick={handleRemove}
            aria-label={`Remove ${label}`}
          >
            <XCircle className="h-4 w-4" />
          </Button>
        </div>
      ) : usesProviderWidget ? (
        <Button
          type="button"
          variant="outline"
          className="flex h-auto w-full flex-row items-center justify-center gap-3 rounded-lg bg-muted p-3 text-left hover:bg-muted/80"
          onClick={handleProviderUpload}
        >
          <UploadCloud className="h-8 w-8 text-muted-foreground" />
          <div>
            <p className="mb-1 text-xs text-muted-foreground">
              <span className="font-semibold">{`Upload via ${providerName}`}</span>
            </p>
            <p className="text-xs text-muted-foreground">Use your configured provider picker.</p>
          </div>
        </Button>
      ) : (
        <label
          htmlFor={id}
          className="flex flex-col items-center justify-center w-full  rounded-lg cursor-pointer bg-muted hover:bg-muted/80 p-0"
        >
          <div className="flex flex-row items-center justify-center py-3 px-0 w-full gap-3">
            <UploadCloud className="w-8 h-8  text-muted-foreground" />
            <div>
              <p className="mb-1 text-xs text-muted-foreground">
                <span className="font-semibold">Click to upload</span> or drag and drop
              </p>
              <p className="text-xs text-muted-foreground">PNG, JPG, or WEBP (Max 5MB)</p>
            </div>
          </div>
          <input
            id={id}
            type="file"
            className="hidden"
            onChange={handleFileSelect}
            accept={MEMORY_CONFIG.SUPPORTED_EXTENSIONS.join(',')}
            disabled={isUploading}
          />
        </label>
      )}


      {isUploading && <p className="text-sm text-muted-foreground">Uploading...</p>}
    </div>
  );
}
