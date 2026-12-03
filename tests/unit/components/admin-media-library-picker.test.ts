import {afterEach, describe, expect, it, vi} from "vitest";

import {
  isMediaLibraryEntryOfKind,
  mediaLibraryEntryUrl,
} from "@/components/admin/shared/AdminMediaLibraryPicker";
import type {MediaLibraryRecord} from "@/shared/MediaLibrary";

function entry(
  overrides: Partial<MediaLibraryRecord> = {},
): MediaLibraryRecord {
  return {
    alt_text: null,
    content_type: "image/avif",
    created_at: "2025-01-01T00:00:00.000Z",
    decorative: false,
    filename: "photo.avif",
    format: "avif",
    height: 800,
    id: "entry-1",
    object_key: "production/media/rich-editor/items/1/photo.avif",
    size_bytes: 1024,
    url: "/media/production/media/rich-editor/items/1/photo.avif",
    width: 800,
    ...overrides,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("admin media library picker", () => {
  it("resolves a saved entry against the public media bucket", () => {
    vi.stubGlobal("window", {location: {hostname: "example.com"}});

    expect(mediaLibraryEntryUrl(entry(), "https://media.example.com/")).toBe(
      "https://media.example.com/production/media/rich-editor/items/1/photo.avif",
    );
    expect(mediaLibraryEntryUrl(entry())).toBe(
      "/media/production/media/rich-editor/items/1/photo.avif",
    );
  });

  it("keeps the local media path during local development", () => {
    vi.stubGlobal("window", {location: {hostname: "localhost"}});

    expect(mediaLibraryEntryUrl(entry(), "https://media.example.com/")).toBe(
      "/media/production/media/rich-editor/items/1/photo.avif",
    );
  });

  it("limits entries to the requested media kind", () => {
    const image = entry();
    const video = entry({content_type: "video/mp4", format: null});
    const unknown = entry({content_type: null});

    expect(isMediaLibraryEntryOfKind(image, "image")).toBe(true);
    expect(isMediaLibraryEntryOfKind(image, "video")).toBe(false);
    expect(isMediaLibraryEntryOfKind(video, "video")).toBe(true);
    expect(isMediaLibraryEntryOfKind(video, "image")).toBe(false);
    expect(isMediaLibraryEntryOfKind(unknown, "image")).toBe(false);
  });
});
