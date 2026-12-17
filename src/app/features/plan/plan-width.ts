import { afterNextRender, DestroyRef, type ElementRef, inject, signal } from '@angular/core';

/** The width a plan uses before it is measured, and in tests, where nothing is laid out. */
const fallbackWidth = 320;

/**
 * The rendered width of a plan's box in CSS px, followed as the box resizes, so the plan can
 * keep its labels and touch targets at their size in pixels. Call it in an injection context.
 */
export function planWidth(box: () => ElementRef<HTMLElement> | undefined) {
  const width = signal(fallbackWidth);
  const destroyRef = inject(DestroyRef);
  afterNextRender(() => {
    const element = box()?.nativeElement;
    if (!element) {
      return;
    }
    const measure = () => width.set(element.clientWidth || fallbackWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    destroyRef.onDestroy(() => observer.disconnect());
  });
  return width.asReadonly();
}
