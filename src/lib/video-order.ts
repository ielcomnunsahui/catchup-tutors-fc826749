/** Move one lesson to a one-based global position without duplicate positions. */
export function moveVideo<T extends { id: string; sort_order: number }>(rows: T[], id: string, position: number): T[] {
  if (!Number.isInteger(position) || position < 1) throw new Error("Choose a positive whole-number position.");
  const lesson = rows.find((row) => row.id === id);
  if (!lesson) throw new Error("This lesson no longer exists.");
  const ordered = [...rows].sort((a, b) => a.sort_order - b.sort_order).filter((row) => row.id !== id);
  ordered.splice(Math.min(position - 1, ordered.length), 0, lesson);
  return ordered.map((row, index) => ({ ...row, sort_order: index + 1 }));
}