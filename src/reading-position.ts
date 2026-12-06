/** The visible reading area starts below the sticky chapter bar, including iPhone safe area. */
export function readingBoundary(): number {
  return (
    (document.querySelector(".reading-bar")?.getBoundingClientRect().bottom ??
      61) + 10
  );
}
