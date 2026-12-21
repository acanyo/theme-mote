/**
 * Official Halo 2 Upvote tracker controller (POST /apis/api.halo.run/v1alpha1/trackers/upvote).
 * Supports both Posts (`content.halo.run` / `posts`) and Moments (`moment.halo.run` / `moments`),
 * syncs duplicate triggers on the same page, persists liked state in localStorage, and works
 * across Swup SPA visits & lazy-loaded moment lists.
 */
import { uiText } from "./i18n";
import { gsap } from "./animation/engine";
import { motionAllowed } from "./motion";
import { toast } from "./toast";
import { recordLikeFootprint } from "./footprints";

const STORAGE_KEY = "mote-upvoted";
const UPVOTE_API = "/apis/api.halo.run/v1alpha1/trackers/upvote";

const pendingKeys = new Set<string>();

function readUpvoted(): Set<string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((v): v is string => typeof v === "string"));
    }
  } catch {
    /* Storage optional */
  }
  return new Set();
}

function saveUpvoted(set: Set<string>) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(set).slice(-300)));
  } catch {
    /* Storage optional */
  }
}

function makeKey(plural: string, name: string) {
  return `${plural}:${name}`;
}

export function syncUpvotedButtons(scope: ParentNode = document) {
  const upvoted = readUpvoted();
  scope
    .querySelectorAll<HTMLButtonElement>("[data-upvote]")
    .forEach((btn) => {
      const plural = btn.dataset.upvotePlural ?? "";
      const name = btn.dataset.upvoteName ?? "";
      if (!plural || !name) return;
      const liked = upvoted.has(makeKey(plural, name));
      btn.classList.toggle("is-upvoted", liked);
      btn.setAttribute("aria-pressed", String(liked));
      btn.dataset.tip = liked
        ? uiText("已经点过赞啦", "Already liked")
        : plural === "moments"
          ? uiText("点赞这条瞬间", "Like this moment")
          : uiText("喜欢这篇文章", "Like this post");
    });
}

function findMatchingButtons(plural: string, name: string): HTMLButtonElement[] {
  return Array.from(
    document.querySelectorAll<HTMLButtonElement>("[data-upvote]"),
  ).filter(
    (btn) =>
      btn.dataset.upvotePlural === plural && btn.dataset.upvoteName === name,
  );
}

function animateHeart(btn: HTMLElement) {
  if (!motionAllowed()) return;
  const icon = btn.querySelector<SVGElement>("svg");
  if (!icon) return;
  gsap.fromTo(
    icon,
    { scale: 0.85 },
    {
      scale: 1,
      duration: 0.36,
      ease: "back.out(3.2)",
      clearProps: "transform",
    },
  );
}

export async function handleUpvoteClick(btn: HTMLButtonElement) {
  const group = btn.dataset.upvoteGroup?.trim() ?? "";
  const plural = btn.dataset.upvotePlural?.trim() ?? "";
  const name = btn.dataset.upvoteName?.trim() ?? "";
  if (!group || !plural || !name) return;

  const key = makeKey(plural, name);
  const upvoted = readUpvoted();
  if (upvoted.has(key)) {
    animateHeart(btn);
    toast(uiText("已经点过赞啦", "Already liked"), "info");
    return;
  }
  if (pendingKeys.has(key)) return;
  pendingKeys.add(key);

  const peers = findMatchingButtons(plural, name);
  const prevCounts = peers.map((el) => {
    const c = el.querySelector<HTMLElement>("[data-upvote-count]");
    return Number(c?.textContent?.trim() ?? "0") || 0;
  });

  /* Optimistic update */
  peers.forEach((el, idx) => {
    el.classList.add("is-upvoted");
    el.setAttribute("aria-pressed", "true");
    el.dataset.tip = uiText("已经点过赞啦", "Already liked");
    const c = el.querySelector<HTMLElement>("[data-upvote-count]");
    if (c) c.textContent = String(prevCounts[idx] + 1);
    animateHeart(el);
  });

  try {
    const res = await fetch(UPVOTE_API, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ group, plural, name }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    upvoted.add(key);
    saveUpvoted(upvoted);
    const momentEl = btn.closest<HTMLElement>(".moment");
    const likePath =
      momentEl?.querySelector<HTMLAnchorElement>("a.moment-time, a.moment-link")?.getAttribute("href") ||
      location.pathname;
    const likeTitle =
      plural === "moments"
        ? (momentEl?.querySelector<HTMLElement>(".moment-body")?.textContent?.trim().slice(0, 48) || uiText("一条瞬间", "Moment"))
        : (document.querySelector<HTMLElement>("#main .article-title, #main h1")?.textContent?.trim() ||
            document.title.replace(/\s+[-|]\s+[^-|]+$/, "").trim() ||
            location.pathname);
    recordLikeFootprint({
      key,
      path: likePath,
      title: likeTitle,
      kind: plural === "moments" ? "moment" : "post",
    });
    toast(uiText("谢谢你的喜欢", "Thanks for the like"), "heart");
  } catch {
    /* Rollback optimistic state */
    peers.forEach((el, idx) => {
      el.classList.remove("is-upvoted");
      el.setAttribute("aria-pressed", "false");
      el.dataset.tip = plural === "moments" ? uiText("点赞这条瞬间", "Like this moment") : uiText("喜欢这篇文章", "Like this post");
      const c = el.querySelector<HTMLElement>("[data-upvote-count]");
      if (c) c.textContent = String(prevCounts[idx]);
    });
    toast(uiText("点赞失败，请稍后重试", "Could not like. Try again later."), "warn");
  } finally {
    pendingKeys.delete(key);
  }
}
