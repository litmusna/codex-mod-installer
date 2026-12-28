---
name: codex-mod-installer
description: 为 Windows 上的 Codex 插件管理系统（Codex Plugin Management System）安装、配置和排查桌面模组。适用于查找 Mods、导入 EXE 或 JAR、设置 mod.json、接入用量监视器或可露希尔、核对即时启停。官方插件市场、Skill 和 MCP 的独立安装走各自流程。
metadata:
  version: "1.0.1"
---

# Codex 桌面插件安装助手

## 先识别用户拿到的内容

先看文件清单、作者说明和发布来源。只检查兼容性时不要安装。安装、配置或查看状态不自动授权运行插件。

| 内容 | 处理方式 |
|---|---|
| 便携 EXE、可运行 JAR | 按下文导入，程序独立运行。JAR 还需要系统 PATH 可找到 `javaw.exe`。安装向导、卸载器、更新器不能当作启动入口。 |
| Codex Desktop Usage Monitor Windows、可露希尔主题联动 | 使用管理器专用适配器，见下文。只复制 `closure.exe` 无法登记主题联动。 |
| 官方市场插件、`SKILL.md`、MCP 服务 | 按目标产品的安装方式处理，勿复制到 Mods。先按用途判断，带 EXE 的 MCP 服务也需要客户端登记。 |
| 其他宿主的 JS 功能包、脚本、源码或补丁 | 查明原宿主和兼容版本。有独立发行程序时说明能提供哪些功能。没有合适入口则说明缺少的适配，避免改名伪装为 EXE 或改写客户端。 |

## 确认实际安装环境

在运行 ChatGPT 桌面版的同一台 Windows 电脑和同一登录用户下操作。代理若在 WSL、远端或服务账户下运行，应切换到目标 Windows 用户会话。管理器和 Mods 同属该用户的本地应用数据目录。切换项目、ChatGPT 账号或 `CODEX_HOME` 不会迁移这两个目录。无需修改 WindowsApps。

用 PowerShell 定位已安装且可信的管理器，记录操作前的列表。缺少文件时先核对用户和安装情况。

```powershell
$base = Join-Path $env:LOCALAPPDATA 'Codex'
$manager = Join-Path $base 'ModManager'
$mods = Join-Path $base 'Mods'
$cli = Join-Path $manager 'manager.cjs'
$node = [IO.File]::ReadAllText((Join-Path $manager 'node-path.txt')).Trim()
if (![IO.Path]::IsPathRooted($node) -or [IO.Path]::GetFileName($node) -ne 'node.exe' -or
    ![IO.File]::Exists($node) -or ![IO.File]::Exists($cli)) { throw '请检查管理器安装文件' }
function Get-CodexModList {
    $previous = [Console]::OutputEncoding
    try {
        [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
        $json = & $node $cli list
        if ($LASTEXITCODE -ne 0) { throw '读取插件清单失败' }
        $result = $json | ConvertFrom-Json
        if ($result.root -ne $mods -or $result.mods -isnot [array]) { throw '插件根目录或清单异常' }
        $result
    } finally { [Console]::OutputEncoding = $previous }
}
$before = Get-CodexModList
```

### 首装或专用适配

- 若用户要安装管理器，使用 [项目发布页](https://github.com/litmusna/Codex-Plugin-Management-System/releases)对应的 Windows x64 包，核对发布校验值并完整解压。确认已安装带 Codex 的 ChatGPT 桌面版和 Node.js 22+。保存工作、正常退出桌面端后以本用户运行 `Install.cmd`，保留已有设置。不要强制退出用户会话。
- 需要详细用量时，在 1.0.1 安装界面勾选开源用量监视器。用户已选择安装并启用时，也可在解压后的安装包目录执行 `node install.cjs --with-usage`，新登记项会启用。已有 `kind=usage` 时保留原开关。只需管理器时保持未勾选，非交互安装用 `node install.cjs`。
- 可露希尔联动需要与适配器匹配的 1.0.0 程序、已生成的本地主题助手及配置。需要时仅为本次安装进程传入 `CLOSURE_SOURCE`，值为包含 `closure.exe` 的绝对目录。核对登记结果为 `kind=closure`。安装器会启用新登记项。缺文件或校验失败时按错误报告，不绕过校验。
- 安装前核对继承的 `USAGE_SOURCE` 和 `CLOSURE_SOURCE`，避免意外导入。显式 `USAGE_SOURCE` 会优先选用匹配的定制版本。仅对本次安装进程排除用户未选的来源，保留系统环境变量。重新运行上面的检查确认安装结果。

## 导入独立程序

1. 先比对 `$before.mods` 的 `folderName`、`entry` 和来源，避免重复安装。同名不同内容时保留已有目录，按用户指定的更新方式处理。若需更新，先确认旧程序已退出，备份相关文件到 Mods 外。
2. 从用户指定来源取得发布包，核对可用的校验值。解压前检查路径越界和链接，拒绝可疑内容。把入口和必要依赖放进 Mods 下唯一的点号开头临时目录，完成检查后再整体改名为不以点号开头的插件目录。不要改动原下载目录或覆盖其他插件。只安装文件，不启动下载的程序。
3. 插件目录顶层只有一个 EXE 或 JAR 且无需参数时自动识别。多个入口、嵌套目录或自定义参数时，在该目录写 UTF-8 的 `mod.json`。保留已有合理配置，按实际文件和参数填写。

```json
{
  "entry": "bin/Timer.exe",
  "args": ["--compact"],
  "description": "独立计时窗口"
}
```

`entry` 必须是插件目录内的相对路径，不含 `..` 或链接。`args` 中每个参数占一个字符串。工作目录是插件目录。避免在参数和说明里写入密钥。显示名默认跟随目录名，别名用管理器的「重命名」设置。

## 验收和启停

再次执行 `$after = Get-CodexModList`，按稳定的 `id` 比较前后清单。核对目标的 `folderName`、`entry`、`kind`、`ready` 和 `error`。列表不返回参数，有参数时回读目标 `mod.json` 并逐项核对 `args`。普通新程序应保持关闭。用户也可在「设置 → 应用 → 插件管理」点「重新扫描」。`ready=true` 只说明目录与入口通过扫描，无法证明程序可以运行或已接入界面。

用户要求启用或停用时，把唯一匹配的目标 ID 赋给 `$modId`，按要求选择 `& $node $cli toggle $modId on` 或 `& $node $cli toggle $modId off`。这些开关会持久保存。核对文件和参数，保留系统确认弹窗，由用户决定是否运行。取消后停止操作。禁止直接编辑 `state\settings.json` 或伪造授权。再次读取列表验证，即使命令成功也要核对实际结果。

- `enabled` 代表保存的选择。1.0.1 返回 `realtime=true` 时，本次会话可即时控制。否则按下次启动处理，待用户正常退出后从「Codex（带插件）」进入。
- `state`、`statusText` 和 `error` 代表本次结果。等待中可短暂复查，未确认退出时报告当前状态，避免按进程名批量结束。独立程序的运行状态只能证明进程已启动。内嵌插件还应核对连接与用户可见的效果。
- 最后报告实际目录、入口、已保存的开关、本次状态与仍需用户确认的步骤。排错只看 `ModManager\state\manager.log` 对应时间段的必要内容，隐去个人路径和敏感信息。
