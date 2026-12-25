import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ensureCodeBlock,
  ensureCodeBlockHead,
  isPluginManagedCodeBlock,
  syncCodeBlocksForStyle,
} from "../src/scripts/code-block.ts";

class FakeElement {
  tagName;
  className = "";
  dataset = {};
  textContent = "";
  parentElement = null;
  children = [];
  classList;

  constructor(tagName) {
    this.tagName = tagName.toUpperCase();
    this.classList = {
      contains: (cls) => this.className.split(/\s+/).includes(cls),
      add: (...cls) => {
        const set = new Set(this.className.split(/\s+/).filter(Boolean));
        cls.forEach((c) => set.add(c));
        this.className = [...set].join(" ");
      },
      toggle: (cls, force) => {
        const set = new Set(this.className.split(/\s+/).filter(Boolean));
        const has = set.has(cls);
        const next = force === undefined ? !has : Boolean(force);
        if (next) set.add(cls);
        else set.delete(cls);
        this.className = [...set].join(" ");
        return next;
      },
    };
  }

  append(...nodes) {
    for (const node of nodes) {
      if (node.parentElement) node.remove();
      node.parentElement = this;
      this.children.push(node);
    }
  }

  prepend(...nodes) {
    for (const node of [...nodes].reverse()) {
      if (node.parentElement) node.remove();
      node.parentElement = this;
      this.children.unshift(node);
    }
  }

  replaceWith(node) {
    if (!this.parentElement) return;
    const idx = this.parentElement.children.indexOf(this);
    if (idx >= 0) {
      node.parentElement = this.parentElement;
      this.parentElement.children[idx] = node;
      this.parentElement = null;
    }
  }

  remove() {
    if (!this.parentElement) return;
    this.parentElement.children = this.parentElement.children.filter(
      (c) => c !== this,
    );
    this.parentElement = null;
  }

  closest(selector) {
    const tag = selector.toUpperCase();
    let cur = this;
    while (cur) {
      if (cur.tagName === tag) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  matchesSingle(sel) {
    if (sel.startsWith(".")) return this.classList.contains(sel.slice(1));
    return this.tagName === sel.toUpperCase();
  }

  querySelector(selector) {
    if (selector.startsWith(":scope > ")) {
      const target = selector.slice(":scope > ".length);
      return this.children.find((c) => c.matchesSingle(target)) ?? null;
    }
    for (const child of this.children) {
      if (child.matchesSingle(selector)) return child;
      const deep = child.querySelector(selector);
      if (deep) return deep;
    }
    return null;
  }

  querySelectorAll(selector) {
    const parts = selector.trim().split(/\s+/);
    const last = parts[parts.length - 1];
    const results = [];
    const walk = (node) => {
      for (const child of node.children) {
        if (child.matchesSingle(last)) results.push(child);
        walk(child);
      }
    };
    walk(this);
    return results;
  }
}

function setupDoc() {
  globalThis.document = {
    createElement: (tag) => new FakeElement(tag),
  };
}

test("detects Shiki plugin-managed code blocks", () => {
  const shiki = new FakeElement("shiki-code");
  const pre = new FakeElement("pre");
  shiki.append(pre);
  assert.equal(isPluginManagedCodeBlock(pre), true);

  const prose = new FakeElement("div");
  const plainPre = new FakeElement("pre");
  prose.append(plainPre);
  assert.equal(isPluginManagedCodeBlock(plainPre), false);
});

test("wraps pre idempotently, lifts language, and toggles frost header bar", () => {
  setupDoc();
  const prose = new FakeElement("div");
  prose.className = "prose";
  const pre = new FakeElement("pre");
  const code = new FakeElement("code");
  code.className = "language-typescript";
  pre.append(code);
  prose.append(pre);

  const block = ensureCodeBlock(pre);
  assert.equal(block.className, "code-block");
  assert.equal(block.dataset.lang, "typescript");
  assert.equal(pre.dataset.lang, undefined);
  assert.equal(ensureCodeBlock(pre), block);

  const copyBtn = new FakeElement("button");
  copyBtn.className = "code-copy-btn";
  block.append(copyBtn);

  // Switch to frost style -> creates header bar and moves copy button into it
  syncCodeBlocksForStyle(true, prose);
  const head = ensureCodeBlockHead(block);
  assert.equal(head.querySelector(".code-block-lang")?.textContent, "typescript");
  assert.equal(copyBtn.parentElement, head);

  // Switch back to minimal style -> restores copy button to .code-block and removes header bar
  syncCodeBlocksForStyle(false, prose);
  assert.equal(block.querySelector(":scope > .code-block-head"), null);
  assert.equal(copyBtn.parentElement, block);
});
