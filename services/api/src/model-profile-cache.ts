/** 主模型「已生效」判定缓存。独立成文件，避免 model-profile ↔ settings-prefs 的导入环。 */
const applied = new Map<string, boolean>();

export function readApplied(key: string): boolean | undefined {
  return applied.get(key);
}

export function writeApplied(key: string, value: boolean): void {
  applied.set(key, value);
}

export function clearApplied(): void {
  applied.clear();
}
