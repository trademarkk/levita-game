"use client";

import { useEffect, useRef, useState } from "react";
import { AvatarPortrait } from "@/components/avatar-portrait";
import { avatars } from "@/lib/avatars";
import { AVATAR_CONTENT_TYPES, AVATAR_INPUT_LIMIT, AVATAR_SIDE, avatarCropRect, DEFAULT_AVATAR_CROP, type AvatarCrop } from "@/lib/avatar-upload";

export type PlayerAvatarChoice =
  | { mode: "existing"; key: string }
  | { mode: "upload"; image: null | { file: File; url: string; width: number; height: number }; crop: AvatarCrop };

function readImage(file: File): Promise<{ url: string; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Не удалось прочитать файл."));
    reader.onload = () => {
      const image = new Image();
      image.onload = () => {
        if (!image.naturalWidth || !image.naturalHeight || image.naturalWidth * image.naturalHeight > 25_000_000) {
          reject(new Error("Изображение должно быть не больше 25 мегапикселей."));
        } else resolve({ url: String(reader.result), width: image.naturalWidth, height: image.naturalHeight });
      };
      image.onerror = () => reject(new Error("Не удалось открыть изображение. Выберите другой файл."));
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

/** Crop before sending so even a 5 MB original stays below the hosting request limit. */
export async function avatarSubmission(choice: PlayerAvatarChoice): Promise<File> {
  if (choice.mode !== "upload" || !choice.image) throw new Error("Выберите изображение для аватара.");
  const { image, crop } = choice;
  const loaded = new Image();
  await new Promise<void>((resolve, reject) => {
    loaded.onload = () => resolve();
    loaded.onerror = () => reject(new Error("Не удалось подготовить аватар."));
    loaded.src = image.url;
  });
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = AVATAR_SIDE;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Браузер не поддерживает обработку изображений.");
  const rect = avatarCropRect(image.width, image.height, crop);
  context.drawImage(loaded, rect.left, rect.top, rect.width, rect.height, 0, 0, AVATAR_SIDE, AVATAR_SIDE);
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(result => {
    if (result) resolve(result); else reject(new Error("Не удалось сохранить аватар."));
  }, "image/webp", 0.9));
  return new File([blob], "avatar.webp", { type: blob.type });
}

export function PlayerAvatarPicker({ value, occupiedKeys, onChange, disabled = false }: {
  value: PlayerAvatarChoice;
  occupiedKeys: string[];
  onChange: (choice: PlayerAvatarChoice) => void;
  disabled?: boolean;
}) {
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const readVersion = useRef(0);
  useEffect(() => () => { readVersion.current += 1; }, []);
  const rect = value.mode === "upload" && value.image ? avatarCropRect(value.image.width, value.image.height, value.crop) : null;
  const scale = rect ? 180 / rect.width : 1;
  return <fieldset className="player-avatar-choice" disabled={disabled}>
    <legend className="field-label">Аватар игрока</legend>
    <div className="avatar-choice-tabs">
      <button type="button" className={value.mode === "existing" ? "selected" : ""} aria-pressed={value.mode === "existing"}
        onClick={() => { readVersion.current += 1; setLoading(false); setError(""); onChange({ mode: "existing", key: avatars.find(a => !occupiedKeys.includes(a.key))?.key || avatars[0].key }); }}>Готовый герой</button>
      <button type="button" className={value.mode === "upload" ? "selected" : ""} aria-pressed={value.mode === "upload"}
        onClick={() => { setError(""); onChange({ mode: "upload", image: null, crop: DEFAULT_AVATAR_CROP }); }}>Своё изображение</button>
    </div>
    {value.mode === "existing" ? <>
      <div className="avatar-picker manager-avatar-picker">
        {avatars.map(avatar => <button key={avatar.key} type="button" title={occupiedKeys.includes(avatar.key) ? `${avatar.name} — уже выбран` : avatar.name}
          disabled={disabled || occupiedKeys.includes(avatar.key)} aria-label={avatar.name} aria-pressed={value.key === avatar.key}
          className={value.key === avatar.key ? "selected" : ""} style={{ "--avatar-color": avatar.color } as React.CSSProperties}
          onClick={() => onChange({ mode: "existing", key: avatar.key })}><AvatarPortrait avatarKey={avatar.key} /></button>)}
      </div>
      <p className="avatar-upload-hint">Затемнённые герои уже выбраны участниками этой комнаты.</p>
    </> : <div className="custom-avatar-upload">
      <label className="field-label" htmlFor="player-avatar-file">Выбрать изображение</label>
      <input id="player-avatar-file" type="file" accept="image/jpeg,image/png,image/webp" onChange={async event => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (!file) return;
        const version = ++readVersion.current;
        setError("");
        onChange({ mode: "upload", image: null, crop: DEFAULT_AVATAR_CROP });
        if (!AVATAR_CONTENT_TYPES.includes(file.type) || !file.size || file.size > AVATAR_INPUT_LIMIT) {
          setLoading(false); setError("Выберите JPG, PNG или WebP размером до 5 МБ."); return;
        }
        setLoading(true);
        try {
          const image = await readImage(file);
          if (readVersion.current === version) onChange({ mode: "upload", image: { ...image, file }, crop: DEFAULT_AVATAR_CROP });
        } catch (cause) { if (readVersion.current === version) setError(cause instanceof Error ? cause.message : "Не удалось открыть изображение."); }
        finally { if (readVersion.current === version) setLoading(false); }
      }} />
      <p className="avatar-upload-hint">JPG, PNG или WebP до 5 МБ. Выберите лицо крупным планом: на карте аватар небольшой.</p>
      {loading && <p role="status">Подготавливаем предпросмотр…</p>}
      {value.image && rect && <div className="avatar-crop-editor">
        <div className="avatar-crop-preview" role="img" aria-label="Предпросмотр аватара на карте">
          {/* Native image preserves the exact crop shown to the manager. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={value.image.url} alt="" style={{ width: value.image.width * scale, height: value.image.height * scale, left: -rect.left * scale, top: -rect.top * scale }} />
        </div>
        <div className="avatar-crop-controls">
          {([['zoom', 'Приближение', 1, 3], ['x', 'По горизонтали', 0, 1], ['y', 'По вертикали', 0, 1]] as const).map(([key, title, min, max]) => <label key={key}>
            <span className="field-label">{title}</span>
            <input type="range" min={min} max={max} step="0.01" value={value.crop[key]} onChange={event => onChange({ ...value, crop: { ...value.crop, [key]: Number(event.target.value) } })} />
          </label>)}
          <small>Сохраняется квадрат 512 × 512; на карте он отображается в круге. Оригинал не хранится.</small>
        </div>
      </div>}
      {error && <p className="form-error" role="alert">{error}</p>}
    </div>}
  </fieldset>;
}
