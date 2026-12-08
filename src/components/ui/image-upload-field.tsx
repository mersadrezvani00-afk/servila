"use client";

import { useEffect, useRef, useState } from "react";
import { ImageIcon, Loader2, Upload, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/ui/toast-provider";
import { cn } from "@/lib/utils";

type ImageUploadFieldProps = {
  name: string;
  label: string;
  defaultValue?: string | null;
  previewAlt?: string;
  restaurantSlug?: string;
};

const maxFileSizeText = "PNG، JPG، WebP یا GIF تا ۵ مگابایت";

export function ImageUploadField({
  name,
  label,
  defaultValue,
  previewAlt,
  restaurantSlug,
}: ImageUploadFieldProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const hiddenInputRef = useRef<HTMLInputElement>(null);
  const [imageUrl, setImageUrl] = useState(defaultValue ?? "");
  const [previewUrl, setPreviewUrl] = useState(defaultValue ?? "");
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState("");
  const toast = useToast();

  useEffect(() => {
    return () => {
      if (previewUrl.startsWith("blob:")) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  useEffect(() => {
    const input = hiddenInputRef.current;
    const form = input?.form;
    if (!input || !form) return;

    function syncButtons() {
      const pending = Boolean(form?.querySelector("[data-image-uploading]"));
      const controls = form?.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button[type="submit"], input[type="submit"]') ?? [];
      for (const control of controls) {
        if (pending && !control.disabled) {
          control.disabled = true;
          control.setAttribute("data-waiting-for-image", "");
        } else if (!pending && control.hasAttribute("data-waiting-for-image")) {
          control.disabled = false;
          control.removeAttribute("data-waiting-for-image");
        }
      }
    }
    input.toggleAttribute("data-image-uploading", isUploading);
    syncButtons();
    return () => {
      input.removeAttribute("data-image-uploading");
      syncButtons();
    };
  }, [isUploading]);

  async function uploadFile(file: File) {
    if (!file.type.startsWith("image/")) {
      const message = "فقط فایل تصویر قابل بارگذاری است.";
      setError(message);
      toast.error(message);
      return;
    }

    const previousPreviewUrl = previewUrl;
    const localPreviewUrl = URL.createObjectURL(file);
    setPreviewUrl(localPreviewUrl);
    setError("");
    setIsUploading(true);

    try {
      const body = new FormData();
      body.append("file", file);
      if (restaurantSlug) body.append("restaurantSlug", restaurantSlug);

      const response = await fetch("/api/uploads/images", {
        method: "POST",
        body,
      });
      const payload = (await response.json()) as { url?: string; error?: string };

      if (!response.ok || !payload.url) {
        throw new Error(payload.error ?? "بارگذاری تصویر ناموفق بود.");
      }

      setImageUrl(payload.url);
      setPreviewUrl(payload.url);
      toast.success("تصویر با موفقیت بارگذاری شد.");
    } catch (uploadError) {
      const message = uploadError instanceof Error ? uploadError.message : "بارگذاری تصویر ناموفق بود.";
      setError(message);
      toast.error(message);
      setPreviewUrl(previousPreviewUrl);
    } finally {
      setIsUploading(false);
    }
  }

  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      <input name={name} ref={hiddenInputRef} type="hidden" value={imageUrl} />
      <div
        className={cn(
          "rounded-lg border border-dashed bg-background p-3 transition-colors",
          isDragging && "border-primary bg-primary/5",
        )}
        onDragLeave={(event) => {
          event.preventDefault();
          setIsDragging(false);
        }}
        onDragOver={(event) => {
          event.preventDefault();
          setIsDragging(true);
        }}
        onDrop={(event) => {
          event.preventDefault();
          setIsDragging(false);
          const file = event.dataTransfer.files.item(0);
          if (file) void uploadFile(file);
        }}
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="flex h-28 w-full items-center justify-center overflow-hidden rounded-md border bg-muted/20 sm:w-36">
            {previewUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img alt={previewAlt ?? label} className="h-full w-full object-cover" src={previewUrl} />
            ) : (
              <div className="flex flex-col items-center gap-2 text-muted-foreground">
                <ImageIcon className="size-6" />
                <span className="text-xs">تصویری انتخاب نشده</span>
              </div>
            )}
          </div>
          <div className="flex-1 space-y-3">
            <div>
              <p className="text-sm font-medium">فایل را اینجا رها کنید یا انتخاب کنید.</p>
              <p className="text-xs text-muted-foreground">{maxFileSizeText}</p>
            </div>
            <input
              ref={inputRef}
              accept="image/png,image/jpeg,image/webp,image/gif"
              aria-label={label}
              disabled={isUploading}
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void uploadFile(file);
                event.currentTarget.value = "";
              }}
              type="file"
            />
            <div className="flex flex-wrap gap-2">
              <Button disabled={isUploading} onClick={() => inputRef.current?.click()} type="button" variant="outline">
                {isUploading ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
                {isUploading ? "در حال بارگذاری" : "انتخاب تصویر"}
              </Button>
              {imageUrl ? (
                <Button
                  disabled={isUploading}
                  onClick={() => {
                    setImageUrl("");
                    setPreviewUrl("");
                    setError("");
                  }}
                  type="button"
                  variant="ghost"
                >
                  <X className="size-4" /> حذف تصویر
                </Button>
              ) : null}
            </div>
            {error ? <p className="text-xs text-destructive">{error}</p> : null}
          </div>
        </div>
      </div>
    </div>
  );
}
