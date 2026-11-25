# pi-mctx

pi 的手动上下文管理插件。两个互补操作, 把上下文的管理权交给用户——不自动、不后台、不按阈值替你做决定。

## 命令

### `/mctx new [补充指示]` — 蒸馏重置

把当前会话交给 LLM 蒸馏成一份四段式 kickoff prompt (上下文精华 / 当前任务 / 需要读取的文件 / 接下来做什么), 然后清空上下文进入新会话, prompt 以**编辑器草稿**预填, 你审查、编辑后回车提交才真正进入上下文。

- 旧会话文件保留 (parentSession 关联), `/resume` 可随时回溯
- 总结失败 / Esc 中止时, 当前上下文零影响
- 补充指示可引导总结侧重点: `/mctx new 重点保留数据库设计决策`
- "需要读取的文件"由 toolCall 与嵌套调用 (nestedCalls) 机械提取的事实清单约束, LLM 只能从中选择, 不会编造路径
- 总结输入为当前有效上下文 (compaction 与 `context_edit` 已应用), 且包含已下沉工具结果的占位符替换前全文

适合: 任务阶段切换, 上下文里堆满了上一个阶段的探索残留。

### `/mctx sink [--keep N] [--minbytes N]` / `--undo` — 工具结果下沉

把确定用完的大块工具输出 (构建日志、测试输出、大文件读取等) 移出**发给模型的请求**, session 原文不动, 模型需要时用 `obs({ id })` 整条无损读回。

```
/mctx sink                          按配置阈值下沉所有合格结果 (默认 >= 2048 bytes)
/mctx sink --keep 5                 保留最近 5 条合格结果, 其余下沉
/mctx sink --minbytes 4096          本次只下沉纯文本且 >= 4096 bytes 的结果
/mctx sink --keep 5 --minbytes 1024  本次按 1024 bytes 筛选, 保留最近 5 条合格结果
/mctx sink --undo                   撤销本会话全部下沉
```

`--minbytes` 可选, 要求正整数, 单位为 bytes, 按 UTF-8 字节数筛选。优先使用本次命令参数, 未指定时使用 `~/.pi/agent/pi-mctx.json` 的 `sink.minBytes`, 配置也未指定时使用 `2048 bytes`。参数只对本次命令生效, 不修改配置文件。`--minbytes N` / `--minbytes=N` 和 `--keep N` / `--keep=N` 均可使用。

- 下沉后原位置显示占位符, 模型按需 `obs({ id })` 读回
- 写盘与回读的是下沉时刻的**当前有效内容** (遵从 pi 的 compaction 与 `context_edit`); `obs` 返回这份快照, 不追踪原始记录或后续修改
- 修改历史消息后, pi 会把请求中的 system 增量合并为单个前置 system 消息 (有效 prompt 不变, 但可能影响缓存前缀; pi 1.2+ 行为)
- 批量只断一次缓存前缀, 分多次下沉会多次断裂——一次沉完
- 存储在 `<tmpdir>/pi-mctx/<sessionId>/`, 重启 / 系统清理 tmp 后自动回滚为未下沉, 无数据损坏
- 失败的命令输出 (构建失败、测试失败) 同样可沉——通常正是最大最该移出的内容

适合: 会话还要继续, 但早期的大块输出确定不再需要。

## 配置 (可选)

`~/.pi/agent/pi-mctx.json`:

```json
{
  "sink": {
    "minBytes": 2048,
    "placeholder": "[系统操作提示] 此结果已移出上下文。需要时调用tool： obs({ id: \"{id}\" }) 取回。"
  }
}
```

文件不存在时全部使用默认值, 字段缺失或无效时该字段回退默认值。配置在插件初始化时读取, 修改配置后需重新加载插件。`sink.minBytes` 默认值为 `2048`, 可通过 `/mctx sink --minbytes N` 临时覆盖。

## 本地测试

```bash
pi -e ./pi-mctx/index.ts
```

开发参考基准为 pi 1.4.0, 不维护旧版本回退。

调试日志默认关闭。开启方式: 环境变量 `PI_MCTX_DEBUG_ENABLED=1` 后启动 pi (无需改代码), 输出到 `<tmpdir>/pi-mctx/debug.log`, 记录命令入口 / 候选筛选 / 投影命中 / obs 回读 / LLM 调用全过程。

## 设计

完整设计 (含决策记录与调研附录) 见 [docs/design.md](./docs/design.md)。

## License

MIT
