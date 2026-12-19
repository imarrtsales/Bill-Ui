'use client';

import { useEffect, useRef } from 'react';
import { registerPagePrint } from './printSheet';

/**
 * Makes the toolbar's Print button print this page's transaction. Pass the page's own print action, or null while
 * there is nothing to print yet (still loading). The latest action is always used, so it may close over fresh state.
 */
export function usePagePrint(print: (() => void) | null) {
  const latest = useRef(print);
  useEffect(() => {
    latest.current = print;
  });
  const ready = print !== null;
  useEffect(() => {
    if (!ready) return;
    return registerPagePrint(() => latest.current?.());
  }, [ready]);
}
