/** JSON cannot represent SQLite BLOBs; encode them explicitly for restoration. */
export function backupValue(value: unknown): unknown {
  if (value instanceof ArrayBuffer) return { $type: "blob", base64: Buffer.from(value).toString("base64") };
  if (ArrayBuffer.isView(value)) return { $type: "blob", base64: Buffer.from(value.buffer, value.byteOffset, value.byteLength).toString("base64") };
  return value;
}

export function restoreBackupValue(value: unknown): unknown {
  if (value && typeof value === "object" && "$type" in value && value.$type === "blob" && "base64" in value && typeof value.base64 === "string") {
    return Buffer.from(value.base64, "base64");
  }
  return value;
}
