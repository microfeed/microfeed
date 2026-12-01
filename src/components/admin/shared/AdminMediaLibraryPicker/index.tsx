import {useEffect, useState} from "react";
import {VideoIcon} from "lucide-react";

import {Button} from "@/components/ui/button";
import {
  ADMIN_URLS,
  resolvePublicBucketUrl,
  urlJoinWithRelative,
} from "@/shared/StringUtils";
import type {MediaLibraryRecord} from "@/shared/MediaLibrary";

export type AdminMediaLibraryKind = "image" | "video";

const CONTENT_TYPE_PREFIX: Record<AdminMediaLibraryKind, string> = {
  image: "image/",
  video: "video/",
};

const EMPTY_MESSAGE: Record<AdminMediaLibraryKind, string> = {
  image:
    "No images yet. Upload an image from an item editor and it will appear here.",
  video:
    "No videos yet. Upload a video from an item editor and it will appear here.",
};

export function isMediaLibraryEntryOfKind(
  entry: MediaLibraryRecord,
  kind: AdminMediaLibraryKind,
): boolean {
  return entry.content_type?.startsWith(CONTENT_TYPE_PREFIX[kind]) ?? false;
}

/**
 * Resolves a library entry to the public URL that should be written into
 * content. Entries store their R2 object key, so the same public-bucket rule
 * as a fresh upload applies.
 */
export function mediaLibraryEntryUrl(
  entry: MediaLibraryRecord,
  publicBucketUrl?: string,
): string {
  const hostname = typeof window === "undefined"
    ? ""
    : window.location.hostname;
  return urlJoinWithRelative(
    resolvePublicBucketUrl(publicBucketUrl, hostname),
    entry.object_key,
  ) ?? entry.url;
}

interface AdminMediaLibraryPickerProps {
  kind: AdminMediaLibraryKind;
  onSelect: (entry: MediaLibraryRecord) => void;
  publicBucketUrl?: string;
}

/**
 * Loads the saved media library and renders the entries of one kind as a
 * selectable grid. Mount it only while the picker is visible so each opening
 * shows freshly uploaded files.
 */
export default function AdminMediaLibraryPicker({
  kind,
  onSelect,
  publicBucketUrl,
}: AdminMediaLibraryPickerProps) {
  const [entries, setEntries] = useState<MediaLibraryRecord[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setEntries(null);
    setFailed(false);
    fetch(ADMIN_URLS.ajaxMediaLibrary(), {
      headers: {accept: "application/json"},
    })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error("The media library could not be loaded.");
        }
        const body = await response.json().catch(() => ({})) as {
          items?: MediaLibraryRecord[];
        };
        if (!active) return;
        setEntries(
          (Array.isArray(body.items) ? body.items : [])
            .filter((entry) => isMediaLibraryEntryOfKind(entry, kind)),
        );
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [attempt, kind]);

  if (failed) {
    return (
      <div className="grid gap-3">
        <p className="text-sm text-muted-foreground">
          The media library could not be loaded.
        </p>
        <div>
          <Button
            onClick={() => setAttempt((value) => value + 1)}
            size="sm"
            type="button"
            variant="outline"
          >
            Try again
          </Button>
        </div>
      </div>
    );
  }

  if (entries === null) {
    return (
      <p className="text-sm text-muted-foreground">Loading media library...</p>
    );
  }

  if (entries.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">{EMPTY_MESSAGE[kind]}</p>
    );
  }

  return (
    <div className="grid max-h-96 grid-cols-3 gap-3 overflow-y-auto">
      {entries.map((entry) => (
        <button
          aria-label={`Use ${entry.filename}`}
          className="group relative flex aspect-square w-full cursor-pointer flex-col items-center justify-center overflow-hidden rounded-md border border-border bg-muted text-muted-foreground outline-none transition hover:border-primary focus-visible:ring-2 focus-visible:ring-primary"
          key={entry.id}
          onClick={() => onSelect(entry)}
          title={entry.filename}
          type="button"
        >
          {kind === "image" ? (
            <img
              alt={entry.filename}
              className="h-full w-full object-cover"
              loading="lazy"
              src={mediaLibraryEntryUrl(entry, publicBucketUrl)}
            />
          ) : (
            <>
              <VideoIcon aria-hidden="true" className="size-6" />
              <span className="mt-1 line-clamp-2 px-2 text-xs">
                {entry.filename}
              </span>
            </>
          )}
        </button>
      ))}
    </div>
  );
}
