import { initMotionToggle } from "./motion";
import { initScheme } from "./scheme";
import { initCircadian } from "./circadian";
import { initNav } from "./nav";
import { initProgressDrop } from "./progress";
import { initPageTransition } from "./page-transition";
import { initSearch } from "./search";
import { initSince } from "./since";
import { initControlCenter } from "./control-center";
import { initShortcuts } from "./shortcuts";
import { initImageCursor } from "./image-cursor";
import {
  initImagePlaceholdersGlobal,
  initImagePlaceholdersPage,
} from "./image-placeholder";
import { initTooltip } from "./tooltip";
import { initMoteGlobal, initMotePage } from "./mote";
import { initFootprints, recordCurrentVisit } from "./footprints";
import { initUserMenu } from "./user";
import { initMusicPlayer } from "./music-player";
import { initSwup } from "./swup";
import { animatePageEnter } from "./animation/mote-motion";

export function initSite() {
  initMotionToggle();
  initScheme();
  initCircadian();
  const nav = initNav();
  initSearch();
  const progress = initProgressDrop();
  initPageTransition();
  initImagePlaceholdersGlobal();
  initMoteGlobal();
  initFootprints();
  initUserMenu();
  const music = initMusicPlayer();
  const imageCursor = initImageCursor();
  const tooltip = initTooltip();

  let help: ReturnType<typeof initShortcuts> = null;
  const controlCenter = initControlCenter(() => help?.open());
  const openControlCenter = () =>
    controlCenter?.open(document.querySelector<HTMLElement>("[data-cc-open]"));
  help = initShortcuts(openControlCenter);

  let cleanups: Array<() => void> = [];

  const teardownPage = () => {
    imageCursor?.hide();
    tooltip?.hide();
    music?.close();
    cleanups.forEach((fn) => fn());
    cleanups = [];
  };

  const mountPage = (isSwupVisit = false) => {
    teardownPage();
    nav?.syncPage();
    progress.refresh();
    initSince();
    recordCurrentVisit();
    cleanups.push(initImagePlaceholdersPage());
    cleanups.push(initMotePage());
    if (isSwupVisit) {
      cleanups.push(animatePageEnter());
    }

    const article = document.querySelector<HTMLElement>("[data-article-body]");
    if (
      article?.closest('#main:not([data-link-preview="false"])') &&
      article.querySelector("a[href]") &&
      matchMedia("(hover: hover) and (pointer: fine)").matches
    ) {
      void import("./link-preview").then(({ initLinkPreviews }) => {
        if (!article.isConnected) return;
        cleanups.push(initLinkPreviews(article, swup?.preload));
      });
    }
    const toc = document.querySelector<HTMLElement>("[data-toc]");
    if (article && toc) {
      void import("./toc").then(({ initToc }) => {
        if (!article.isConnected || !toc.isConnected) return;
        cleanups.push(initToc(article, toc));
      });
    }
  };

  const swup = initSwup(() => mountPage(true), teardownPage);
  mountPage(false);
}
