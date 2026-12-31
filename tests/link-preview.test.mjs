import assert from "node:assert/strict";
import { test } from "node:test";
import {
  previewHtml,
  previewPosition,
  previewUrl,
} from "../src/scripts/link-preview.ts";
import { isSitePage } from "../src/scripts/url.ts";

const current = new URL("https://blog.example/writing/reading/");

test("preview accepts custom permalinks and skips non-content destinations", () => {
  assert.equal(
    previewUrl("../next#chapter", current)?.href,
    "https://blog.example/writing/next#chapter",
  );
  assert.equal(previewUrl("/notes.html", current)?.pathname, "/notes.html");
  for (const href of [
    "",
    "#intro",
    "/writing/reading",
    "/writing/reading/#end",
    "/other?language=en",
    "/other?preview=true",
    "/login",
    "/logout",
    "/console/posts",
    "/uc/profile",
    "/apis/content",
    "/upload/file",
    "/themes/site",
    "/photo.AVIF",
    "/report.pdf",
    "/files/data.zip",
    "//other.example/post",
    "https://blog.example:8888/post",
    "https://name@blog.example/post",
    "http://[",
    "mailto:author@example.org",
    "javascript:void(0)",
  ]) {
    assert.equal(previewUrl(href, current), null, href);
  }
  // Preview restrictions must not break Swup navigation to filtered lists.
  assert.ok(isSitePage(new URL("/moments?tag=life", current), current.origin));
});

test("Swup owns the request, including cache misses, cancellation and redirects", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", () => {
    assert.fail("Swup already handles this request");
  });
  const url = new URL("/article#more", current);
  const controller = new AbortController();
  const read = (result) =>
    previewHtml(url, controller.signal, async (href) => {
      assert.equal(href, url.href);
      return result;
    });
  const page = { url: "/article", html: "<main>Post</main>" };
  assert.equal(await read(page), page.html);
  assert.equal(await read(undefined), null);
  assert.equal(await read({ ...page, url: "/login" }), null);
  assert.equal(
    await read({ ...page, url: "https://other.example/article" }),
    null,
  );
  const pending = read(page);
  controller.abort();
  assert.equal(await pending, null);
  assert.equal(fetch.mock.callCount(), 0);
});

test("without Swup only successful same-origin HTML can supply a preview", async (t) => {
  const url = new URL("/another", current);
  const { signal } = new AbortController();
  let status = 200;
  let type = "text/html; charset=utf-8";
  t.mock.method(globalThis, "fetch", async (input, options) => {
    assert.equal(input.href, url.href);
    assert.equal(options.mode, "same-origin");
    assert.equal(options.redirect, "error");
    assert.equal(options.signal, signal);
    return new Response("post", { status, headers: { "Content-Type": type } });
  });
  assert.equal(await previewHtml(url, signal), "post");
  status = 404;
  assert.equal(await previewHtml(url, signal), null);
  status = 200;
  type = "application/pdf";
  assert.equal(await previewHtml(url, signal), null);
});

test("preview stays clear of the link and flips or clamps at viewport edges", () => {
  const viewport = { width: 840, height: 500 };
  const card = { width: 346, height: 140 };
  const link = { top: 200, bottom: 225, left: 380, width: 80 };
  const above = previewPosition(link, card, viewport);
  assert.ok(above.top + card.height < link.top);
  assert.equal(above.left + card.width / 2, link.left + link.width / 2);
  const corner = { ...link, top: 2, bottom: 27, left: 0 };
  const below = previewPosition(corner, card, viewport);
  assert.ok(below.top > corner.bottom && below.left > 0);
  const right = previewPosition({ ...link, left: 759 }, card, viewport);
  assert.ok(right.left + card.width < viewport.width);
  assert.equal(
    previewPosition(corner, card, { ...viewport, height: 120 }),
    null,
  );
});
