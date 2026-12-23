const MARKER = /^\[\[?toc\]\]?\s*$/i;

/** True for a paragraph whose whole text is `[TOC]` / `[[toc]]` (claimed by the paragraph handler). */
export const isTocMarker = (text: string): boolean => MARKER.test(text);
