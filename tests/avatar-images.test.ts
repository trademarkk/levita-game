// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { createHash } from "node:crypto";
vi.mock("server-only", () => ({}));
import { prepareAvatar } from "@/lib/avatar-images";
import { AVATAR_INPUT_LIMIT, AVATAR_STORAGE_LIMIT } from "@/lib/avatar-upload";
import { backupValue, restoreBackupValue } from "@/lib/backup-values";

async function imageFile(format: "png" | "jpeg" | "webp") {
  const data = await sharp({ create: { width: 1000, height: 600, channels: 3, background: "#eac76a" } }).toFormat(format).toBuffer();
  return new File([new Uint8Array(data)], `avatar.${format}`, { type: `image/${format}` });
}

describe("avatar processing", () => {
  it.each(["png", "jpeg", "webp"] as const)("normalizes %s to a bounded 512-square WebP", async format => {
    const result = await prepareAvatar(await imageFile(format));
    const meta = await sharp(result.content).metadata();
    expect([meta.width, meta.height, meta.format]).toEqual([512, 512, "webp"]);
    expect(result.content.length).toBeLessThanOrEqual(AVATAR_STORAGE_LIMIT);
    expect(result.sha256).toBe(createHash("sha256").update(result.content).digest("hex"));
    expect(meta.exif).toBeUndefined();
  });
  it("uses the selected crop instead of always centering the picture", async () => {
    const left = await sharp({ create: { width: 400, height: 400, channels: 3, background: "red" } }).png().toBuffer();
    const source = await sharp({ create: { width: 800, height: 400, channels: 3, background: "blue" } }).composite([{ input: left, left: 0, top: 0 }]).png().toBuffer();
    const file = new File([new Uint8Array(source)], "two-colors.png", { type: "image/png" });
    const a = await prepareAvatar(file, { zoom: 1, x: 0, y: .5 });
    const b = await prepareAvatar(file, { zoom: 1, x: 1, y: .5 });
    const pixelsA = await sharp(a.content).raw().toBuffer();
    const pixelsB = await sharp(b.content).raw().toBuffer();
    expect(pixelsA[0]).toBeGreaterThan(240);
    expect(pixelsB[2]).toBeGreaterThan(240);
    expect(a.sha256).not.toBe(b.sha256);
  });
  it("applies EXIF orientation and strips metadata", async () => {
    const data = await sharp({ create: { width: 900, height: 600, channels: 3, background: "gold" } }).jpeg().withMetadata({ orientation: 6 }).toBuffer();
    const image = await prepareAvatar(new File([new Uint8Array(data)], "rotated.jpg", { type: "image/jpeg" }), { zoom: 2, x: 1, y: 1 });
    const meta = await sharp(image.content).metadata();
    expect([meta.width, meta.height, meta.orientation]).toEqual([512, 512, undefined]);
  });
  it("rejects empty, oversized, corrupt and disguised non-image files", async () => {
    await expect(prepareAvatar(new File([], "empty.png", { type: "image/png" }))).rejects.toThrow("до 5 МБ");
    await expect(prepareAvatar(new File([new Uint8Array(AVATAR_INPUT_LIMIT + 1)], "large.png", { type: "image/png" }))).rejects.toThrow("до 5 МБ");
    await expect(prepareAvatar(new File(["broken"], "fake.png", { type: "image/png" }))).rejects.toThrow("прочитать");
    await expect(prepareAvatar(new File(["<svg></svg>"], "file.svg", { type: "image/svg+xml" }))).rejects.toThrow("JPG");
    await expect(prepareAvatar(new File(['<svg width="100" height="100"></svg>'], "disguised.png", { type: "image/png" }))).rejects.toThrow("Файл должен");
  });
  it("rejects crop values outside the image", async () => {
    await expect(prepareAvatar(await imageFile("png"), { zoom: 4, x: .5, y: .5 })).rejects.toThrow();
    await expect(prepareAvatar(await imageFile("png"), { zoom: 1, x: -1, y: .5 })).rejects.toThrow();
  });
  it("preserves binary images in JSON backups", () => {
    const binary = new Uint8Array([0, 1, 255, 42]);
    const serialized = JSON.parse(JSON.stringify({ content: backupValue(binary.buffer) }));
    expect(restoreBackupValue(serialized.content)).toEqual(Buffer.from(binary));
    const viewBackup = JSON.parse(JSON.stringify(backupValue(binary.subarray(1, 3))));
    expect(restoreBackupValue(viewBackup)).toEqual(Buffer.from([1, 255]));
    expect(backupValue("existing player")).toBe("existing player");
  });
});
