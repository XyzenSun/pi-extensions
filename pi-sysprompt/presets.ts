import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as PiCodingAgent from "@earendil-works/pi-coding-agent";

export interface PresetPrompt {
  system?: string;
  append?: string;
}

// 预设名同时用于命令和状态栏, 只接受可显示的单个名字, off 留给关闭命令.
export function isPresetName(value: unknown): value is string {
  return typeof value === "string" && value.toLowerCase() !== "off" && /^[\p{L}\p{N}][\p{L}\p{N}_-]*$/u.test(value);
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

// 个人目录按整个预设覆盖内置目录, 避免把两处互不相关的角色和附加要求混在一起.
export function discoverPresets(): Map<string, string> {
  const getAgentDir = (PiCodingAgent as { getAgentDir?: unknown }).getAgentDir;
  if (typeof getAgentDir !== "function") throw new Error("pi API 不兼容: 缺少 getAgentDir");
  const bundled = fileURLToPath(new URL("./presets/", import.meta.url));
  const personal = join((getAgentDir as () => string)(), "system-presets");
  const directories = new Map<string, string>();
  for (const root of [bundled, personal]) {
    try {
      for (const entry of readdirSync(root, { withFileTypes: true })) {
        if (entry.isDirectory() && isPresetName(entry.name)) directories.set(entry.name, join(root, entry.name));
      }
    } catch (error) {
      if (root !== personal || !isMissing(error)) throw error;
    }
  }
  return directories;
}

// 文件缺失表示不使用该种模式. 权限错误等读取失败必须报告, 避免悄悄应用半份预设.
function readOptionalPrompt(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8").trim() || undefined;
  } catch (error) {
    if (isMissing(error)) return undefined;
    throw error;
  }
}

// 只打开已发现目录中的固定文件, 不把命令参数或会话里的字符串直接当作路径.
export function loadPreset(name: string): PresetPrompt {
  const directory = discoverPresets().get(name);
  if (!directory) throw new Error(`找不到预设 ${name}, 输入 /sys 查看可用预设.`);
  const system = readOptionalPrompt(join(directory, "SYSTEM.md"));
  const append = readOptionalPrompt(join(directory, "APPEND_SYSTEM.md"));
  if (!system && !append) throw new Error(`${directory} 需要非空的 SYSTEM.md 或 APPEND_SYSTEM.md.`);
  return { system, append };
}
