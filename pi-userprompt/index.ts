import * as PiCodingAgent from "@earendil-works/pi-coding-agent";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { loadUserPrompt } from "./user-prompt.ts";

interface RuntimeContext {
  cwd: string;
  hasUI?: boolean;
  ui?: { notify?: (message: string, level: "info" | "warning" | "error") => void };
}

interface ContextEventLike {
  messages: unknown[];
}

function isRuntimeContext(value: unknown): value is RuntimeContext {
  return typeof value === "object" && value !== null && typeof (value as RuntimeContext).cwd === "string";
}

function isContextEvent(value: unknown): value is ContextEventLike {
  return typeof value === "object" && value !== null && Array.isArray((value as ContextEventLike).messages);
}

function report(message: string, ctx?: RuntimeContext): void {
  if (ctx?.hasUI && typeof ctx.ui?.notify === "function") {
    ctx.ui.notify(`pi-userprompt: ${message}`, "warning");
  } else {
    process.stderr.write(`pi-userprompt: ${message}\n`);
  }
}

// API 不匹配时只停用本扩展, 让 pi 继续使用原本的上下文和 system prompt.
export default function (pi: ExtensionAPI) {
  const runtimePi = pi as unknown as { on?: unknown };
  const getAgentDir = (PiCodingAgent as { getAgentDir?: unknown }).getAgentDir;
  if (typeof runtimePi.on !== "function" || typeof getAgentDir !== "function") {
    report("当前 pi API 不兼容, 插件已停用. 可用 pi --no-extensions 启动后禁用或更新插件.");
    return;
  }

  let enabled = true;
  let compatibilityWarningShown = false;
  let userPrompt: string | undefined;
  let loadedAt = 0;

  function disable(reason: string, ctx?: RuntimeContext): void {
    if (!enabled) return;
    enabled = false;
    userPrompt = undefined;
    if (!compatibilityWarningShown) {
      compatibilityWarningShown = true;
      report(`当前 pi API 不兼容, 插件已停用: ${reason}`, ctx);
    }
  }

  pi.on("session_start", async (_event, rawContext) => {
    if (!enabled) return;
    if (!isRuntimeContext(rawContext)) {
      disable("session_start context 缺少 cwd", rawContext as RuntimeContext);
      return;
    }

    // 会话替换或重新加载时先清空, 避免读取失败后沿用旧项目的内容.
    userPrompt = undefined;
    try {
      userPrompt = await loadUserPrompt(rawContext.cwd, (getAgentDir as () => string)());
      loadedAt = Date.now();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      report(message, rawContext);
    }
  });

  pi.on("context", (rawEvent) => {
    if (!enabled || !userPrompt) return;
    if (!isContextEvent(rawEvent)) {
      disable("context event 缺少 messages 数组");
      return;
    }

    // context 只改当前请求的副本. 原文不进入历史和压缩, 每次请求重新携带一份.
    // 固定时间戳并创建新消息对象, 避免请求间元数据变化或其他 hook 修改缓存正文.
    return {
      messages: [
        { role: "user" as const, content: [{ type: "text" as const, text: userPrompt }], timestamp: loadedAt },
        ...rawEvent.messages,
      ],
    };
  });
}
