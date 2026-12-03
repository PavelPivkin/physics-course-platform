import assert from "node:assert/strict";
import test from "node:test";
import { catalogItemHref, catalogItemIdFromSearch, catalogListHref } from "./links.ts";

test("ссылка на задачу читается из ?item= и собирается обратно", () => {
  assert.equal(catalogItemIdFromSearch("?item=v2-03"), "v2-03");
  assert.equal(catalogItemIdFromSearch("section=mechanics&item=n-si-1"), "n-si-1");
  assert.equal(catalogItemIdFromSearch("?format=choice"), "");
  assert.equal(
    catalogItemHref("v2-03", "https://example.test/physics-course-platform/tasks/"),
    "https://example.test/physics-course-platform/tasks/?item=v2-03",
  );
  assert.equal(
    catalogListHref("https://example.test/physics-course-platform/tasks/?item=v2-03"),
    "https://example.test/physics-course-platform/tasks/",
  );
});
