import { useEffect, useState, type RefObject } from "react";
import type { BookHandle } from "./VirtualBook";
import type { AutoScrollSpeed } from "./store";

const PIXELS_PER_SECOND = 40;
const SCROLL_KEYS = ["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "];

export function useAutoScroll({
  speed,
  suspended,
  book,
  controls,
}: {
  speed: AutoScrollSpeed;
  suspended: boolean;
  book: RefObject<BookHandle | null>;
  controls: RefObject<HTMLDivElement | null>;
}) {
  const [mode, setMode] = useState<"off" | "on" | "locked">("off");
  const running = mode !== "off";
  const cycle = () => setMode((value) => {
    if (value === "off") return "on";
    return value === "on" ? "locked" : "off";
  });

  useEffect(() => {
    if (mode !== "on") return;
    function stopOnInteraction(event: Event) {
      if (event.target instanceof Node && controls.current?.contains(event.target)) return;
      setMode("off");
    }
    function stopOnScrollKey(event: KeyboardEvent) {
      if (SCROLL_KEYS.includes(event.key)) stopOnInteraction(event);
    }
    window.addEventListener("pointerdown", stopOnInteraction, true);
    window.addEventListener("click", stopOnInteraction, true);
    window.addEventListener("wheel", stopOnInteraction, { passive: true, capture: true });
    window.addEventListener("keydown", stopOnScrollKey, true);
    return () => {
      window.removeEventListener("pointerdown", stopOnInteraction, true);
      window.removeEventListener("click", stopOnInteraction, true);
      window.removeEventListener("wheel", stopOnInteraction, true);
      window.removeEventListener("keydown", stopOnScrollKey, true);
    };
  }, [mode, controls]);

  useEffect(() => {
    if (!running || suspended) return;
    let frame = 0;
    let last = performance.now();
    let distance = 0;
    function advance(now: number) {
      const elapsed = Math.max(0, Math.min(now - last, 100));
      last = now;
      if (!document.hidden && !book.current?.isRestoring()) {
        distance += (PIXELS_PER_SECOND * speed * elapsed) / 1000;
        const pixels = Math.floor(distance);
        if (pixels > 0) {
          const before = window.scrollY;
          window.scrollBy({ top: pixels, behavior: "instant" });
          distance -= pixels;
          if (window.scrollY === before) {
            const root = document.scrollingElement;
            if (root && root.scrollHeight - root.clientHeight - root.scrollTop <= 1) {
              setMode("off");
              return;
            }
          }
        }
      }
      frame = requestAnimationFrame(advance);
    }
    frame = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(frame);
  }, [book, running, speed, suspended]);

  return { mode, cycle };
}
