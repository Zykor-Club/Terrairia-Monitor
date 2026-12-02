# Codex 桥接通排查（dsh-codex-bridge）

> 记录时间：2026-11-29。桥插件仓库：<https://github.com/star620/dsh-codex-bridge>，本机路径 `C:\Users\星梦\Desktop\11_神秘项目\dsh-codex-bridge`。

## 1. 症状

- `bridge_send` 每次都能返回 `sent as seq N`，但 Codex 侧从没回过消息。
- 手工跑 `node codex-push.mjs --once --all-projects` 会停住：

```
[codex-push] 5 pending (seq 34–39)
dry-run seq 34 -> 01a1ed09-7843-7c03-ab86-25ded42816b7
stop at seq 36 -> (no thread): no thread to deliver into:
  no thread found under C:\Users\星梦\Desktop\11_神秘项目 (use --new for a fresh conversation)
```

## 2. 根因

`bridge_send` 发出的消息会带一个 `meta.cwd`，它来自 **MCP 服务进程的环境变量 `BRIDGE_CWD`**（`mcp.mjs:21` 读 `--cwd` 或 `BRIDGE_CWD`，`:227` 写进 `meta.cwd`）。

而 DSH profile 里这个值被 `install.ps1` 写死成了桥仓库所在目录：

```
C:\Users\星梦\.dsh\profiles\desktop\node_modules\@local\codex-bridge\cordis.patch.yml
  env:
    BRIDGE_PEER: dsh
    BRIDGE_CWD: 'C:\Users\星梦\Desktop\11_神秘项目'   # ← 错
```

于是：

1. 每条消息的 `meta.cwd` 都是 `11_神秘项目`，项目 id 算成 `f59dbd67`（不是本项目的 `426c3dca`）；
2. `codex-push.mjs` 用 `meta.cwd` 去找「该目录下最新的 Codex 会话」，而那个目录下**没有**任何 Codex 会话 → 直接拒绝投递（`codex-push.mjs:274` 的 `hint = meta.cwd || SCOPE_CWD || EXEC_CWD`，`pickThread()` 在 `:255`，错误串在 `:257`）。

注意：`--cwd` / `--scope` 都救不回来，因为 `meta.cwd` 优先级最高。

另一个次要原因：`codex-push.mjs` 是**手动进程**，不会常驻；Codex 会话空闲时也不会自己轮询 `bridge_inbox`。所以「发了但没人推」也很正常。

## 3. 修复

### 3.1 永久修（需重启 DSH）

把 profile 里的 `BRIDGE_CWD` 改成当前项目目录（已完成）：

```yaml
BRIDGE_CWD: 'C:\Users\星梦\Desktop\02_TShock服务器'
```

`@local\codex-bridge` 是指向仓库 `dsh-bundle` 的链接，所以仓库源文件同步改好，重装不会被冲掉。**改完要重启 DSH**，MCP 进程才会带着新环境变量重启。

### 3.2 不重启也能用的绕法

`bridge_send` 显式指定 `project` 和 `thread`，绕开 `meta.cwd`：

```json
{ "to": "codex", "kind": "task", "project": "426c3dca",
  "thread": "01a22324-9854-7270-b057-a356d2e7dcba", "body": "..." }
```

然后按项目推送：

```powershell
cd 'C:\Users\星梦\Desktop\11_神秘项目\dsh-codex-bridge'
node codex-push.mjs --send --once --project 426c3dca
```

`--thread` 在 `resolveThread()`（`codex-push.mjs:271`）里优先于 cwd，所以能投进指定会话。

## 4. 日常命令

| 目的 | 命令 |
| --- | --- |
| 看有哪些待投 | `node codex-push.mjs --once --project 426c3dca`（默认 dry run） |
| 真投一次 | `node codex-push.mjs --send --once --project 426c3dca` |
| 常驻轮询（15s） | `node codex-push.mjs --send --every 15000 --project 426c3dca` |
| 开一条全新会话 | `node codex-push.mjs --send --new --cwd "C:\Users\星梦\Desktop\02_TShock服务器"` |
| 看桥状态 | `Invoke-RestMethod http://127.0.0.1:8787/health` |

## 5. 验证

- 桥 alive：`/health` 返回 `seq`、`peers: [dsh, codex, claude]`。
- Codex 侧 MCP 已注册：`C:\Users\星梦\.codex\config.toml` 的 `[mcp_servers.codex-bridge]`，`default_tools_approval_mode = "approve"`（缺了会报 `MCP tool call requires approval, but approval policy is never`）。
- 投递成功的样子：

```
[codex-push] 1 pending (seq 40–40)
queued seq 40 -> 01a22324-9854-7270-b057-a356d2e7dcba
  detached resume worker pid 47816 (log: D:\Temp\codex-bridge-outbox\p8787\codex\426c3dca\seq-40.log)
```

worker 日志与最终回答在 `%TEMP%\codex-bridge-outbox\p8787\codex\<project>\seq-N.{prompt,log,last.md}`。

## 6. 踩过的坑

- `codex` 命令是 `codex.ps1`，被 PowerShell 执行策略挡掉；要用 `%LOCALAPPDATA%\OpenAI\Codex\bin\*\codex.exe`（`codex-push.mjs:110` 自己会找）。
- PowerShell 控制台默认 GBK，直接 `Get-Content` 读 UTF-8 的 jsonl/yml 会显示成乱码，**数据本身是好的**，别据此判断编码坏了。
- Codex 的 rollout 首行带 BOM，`JSON.parse` 前要剥掉。