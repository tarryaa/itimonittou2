import type { CSSProperties } from "react";
import { Check } from "lucide-react";
import { accentOptions, type AccentColor } from "./theme";
import "./accents.css";

type Props = {
  value?: AccentColor;
  onChange: (accent: AccentColor) => void;
};

export default function AccentPicker({ value = "indigo", onChange }: Props) {
  return (
    <div
      className="accent-options"
      role="radiogroup"
      aria-label="アクセントカラー"
      onKeyDown={(event) => {
        const current = accentOptions.findIndex(
          (option) => option.id === value,
        );
        const next =
          event.key === "ArrowRight" || event.key === "ArrowDown"
            ? (current + 1) % accentOptions.length
            : event.key === "ArrowLeft" || event.key === "ArrowUp"
              ? (current + accentOptions.length - 1) % accentOptions.length
              : event.key === "Home"
                ? 0
                : event.key === "End"
                  ? accentOptions.length - 1
                  : -1;
        if (next < 0) return;
        event.preventDefault();
        onChange(accentOptions[next].id);
        event.currentTarget
          .querySelectorAll<HTMLButtonElement>('[role="radio"]')
          [next]?.focus();
      }}
    >
      {accentOptions.map((option) => {
        const selected = option.id === value;
        return (
          <button
            type="button"
            role="radio"
            aria-label={option.label}
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            className={`accent-option${selected ? " is-selected" : ""}`}
            key={option.id}
            onClick={() => onChange(option.id)}
          >
            <span
              className="accent-swatch"
              aria-hidden="true"
              style={
                {
                  "--swatch-light": option.light,
                  "--swatch-dark": option.dark,
                } as CSSProperties
              }
            >
              {selected && <Check size={14} strokeWidth={2.5} />}
            </span>
            <span>{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
