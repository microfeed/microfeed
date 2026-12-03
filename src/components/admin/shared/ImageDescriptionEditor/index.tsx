import {useEffect, useState} from "react";
import {SparklesIcon} from "lucide-react";

import {showToast} from "@/client/ToastUtils";
import AdminSwitch from "@/components/admin/shared/AdminSwitch";
import {Button} from "@/components/ui/button";
import {Field, FieldDescription, FieldLabel} from "@/components/ui/field";
import {Textarea} from "@/components/ui/textarea";
import type {AiTaskState} from "@/shared/AiSettings";
import {
  MEDIA_ALT_TEXT_MAX_LENGTH,
  type ItemImageAltTextView,
} from "@/shared/MediaAltText";
import type {MediaLibraryRecord} from "@/shared/MediaLibrary";
import {ADMIN_URLS} from "@/shared/StringUtils";

interface EditorAvailability {
  /** The AI task's state, so an unavailable action explains itself up front. */
  availability?: AiTaskState;
}

interface LibraryScopeProps extends EditorAvailability {
  /** Where the record is rendered, so the editor can call the right endpoint. */
  entry: MediaLibraryRecord;
  language?: string;
  onSaved?: (entry: MediaLibraryRecord) => void;
  scope: "library";
}

interface ItemScopeProps extends EditorAvailability {
  itemId: string;
  language?: string;
  /** The image rendered by this item; absent when the item has no cover. */
  mediaUrl?: string;
  scope: "item";
}

export type ImageDescriptionEditorProps =
  | ItemScopeProps
  | LibraryScopeProps;

async function responseJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({})) as T & {error?: string};
  if (!response.ok) throw new Error(body.error ?? "The request failed.");
  return body;
}

