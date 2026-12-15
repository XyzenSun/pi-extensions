import { win32 } from "node:path";
import * as PiCodingAgent from "@earendil-works/pi-coding-agent";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { discoverPresets, isPresetName, loadPreset, type PresetPrompt } from "./presets.ts";

// 单独记录关闭操作, 回到其他分支时才能区分该分支的选择和后来做出的选择.
const selectionEntry = "pi-sysprompt:selection";
const instructionFiles = new Set(["agents.md", "agents.override.md", "claude.md"]);

/** 命令可以从 RPC 调用, 无交互界面时也要让调用方看到错误. */
function report(ctx: ExtensionContext | undefined, text: string, level: "info" | "warning" | "error") {
  if (ctx?.hasUI && typeof ctx.ui?.notify === "function") ctx.ui.notify(text, level);
  else process.stderr.write(`pi-sysprompt: ${text}\n`);
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 预设只影响本次运行的系统提示词, 不改宿主的配置文件和工具集. */
export default function (pi: ExtensionAPI) {
  if (typeof pi?.on !== "function" || typeof pi.registerCommand !== "function" ||
      typeof pi.appendEntry !== "function" || typeof PiCodingAgent.getAgentDir !== "function") {
    report(undefined, "pi API 不兼容, pi-sysprompt 已停用, 预设未生效. 使用 pi 原有提示词.", "warning");
    return;
  }

  let enabled = true;
  let active: { name: string; prompt?: PresetPrompt } | undefined;

  // API 不匹配只影响本扩展. 不覆盖宿主请求, 只报告一次, /reload 后重新检测.
  function disable(reason: string, ctx: ExtensionContext) {
    if (!enabled) return;
    enabled = false;
    active = undefined;
    showStatus(ctx);
    report(ctx, `pi API 不兼容, pi-sysprompt 已停用: ${reason}. 预设未生效, 使用 pi 原有提示词.`, "warning");
  }

  function showStatus(ctx: ExtensionContext) {
    if (!ctx?.hasUI || typeof ctx.ui?.setStatus !== "function") return;
    ctx.ui.setStatus("pi-sysprompt", active ? `sys: ${active.name}${active.prompt ? "" : " (未加载)"}` : undefined);
  }

  // 恢复时只认当前分支的最后一次切换. 文件失效时继续排除项目指令, 直到用户显式关闭.
  function restore(ctx: ExtensionContext) {
    if (!enabled) return;
    if (typeof ctx?.sessionManager?.getBranch !== "function") {
      disable("缺少 sessionManager.getBranch", ctx);
      return;
    }
    const branch = ctx.sessionManager.getBranch();
    if (!Array.isArray(branch)) {
      disable("getBranch 没有返回数组", ctx);
      return;
    }
    active = undefined;
    const saved = [...branch].reverse().find(
      entry => entry.type === "custom" && entry.customType === selectionEntry,
    );
    if (saved?.type === "custom" && isPresetName(saved.data)) {
      const name = saved.data;
      active = { name };
      try {
        active.prompt = loadPreset(name);
      } catch (error) {
        report(ctx, `无法恢复 ${name}: ${describeError(error)} 仍排除项目指令. 请重新选择预设或运行 /sys off.`, "warning");
      }
    }
    showStatus(ctx);
  }

  pi.on("session_start", (_event, ctx) => restore(ctx));
  pi.on("session_tree", (_event, ctx) => restore(ctx));

  pi.registerCommand("sys", {
    description: "选择系统提示词预设: /sys [预设名|off]",
    getArgumentCompletions(prefix) {
      if (!enabled) return null;
      try {
        return [...discoverPresets().keys(), "off"]
          .sort()
          .filter(name => name.startsWith(prefix))
          .map(name => ({ value: name, label: name }));
      } catch {
        // 补全不能打断输入, 执行命令时再显示具体的读取错误.
        return null;
      }
    },
    handler: async (args, ctx) => {
      if (!enabled) return;
      try {
        let name = args.trim();
        if (!name) {
          const choices = [...discoverPresets().keys()].sort().concat("off");
          if (!ctx.hasUI) {
            report(ctx, `当前: ${active?.name ?? "off"}. 可选: ${choices.join(", ")}.`, "info");
            return;
          }
          const selected = await ctx.ui.select(`系统提示词 (当前: ${active?.name ?? "off"})`, choices);
          if (!selected) return;
          name = selected;
        }
        if (name !== "off" && !isPresetName(name)) throw new Error("请输入单个预设名, 或输入 /sys 查看列表.");
        // 读取与校验完成后再保存选择. 失败或取消时不改当前预设, 不留下错误的会话记录.
        const next = name === "off" ? undefined : { name, prompt: loadPreset(name) };
        pi.appendEntry(selectionEntry, next?.name ?? null);
        active = next;
        showStatus(ctx);
        report(ctx, next ? `下一次对话使用预设 ${name}.` : "已关闭预设, 下一次对话恢复 pi 原有提示词.", "info");
      } catch (error) {
        report(ctx, describeError(error), "error");
      }
    },
  });

  pi.on("before_agent_start", (event, ctx) => {
    if (!enabled || !active) return;
    const options = event?.systemPromptOptions;
    // 修改前检查实际依赖的字段, 避免先删项目指令再因结构变化中途出错.
    if (!options || !Array.isArray(options.contextFiles) ||
        options.contextFiles.some(file => typeof file?.path !== "string") ||
        typeof options.appendSystemPrompt !== "string" || typeof event.systemPrompt !== "string") {
      disable("before_agent_start 的提示词结构已变化", ctx);
      return;
    }
    options.contextFiles = options.contextFiles.filter(
      file => !instructionFiles.has(win32.basename(file.path).toLowerCase()),
    );
    if (active.prompt?.system) options.customPrompt = active.prompt.system;
    if (active.prompt?.append) {
      options.appendSystemPrompt = [options.appendSystemPrompt, active.prompt.append].filter(Boolean).join("\n\n");
    }

    // 早先扩展返回的整段文本可能已经包含 AGENTS.md, 只能由过滤后的结构化选项重新生成.
    // 返回完整文本让 pi 替换本次请求中的旧 system 消息, 避免只在旧规则之后发送删除标记.
    delete options.forceSystemPrompt;
    return { systemPrompt: event.systemPrompt };
  });
}
