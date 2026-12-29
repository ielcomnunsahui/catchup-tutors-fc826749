import { expect, test } from "bun:test";
import { moveVideo } from "./video-order.ts";
const rows = ["first", "second", "latest"].map((id, index) => ({ id, sort_order: index + 1 }));
test("moving a lesson up places it first and shifts later lessons", () => {
  expect(moveVideo(rows, "latest", 1).map((row) => row.id)).toEqual(["latest", "first", "second"]);
  expect(moveVideo(rows, "latest", 1).map((row) => row.sort_order)).toEqual([1, 2, 3]);
});
test("moving down or beyond the end places the lesson last", () => {
  expect(moveVideo(rows, "first", 3).map((row) => row.id)).toEqual(["second", "latest", "first"]);
  expect(moveVideo(rows, "first", 99).map((row) => row.id)).toEqual(["second", "latest", "first"]);
});
test("filtered neighbour moves preserve hidden lessons", () => {
  expect(moveVideo(rows, "latest", rows[0].sort_order).map((row) => row.id)).toEqual(["latest", "first", "second"]);
  expect(rows.map((row) => row.id)).toEqual(["first", "second", "latest"]);
});
test("lesson positions must be positive whole numbers", () => {
  for (const position of [0, -1, 1.5, NaN]) expect(() => moveVideo(rows, "first", position)).toThrow();
});