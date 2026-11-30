import { readFile } from "node:fs/promises";
import { join } from "node:path";

// 只有项目文件缺失时才读取全局文件, 允许用空的项目文件关闭全局偏好.
export async function loadUserPrompt(cwd: string, agentDir: string): Promise<string | undefined> {
  const candidates = [join(cwd, ".pi", "USER.md"), join(agentDir, "USER.md")];

  for (const filePath of candidates) {
    let content: string;
    try {
      content = await readFile(filePath, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`无法读取 ${filePath}: ${reason}`);
    }

    const text = content.replace(/^\uFEFF/, "");
    return text.trim() ? text : undefined;
  }

  return undefined;
}
