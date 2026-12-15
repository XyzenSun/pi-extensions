# pi-sysprompt

在同一个 pi 会话里用 `/sys` 切换系统提示词. 预设启用时, pi 的全局、父目录和当前目录的 `AGENTS.md`、`AGENTS.override.md`、`CLAUDE.md` 不进入本次主对话的系统提示词. 文件名匹配不区分大小写. 插件不改写这些文件, 也不更改工具权限.

在仓库根目录运行 `pi -e ./pi-sysprompt/index.ts` 临时加载, 或用 `pi install ./pi-sysprompt` 安装本地包. 实现面向 pi 1.4.0 的结构化系统提示词 API. 插件会按实际能力检查 `on`、`registerCommand`、`appendEntry`、`getAgentDir` 和 `before_agent_start` 的提示词结构; API 不匹配时只报告一次并停用自身, 不覆盖 system prompt. 插件加载阶段若直接报错, 使用 `pi --no-extensions` 启动后禁用或更新插件.

```text
/sys study   切到内置学习导师, 替换基础角色
/sys dev     切到内置开发预设, 在当前基础提示词上追加开发要求
/sys         打开选择器, 标题显示当前预设
/sys off     关闭预设, 恢复 pi 原有的系统提示词和项目指令
```

新会话默认关闭. 命令自己不发起模型请求; 从下一次发消息开始生效, 不需要 `/reload`. 从 `study` 切到 `dev` 不会沿用 `study` 的角色. 当前预设显示在状态栏. `off` 始终可用, 无需读取预设目录.

## 自定义预设

在 `~/.pi/agent/system-presets/` 下创建子目录, 名字就是 `/sys` 的参数. 使用自定义 `PI_CODING_AGENT_DIR` 时, `system-presets/` 跟随该目录. 例如:

```text
~/.pi/agent/system-presets/
├── study/
│   └── SYSTEM.md
└── review/
    └── APPEND_SYSTEM.md
```

在 `review/APPEND_SYSTEM.md` 写下 `先列出可能导致回归的改动, 每项指出文件和触发条件.`, 然后输入 `/sys review`. 新增预设或编辑文件后直接输入 `/sys <名字>` 就会重新读取. 名字可以使用中文、字母、数字、`-`、`_`, 须以字母或数字开头, `off` 为保留字. 插件只发现直接子目录, 不跟随预设目录符号链接. 同名个人目录整体覆盖内置目录, 不跨目录拼接两份文件, 不扫描项目里的预设.

一个目录至少要有一份非空 Markdown 正文. `SYSTEM.md` 替换基础角色, pi 默认角色附带的工具说明、规则和文档指引也随之移除; 工具本身仍可调用. `APPEND_SYSTEM.md` 追加到 pi 已有的附加指令. 同时提供两份文件会同时生效. 两种模式都保留 pi 原有的 skills 发现行为和工作目录. pi 原有的 `APPEND_SYSTEM.md` 仍然生效, 其中手写的规则不会被自动删除.

## 会话与作用范围

插件用自定义会话条目记录预设名或关闭状态, 不在这个条目里复制预设正文. `/resume`、`/reload` 和 `/tree` 按当前分支恢复选择, 读取当时可用的文件. 手动切换失败时保留原选择. 恢复时如果选中的预设已不可读, 状态栏显示 `未加载`; 继续排除项目指令, 但不使用预设正文. 可修复文件后重新选择, 或用 `/sys off` 恢复默认行为.

启用时插件在 `before_agent_start` 过滤 `contextFiles`, 由 pi 渲染完整系统提示词供本次运行使用. 修改前会检查实际需要的字段, 检查失败时不修改本次请求并停用插件. 这会覆盖较早扩展返回的整段系统提示词, 后续扩展仍可能覆盖结果. 原来的对话、工具输出、压缩摘要和其他扩展自行注入的消息不受影响. 若希望学习会话里也没有旧对话提到的项目要求, 先 `/new`, 再 `/sys study`, 然后发第一条消息. 预设内容会发送给当前模型服务商, pi 的会话记录也可能包含已渲染的指令, 不要写入密钥.
