/** Explicit allowlist: a public response must never include playback identifiers. */
export function publicLessonPreview(row: Record<string, unknown>, canWatch: boolean) {
  return {
    id: row.id, title: row.title, description: row.description,
    program_id: row.program_id, subject_id: row.subject_id, topic_id: row.topic_id,
    thumbnail_url: row.thumbnail_url, duration_seconds: row.duration_seconds,
    access_level: row.access_level, can_watch: canWatch,
  };
}