import {useState} from "react";
import {ImageIcon, PencilIcon, Trash2Icon} from "lucide-react";

import {Button} from "@/components/ui/button";
import AdminConfirmDialog from "@/components/admin/shared/AdminConfirmDialog";
import AdminDialog from "@/components/admin/shared/AdminDialog";
import ImageDescriptionEditor from "@/components/admin/shared/ImageDescriptionEditor";
import {showToast} from "@/client/ToastUtils";
import {ADMIN_URLS, humanFileSize, urlJoinWithRelative} from "@/shared/StringUtils";
import type {AiTaskState} from "@/shared/AiSettings";
import type {MediaLibraryRecord} from "@/shared/MediaLibrary";

interface Props {
  altTextAvailability?: AiTaskState;
  entries: MediaLibraryRecord[];
  language?: string;
  publicBucketUrl?: string;
}

async function responseJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({})) as T & {error?: string};
  if (!response.ok) {
    throw new Error(body.error ?? "The request failed.");
  }
  return body;
}

function absoluteUrl(url: string, publicBucketUrl: string): string {
  return urlJoinWithRelative(publicBucketUrl, url) ?? url;
}

function isImage(entry: MediaLibraryRecord): boolean {
  return entry.content_type?.toLowerCase().startsWith("image/") ?? false;
}

function descriptionLabel(entry: MediaLibraryRecord): string {
  if (entry.decorative) return "Decorative — nothing is read aloud";
  return entry.alt_text?.trim() || "No description yet";
}

export default function MediaLibraryApp({
  altTextAvailability,
  entries: initialEntries,
  language = "",
  publicBucketUrl = "/media/",
}: Props) {
  const [entries, setEntries] = useState(initialEntries);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<MediaLibraryRecord | null>(null);
  const [editing, setEditing] = useState<MediaLibraryRecord | null>(null);

  const remove = async (entry: MediaLibraryRecord) => {
    setBusy(true);
    try {
      await responseJson(await fetch(
        ADMIN_URLS.ajaxMediaLibraryEntry(entry.id),
        {method: "DELETE"},
      ));
      setEntries((current) => current.filter((item) => item.id !== entry.id));
      showToast("Media deleted.", "success");
    } catch (error) {
      showToast(
        error instanceof Error ? error.message : "The request failed.",
        "error",
      );
    } finally {
      setBusy(false);
    }
  };

  const applySaved = (saved: MediaLibraryRecord) => {
    // The editor keeps its own current value; the grid only needs the record.
    // `editing` is left alone so a save that finishes after the dialog closes
    // cannot reopen it.
    setEntries((current) => current.map((entry) =>
      entry.id === saved.id ? saved : entry
    ));
  };

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Every image you upload lands here. Pick one from the library when
          adding a post cover or inline image so you never re-upload the same
          file. A description saved here is read aloud wherever the image is
          reused.
        </p>
      </div>
      {entries.length === 0 ? (
        <p className="rounded-[14px] border bg-card p-5 text-sm text-muted-foreground shadow-xs">
          No media yet. Upload an image from an item editor and it will appear
          here.
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {entries.map((entry) => (
            <div
              className="group overflow-hidden rounded-[14px] border bg-card text-card-foreground shadow-xs"
              key={entry.id}
            >
              <div className="relative aspect-square w-full overflow-hidden bg-muted">
                {isImage(entry) ? (
                  <img
                    alt={entry.decorative ? "" : entry.alt_text || entry.filename}
                    className="h-full w-full object-cover"
                    loading="lazy"
                    src={absoluteUrl(entry.url, publicBucketUrl)}
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-muted-foreground">
                    <ImageIcon aria-hidden="true" className="size-8" />
                  </div>
                )}
              </div>
              <div className="p-3">
                <p className="truncate text-sm font-medium" title={entry.filename}>
                  {entry.filename}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {entry.format?.toUpperCase() ?? entry.content_type ?? "file"}
                  {entry.size_bytes !== null
                    ? ` · ${humanFileSize(entry.size_bytes)}`
                    : ""}
                </p>
                {isImage(entry) && (
                  <p
                    className={entry.alt_text || entry.decorative
                      ? "mt-2 text-xs"
                      : "mt-2 text-xs italic text-muted-foreground"}
                    title={entry.alt_text ?? undefined}
                  >
                    {descriptionLabel(entry)}
                  </p>
                )}
                {isImage(entry) && (
                  <Button
                    className="mt-2 w-full"
                    disabled={busy}
                    onClick={() => setEditing(entry)}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    <PencilIcon aria-hidden="true" /> Describe
                  </Button>
                )}
                <Button
                  className="mt-2 w-full text-destructive hover:bg-destructive/10 hover:text-destructive"
                  disabled={busy}
                  onClick={() => setDeleting(entry)}
                  size="sm"
                  type="button"
                  variant="ghost"
                >
                  <Trash2Icon aria-hidden="true" /> Delete
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
      <AdminConfirmDialog
        confirmLabel="Delete image"
        description="The uploaded file is removed permanently. Posts that already use it keep their current copy, but the file stops loading."
        onConfirm={() => {
          if (deleting) void remove(deleting);
        }}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        open={deleting !== null}
        title={`Delete “${deleting?.filename ?? ""}” from the media library?`}
      />
      <AdminDialog
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
        open={editing !== null}
        title={`Describe “${editing?.filename ?? ""}”`}
      >
        <div className="p-4">
          {editing && (
            <ImageDescriptionEditor
              availability={altTextAvailability}
              entry={editing}
              key={editing.id}
              language={language}
              onSaved={applySaved}
              scope="library"
            />
          )}
        </div>
      </AdminDialog>
    </div>
  );
}
