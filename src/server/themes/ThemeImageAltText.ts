import {imageAltTextForItems} from "@/server/media/alt-text";
import {feedWithImageAltText} from "@/shared/MediaAltText";

/**
 * The one seam between stored image descriptions and a theme.
 *
 * A public page renders from the same feed object that the JSON contract
 * serves, so the resolution happens on a copy: the feed that reaches a reader
 * as JSON keeps exactly the fields it had before. Every theme render path calls
 * this, so a page cannot show the title fallback where another shows the
 * description.
 */
export async function enrichThemeFeedWithImageAltText<
  T extends {items?: unknown[]},
>(database: D1Database, feed: T): Promise<T> {
  return feedWithImageAltText(
    feed,
    await imageAltTextForItems(database, feed.items ?? []),
  );
}
