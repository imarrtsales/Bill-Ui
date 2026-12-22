'use client';

import { useEffect } from 'react';

/**
 * Keeps every rupee amount on screen whole.
 *
 * Cards, table cells and chips cut long text with "…". That is fine for a long party name, but an amount
 * such as ₹15,35,390.00 shown as "₹15,35,3…" is wrong. This watcher finds each text that contains "₹";
 * when the box it sits in is too narrow, it scales that text down just enough to fit, never below 72% of
 * its normal size, so the "…" stays only as a last resort. It re-checks when the window is resized or the
 * page content changes, and restores the normal size as soon as there is room again.
 */
const MIN_SCALE = 0.72;
const FITTED = 'data-amount-fit';

/**
 * The box that limits the text: the parent itself or a close ancestor that clips it, otherwise the nearest
 * block around it. Null inside a scroll area (a wide table that scrolls sideways is meant to be scrolled).
 */
function limitingBox(element: HTMLElement): HTMLElement | null {
  let firstBlock: HTMLElement | null = null;
  let current: HTMLElement | null = element;
  for (let depth = 0; current && depth < 3; depth += 1) {
    const style = getComputedStyle(current);
    if (style.overflowX === 'auto' || style.overflowX === 'scroll') return null;
    if (style.display !== 'inline') {
      if (style.overflowX !== 'visible' || style.textOverflow === 'ellipsis') return current;
      firstBlock ??= current;
    }
    current = current.parentElement;
  }
  return firstBlock;
}

function amountElements(): HTMLElement[] {
  const found = new Set<HTMLElement>();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => (node.nodeValue?.includes('₹') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
  });
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (!parent || parent.closest('svg, script, style, option, .reference-sidebar, [contenteditable="true"]')) continue;
    found.add(parent);
  }
  return [...found];
}

function fitAmounts() {
  // Restore every element changed before, so each pass measures against the normal size.
  for (const element of document.querySelectorAll<HTMLElement>(`[${FITTED}]`)) {
    element.style.removeProperty('font-size');
    element.removeAttribute(FITTED);
  }
  const candidates = amountElements();
  // Read every measurement first, then write, so the browser lays the page out only once.
  const changes: Array<[HTMLElement, number]> = [];
  for (const element of candidates) {
    const box = limitingBox(element);
    if (!box?.clientWidth || box.scrollWidth <= box.clientWidth + 1) continue;
    const ratio = box.clientWidth / box.scrollWidth;
    const size = parseFloat(getComputedStyle(element).fontSize);
    if (size) changes.push([element, Math.max(size * MIN_SCALE, Math.floor(size * ratio * 0.98 * 10) / 10)]);
  }
  for (const [element, size] of changes) {
    element.style.fontSize = `${size}px`;
    element.setAttribute(FITTED, '');
  }
}

export default function AmountFit() {
  useEffect(() => {
    let frame = 0;
    let lastWidth = window.innerWidth;
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        fitAmounts();
      });
    };
    // Only text and element changes matter; our own style writes are attribute changes and are not observed.
    const mutations = new MutationObserver(schedule);
    mutations.observe(document.body, { childList: true, subtree: true, characterData: true });
    const onResize = () => {
      if (window.innerWidth === lastWidth) return;
      lastWidth = window.innerWidth;
      schedule();
    };
    window.addEventListener('resize', onResize);
    // Fonts finishing loading change text widths.
    void document.fonts?.ready.then(schedule);
    schedule();
    return () => {
      mutations.disconnect();
      window.removeEventListener('resize', onResize);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);
  return null;
}
