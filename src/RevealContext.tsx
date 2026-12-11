import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode, RefObject } from "react";
import type { StudyState } from "./store";

export type DisplayMode = "tap" | "show" | "line";
export interface DisplaySettings {
  red: DisplayMode;
  blanks: DisplayMode;
  line: number;
}
export const defaultDisplaySettings: DisplaySettings = {
  red: "tap",
  blanks: "tap",
  line: 0.5,
};
type Subscriber = { update: (above: boolean) => void; reset: () => void };
type DisplayContextValue = {
  settings: DisplaySettings;
  study?: StudyState;
  onStudyChange?: (patch: Partial<StudyState>) => void;
  observe?: (element: HTMLElement, subscriber: Subscriber) => () => void;
};
const DisplayContext = createContext<DisplayContextValue>({
  settings: defaultDisplaySettings,
});

/** One viewport observer serves the mounted red terms and blanks. Scrolling does
 * not update the book or save preferences; only terms crossing the line repaint. */
export function StudyDisplayProvider({
  settings,
  study,
  onStudyChange,
  children,
}: {
  settings: DisplaySettings;
  study?: StudyState;
  onStudyChange: (patch: Partial<StudyState>) => void;
  children: ReactNode;
}) {
  const subscribers = useRef(new Map<HTMLElement, Subscriber>());
  const observer = useRef<IntersectionObserver | null>(null);
  const farObserver = useRef<IntersectionObserver | null>(null);
  const fraction = Math.max(0.2, Math.min(0.8, settings.line));
  const measure = useCallback(
    (element: HTMLElement) => {
      const rect = element.getBoundingClientRect();
      return (
        rect.top + rect.height / 2 <= window.innerHeight * fraction &&
        rect.bottom >= -650
      );
    },
    [fraction],
  );
  const observe = useCallback(
    (element: HTMLElement, subscriber: Subscriber) => {
      subscribers.current.set(element, subscriber);
      subscriber.update(measure(element));
      observer.current?.observe(element);
      farObserver.current?.observe(element);
      return () => {
        observer.current?.unobserve(element);
        farObserver.current?.unobserve(element);
        subscribers.current.delete(element);
      };
    },
    [measure],
  );
  useLayoutEffect(() => {
    if (settings.red !== "line" && settings.blanks !== "line") return;
    const rebuild = () => {
      observer.current?.disconnect();
      const below = Math.round(window.innerHeight * (1 - fraction));
      observer.current = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            const element = entry.target as HTMLElement;
            // The midpoint rule is stable even for a multiline answer.
            subscribers.current.get(element)?.update(measure(element));
          }
        },
        { rootMargin: `650px 0px -${below}px 0px`, threshold: [0.0, 0.5, 1] },
      );
      subscribers.current.forEach((subscriber, element) => {
        observer.current!.observe(element);
        subscriber.update(measure(element));
      });
    };
    rebuild();
    window.addEventListener("resize", rebuild);
    window.visualViewport?.addEventListener("resize", rebuild);
    return () => {
      observer.current?.disconnect();
      observer.current = null;
      window.removeEventListener("resize", rebuild);
      window.visualViewport?.removeEventListener("resize", rebuild);
    };
  }, [settings.red, settings.blanks, fraction, measure]);
  useLayoutEffect(() => {
    farObserver.current = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting)
            subscribers.current.get(entry.target as HTMLElement)?.reset();
        }
      },
      { rootMargin: "650px 0px", threshold: 0 },
    );
    subscribers.current.forEach((_, element) =>
      farObserver.current!.observe(element),
    );
    return () => {
      farObserver.current?.disconnect();
      farObserver.current = null;
    };
  }, []);
  const value = useMemo(
    () => ({ settings, study, onStudyChange, observe }),
    [settings, study, onStudyChange, observe],
  );
  return (
    <DisplayContext.Provider value={value}>{children}</DisplayContext.Provider>
  );
}

export function useStudyDisplay() {
  return useContext(DisplayContext);
}

export function useSegmentVisibility(
  ref: RefObject<HTMLElement | null>,
  id: string,
  kind: "red" | "blanks",
  open: boolean,
  allVisible: boolean,
  onToggle: () => void,
) {
  const context = useStudyDisplay();
  const mode = context.settings[kind];
  const known = kind === "blanks" && Boolean(context.study?.knownBlanks[id]);
  const forced = !known && Boolean(context.study?.forceHidden[id]);
  const [above, setAbove] = useState(false);
  const [manual, setManual] = useState<boolean | undefined>();
  useLayoutEffect(() => {
    if (known || !ref.current || !context.observe) return;
    return context.observe(ref.current, {
      update: setAbove,
      reset: () => setManual(undefined),
    });
  }, [ref, context.observe, known]);
  useLayoutEffect(() => {
    setManual(undefined);
  }, [mode, allVisible, forced, known, context.settings.line]);
  const natural =
    !forced && (allVisible || mode === "show" || (mode === "line" && above));
  const plainTap = mode === "tap" && !allVisible && !forced;
  const visible = known || (plainTap
    ? open
    : (manual ?? (forced ? false : open || natural)));
  const toggle = () => {
    if (known) return;
    if (!plainTap) setManual(!visible);
    onToggle();
  };
  const toggleForced = () => {
    if (known) return;
    context.onStudyChange?.({
      forceHidden: { ...context.study?.forceHidden, [id]: !forced },
    });
  };
  return {
    visible,
    toggle,
    forced,
    known,
    toggleForced,
    bulk: allVisible && !forced && manual !== false,
    context,
  };
}
