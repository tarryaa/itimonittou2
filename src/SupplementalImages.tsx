import { useRef, useState } from "react";
import { ImagePlus } from "lucide-react";
import type { SupplementalImage } from "./model";
import { emptyCrop, MIN_CROP_PERCENT, MIN_IMAGE_WIDTH, readSupplementalImage } from "./supplemental-image";
import "./supplemental-images.css";

const cropLabels = { top: "上", right: "右", bottom: "下", left: "左" };
const oppositeEdge = { top: "bottom", right: "left", bottom: "top", left: "right" } as const;
const cropEdges = ["top", "bottom", "left", "right"] as const;

function CroppedImage({ image, alt, preview = false }: {
  image: SupplementalImage;
  alt: string;
  preview?: boolean;
}) {
  const { top, right, bottom, left } = image.crop;
  const cropWidth = 100 - left - right;
  const cropHeight = 100 - top - bottom;
  const ratio = (image.pixelWidth * cropWidth) / (image.pixelHeight * cropHeight);
  return (
    <div
      className="supplemental-image-crop"
      style={{
        width: preview ? `min(${image.width}%, ${image.width * ratio}cqh)` : `${image.width}%`,
        aspectRatio: ratio,
      }}
    >
      <img
        src={image.src}
        alt={alt}
        loading={preview ? "eager" : "lazy"}
        decoding="async"
        style={{
          width: `${10000 / cropWidth}%`,
          height: `${10000 / cropHeight}%`,
          left: `${(-100 * left) / cropWidth}%`,
          top: `${(-100 * top) / cropHeight}%`,
        }}
      />
    </div>
  );
}

export function SupplementalFigure({ image, number }: { image: SupplementalImage; number: number }) {
  const label = image.title.trim() || `補助画像 ${number}`;
  return (
    <details className="source-table supplemental-figure">
      <summary>{image.title.trim() ? `図 · ${label}` : label}</summary>
      <CroppedImage image={image} alt={label} />
    </details>
  );
}

export function SupplementalImageEditor({ images, onChange, onLoading }: {
  images: SupplementalImage[];
  onChange: (update: (current: SupplementalImage[]) => SupplementalImage[]) => void;
  onLoading: (loading: boolean) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function add(file: File) {
    setError("");
    setLoading(true);
    onLoading(true);
    try {
      const image = await readSupplementalImage(file);
      const id = crypto.randomUUID();
      onChange((current) => [...current, {
        ...image,
        id,
        title: "",
        width: 100,
        crop: emptyCrop,
      }]);
    } catch (error) {
      setError(error instanceof Error ? error.message : "画像を読み込めませんでした。");
    } finally {
      setLoading(false);
      onLoading(false);
    }
  }

  function update(id: string, changes: Partial<SupplementalImage>) {
    onChange((current) => current.map((image) => image.id === id ? { ...image, ...changes } : image));
  }

  return (
    <section className="supplemental-image-editor" aria-label="補助画像の編集">
      <input
        ref={input}
        type="file"
        accept="image/*"
        aria-label="補助画像のファイル"
        hidden
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void add(file);
        }}
      />
      <button type="button" disabled={loading} onClick={() => input.current?.click()}>
        <ImagePlus size={16} aria-hidden="true" /> {loading ? "画像を読み込み中…" : "補助画像を追加"}
      </button>
      {error && <p className="error" role="alert">{error}</p>}
      {images.map((image, index) => (
        <fieldset key={image.id} className="supplemental-image-fields">
          <legend>補助画像 {index + 1}</legend>
          <label>
            図の見出し（任意）
            <input
              type="text"
              maxLength={100}
              value={image.title}
              onChange={(event) => update(image.id, { title: event.currentTarget.value })}
            />
          </label>
          <div className="supplemental-image-preview">
            <CroppedImage image={image} alt="補助画像のプレビュー" preview />
          </div>
          <label className="supplemental-range">
            表示サイズ <span>{image.width}%</span>
            <input
              type="range"
              min={MIN_IMAGE_WIDTH}
              max={100}
              aria-label="表示サイズ"
              aria-valuetext={`${image.width}%`}
              value={image.width}
              onChange={(event) => update(image.id, { width: event.currentTarget.valueAsNumber })}
            />
          </label>
          <details>
            <summary>トリミング</summary>
            <div className="supplemental-crop-controls">
              {cropEdges.map((edge) => (
                <label key={edge} className="supplemental-range">
                  {cropLabels[edge]}を切り取る <span>{image.crop[edge]}%</span>
                  <input
                    type="range"
                    min={0}
                    max={100 - MIN_CROP_PERCENT - image.crop[oppositeEdge[edge]]}
                    aria-label={`${cropLabels[edge]}を切り取る`}
                    aria-valuetext={`${image.crop[edge]}%`}
                    value={image.crop[edge]}
                    onChange={(event) => update(image.id, {
                      crop: { ...image.crop, [edge]: event.currentTarget.valueAsNumber },
                    })}
                  />
                </label>
              ))}
              <button type="button" onClick={() => update(image.id, { crop: emptyCrop })}>
                トリミングを戻す
              </button>
            </div>
          </details>
          <button
            type="button"
            className="danger"
            onClick={() => onChange((current) => current.filter((item) => item.id !== image.id))}
          >
            この画像を削除
          </button>
        </fieldset>
      ))}
    </section>
  );
}
