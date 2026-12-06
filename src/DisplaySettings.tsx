import type { RevealMode, RevealSettings } from "./store";
const modes: [RevealMode, string][] = [
  ["tap", "タップ"],
  ["show", "常時表示"],
  ["line", "ライン"],
];
export default function DisplaySettings({
  value,
  onChange,
}: {
  value: RevealSettings;
  onChange: (value: RevealSettings) => void;
}) {
  return (
    <div className="display-settings">
      <div className="display-presets">
        <button
          onClick={() => onChange({ ...value, red: "show", blanks: "tap" })}
        >
          赤字を表示・空欄を隠す
        </button>
        <button
          onClick={() => onChange({ ...value, red: "line", blanks: "line" })}
        >
          両方をラインで表示
        </button>
        <button
          onClick={() => onChange({ ...value, red: "tap", blanks: "tap" })}
        >
          両方をタップで表示
        </button>
      </div>
      {(
        [
          ["red", "文章中の赤字"],
          ["blanks", "空欄の解答"],
        ] as const
      ).map(([key, label]) => (
        <fieldset className="display-mode" key={key}>
          <legend>{label}</legend>
          <div role="group" aria-label={label}>
            {modes.map(([mode, name]) => (
              <button
                key={mode}
                aria-pressed={value[key] === mode}
                onClick={() => onChange({ ...value, [key]: mode })}
              >
                {name}
              </button>
            ))}
          </div>
        </fieldset>
      ))}
      <label className="line-control">
        表示するラインの高さ <b>{Math.round(value.line * 100)}%</b>
        <input
          aria-label="表示ラインの高さ"
          type="range"
          min="20"
          max="80"
          step="5"
          value={Math.round(value.line * 100)}
          onChange={(e) =>
            onChange({ ...value, line: Number(e.target.value) / 100 })
          }
        />
      </label>
      <div className="line-preview" aria-hidden="true">
        <span>答えを表示</span>
        <div style={{ top: `${value.line * 100}%` }} />
        <span>答えを隠す</span>
      </div>
      <p className="muted">
        ラインより上に来た部分を表示します。赤字ごとの例外は問題の「…」で指定できます。
      </p>
    </div>
  );
}