function messageOf(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

/**
 * The one editor for an image description. It owns the draft, the save, the
 * error, and the rule that a draft is never persisted until the author saves
 * it. The two surfaces differ only in where the value lives: the media library
 * record, or one item's override.
 */
export default function ImageDescriptionEditor(
  props: ImageDescriptionEditorProps,
) {
  const {language = ""} = props;
  const itemScope = props.scope === "item";
  const itemId = itemScope ? props.itemId : "";
  const mediaUrl = itemScope ? props.mediaUrl ?? "" : props.entry.object_key;

  const [description, setDescription] = useState(
    itemScope ? "" : props.entry.alt_text ?? "",
  );
  const [decorative, setDecorative] = useState(
    itemScope ? false : props.entry.decorative,
  );
  const [libraryDescription, setLibraryDescription] = useState(
    itemScope ? "" : props.entry.alt_text ?? "",
  );
  const [override, setOverride] = useState<string | null>(null);
  const [assetDecorative, setAssetDecorative] = useState(
    itemScope ? false : props.entry.decorative,
  );
  const [assetEntryId, setAssetEntryId] = useState(
    itemScope ? "" : props.entry.id,
  );
  const [loadedFor, setLoadedFor] = useState(itemScope ? "" : mediaUrl);
  const [busy, setBusy] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!itemScope || !mediaUrl) return;
    let cancelled = false;
    setLoadedFor("");
    setError("");
    fetch(
      `${ADMIN_URLS.ajaxItemImageAltText(itemId)}?media_url=${
        encodeURIComponent(mediaUrl)
      }`,
      {headers: {accept: "application/json"}},
    )
      .then((response) => responseJson<ItemImageAltTextView>(response))
      .then((view) => {
        if (cancelled || !view.media_url) return;
        setLibraryDescription(view.asset?.alt_text ?? "");
        setAssetDecorative(Boolean(view.asset?.decorative));
        setAssetEntryId(view.asset?.id ?? "");
        setOverride(view.override);
        setDescription(view.override ?? "");
        setLoadedFor(mediaUrl);
      })
      .catch(() => {
        if (!cancelled) {
          setError(
            "Could not load the image description. Refresh to try again.",
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [itemId, itemScope, mediaUrl]);

  // Nothing is shown until the value for the current image is known, so a save
  // can never be written against the image that was replaced a moment ago.
  if (!mediaUrl || loadedFor !== mediaUrl) {
    return error
      ? <p className="text-sm text-destructive" role="alert">{error}</p>
      : null;
  }

  const save = async (altText: string) => {
    setBusy(true);
    setError("");
    try {
      if (itemScope) {
        const view = await responseJson<ItemImageAltTextView>(await fetch(
          ADMIN_URLS.ajaxItemImageAltText(itemId),
          {
            body: JSON.stringify({alt_text: altText, media_url: mediaUrl}),
            headers: {"content-type": "application/json"},
            method: "POST",
          },
        ));
        setLibraryDescription(view.asset?.alt_text ?? "");
        setAssetDecorative(Boolean(view.asset?.decorative));
        setAssetEntryId(view.asset?.id ?? "");
        setOverride(view.override);
        setDescription(view.override ?? "");
      } else {
        const saved = await responseJson<MediaLibraryRecord>(await fetch(
          ADMIN_URLS.ajaxMediaLibraryEntry(props.entry.id),
          {
            body: JSON.stringify({
              alt_text: decorative ? "" : altText,
              decorative,
            }),
            headers: {"content-type": "application/json"},
            method: "PATCH",
          },
        ));
        setDescription(saved.alt_text ?? "");
        setDecorative(saved.decorative);
        setLibraryDescription(saved.alt_text ?? "");
        setAssetDecorative(saved.decorative);
        props.onSaved?.(saved);
      }
      showToast(
        altText.trim()
          ? "Image description saved."
          : "Using the library description.",
        "success",
      );
    } catch (caught) {
      const message = messageOf(caught, "The image description could not be saved.");
      setError(message);
      showToast(message, "error", 6000);
    } finally {
      setBusy(false);
    }
  };

  const markDecorative = async (checked: boolean) => {
    if (!itemScope || !assetEntryId) return;
    setBusy(true);
    setError("");
    try {
      const saved = await responseJson<MediaLibraryRecord>(await fetch(
        ADMIN_URLS.ajaxMediaLibraryEntry(assetEntryId),
        {
          body: JSON.stringify({decorative: checked}),
          headers: {"content-type": "application/json"},
          method: "PATCH",
        },
      ));
      setAssetDecorative(saved.decorative);
      setLibraryDescription(saved.alt_text ?? "");
      showToast(
        checked
          ? "Marked decorative in the media library."
          : "Description enabled again in the media library.",
        "success",
      );
    } catch (caught) {
      const message = messageOf(caught, "The decorative marker could not be saved.");
      setError(message);
      showToast(message, "error", 6000);
    } finally {
      setBusy(false);
    }
  };

  const draft = async () => {
    setDrafting(true);
    setError("");
    try {
      const result = await responseJson<{alt_text: string}>(await fetch(
        ADMIN_URLS.ajaxAiAltText(),
        {
          body: JSON.stringify({language, media_url: mediaUrl}),
          headers: {"content-type": "application/json"},
          method: "POST",
        },
      ));
      setDescription(result.alt_text);
      if (!itemScope) setDecorative(false);
      showToast(
        result.alt_text
          ? "Draft ready. Edit it, then save."
          : "Nothing worth describing. Mark the image decorative if it is ornamental.",
        result.alt_text ? "success" : "info",
      );
    } catch (caught) {
      const message = messageOf(caught, "A draft could not be generated.");
      setError(message);
      showToast(message, "error", 6000);
    } finally {
      setDrafting(false);
    }
  };

  const unavailableReason = props.availability &&
      props.availability.status !== "ready"
    ? props.availability.reason
    : "";
  const disabled = busy || drafting;
  return (
    <div className="grid gap-4">
      <Field>
        <FieldLabel htmlFor={`image-description-${mediaUrl}`}>
          {itemScope ? "Image description" : "Description"}
        </FieldLabel>
        <FieldDescription className="text-xs">
          {itemScope
            ? `Read aloud by screen readers. Leave it empty to use the media library description${
              libraryDescription ? `: “${libraryDescription}”` : "."
            }`
            : "One sentence describing what the image shows, for people who cannot see it. Leave it empty until you can write one."}
        </FieldDescription>
        <Textarea
          autoComplete="off"
          disabled={disabled || (!itemScope && decorative)}
          id={`image-description-${mediaUrl}`}
          maxLength={MEDIA_ALT_TEXT_MAX_LENGTH}
          placeholder={libraryDescription || "Describe what the image shows"}
          rows={itemScope ? 2 : 3}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
      </Field>
      {(!itemScope || assetEntryId) && (
        <div className="grid gap-2">
          <AdminSwitch
            checked={itemScope ? assetDecorative : decorative}
            disabled={disabled}
            label={itemScope
              ? "Decorative in the media library"
              : "Decorative image"}
            onCheckedChange={(checked) => {
              if (itemScope) {
                void markDecorative(checked);
                return;
              }
              setDecorative(checked);
              if (checked) setDescription("");
            }}
          />
          <p className="text-xs text-muted-foreground">
            Mark purely ornamental images decorative so no filler text is read
            aloud. A post can still describe it for that post alone.
          </p>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={disabled} onClick={() => void save(description)} type="button">
          {busy ? "Saving..." : "Save description"}
        </Button>
        <Button
          disabled={disabled || Boolean(unavailableReason)}
          onClick={() => void draft()}
          type="button"
          variant="outline"
        >
          <SparklesIcon aria-hidden="true" />
          {drafting ? "Drafting..." : "Draft with AI"}
        </Button>
        {itemScope && override !== null && (
          <Button
            disabled={disabled}
            onClick={() => void save("")}
            type="button"
            variant="ghost"
          >
            Use library description
          </Button>
        )}
      </div>
      {unavailableReason && (
        <p className="text-xs text-muted-foreground">{unavailableReason}</p>
      )}
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
    </div>
  );
}
