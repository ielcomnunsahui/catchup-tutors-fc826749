import { expect, test } from "bun:test";
import { publicLessonPreview } from "../../supabase/functions/tutorial-catalogue/preview.ts";

test("locked previews expose lesson metadata, not playback identifiers", () => {
  const result = publicLessonPreview({ id: "lesson", title: "Quadratics", access_level: "premium", provider_id: "private-id", provider_url: "https://private.example/video.mp4", provider: "direct", is_published: true }, false);
  expect(result.title).toBe("Quadratics");
  expect(result.can_watch).toBe(false);
  expect(result).not.toHaveProperty("provider_id");
  expect(result).not.toHaveProperty("provider_url");
  expect(result).not.toHaveProperty("provider");
});

test("playback permission comes from verified access, not the row or client", () => {
  expect(publicLessonPreview({ can_watch: true }, false).can_watch).toBe(false);
  expect(publicLessonPreview({ access_level: "premium" }, true).can_watch).toBe(true);
});