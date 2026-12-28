# Codex 插件安装与配置

[下载 Skill 1.0.2](https://github.com/litmusna/codex-mod-installer/releases/download/v1.0.2/codex-plugin-setup-v1.0.2.zip) · [SHA-256 校验值](https://github.com/litmusna/codex-mod-installer/releases/download/v1.0.2/codex-plugin-setup-v1.0.2.zip.sha256) · [Codex 插件管理系统](https://github.com/litmusna/Codex-Plugin-Management-System/releases/tag/v1.0.2) · [操作说明](SKILL.md)

用 `$codex-plugin-setup` 在 Windows 上安装、配置和排查 Codex 扩展。它会检查现有插件和启动方式，判断哪些组件能由本机插件管理器接管，哪些需要通过 Codex 原生功能或其他宿主安装。

## 安装或升级

1. 下载上方 ZIP，将整个 `codex-plugin-setup` 文件夹解压到 `%USERPROFILE%\.codex\skills\`。若设置了 `CODEX_HOME`，请改用它下面的 `skills` 目录。管理系统 1.0.2 安装包的 `skills` 目录中也提供了相同的副本，任选一份即可。
2. 确认 `codex-plugin-setup\SKILL.md` 与 `agents`、`references`、`scripts` 三个目录在同一层。若先前装过 `codex-mod-installer`，可将旧文件夹移到技能目录外备份，避免重复响应。
3. 新建 Codex 会话，输入 `$codex-plugin-setup`。如果尚未显示，重新打开 Codex。配套脚本需要 Node.js。要让管理器接管本地程序，请在同一 Windows 账号下安装管理系统。

## 调用示例

> 使用 $codex-plugin-setup 检查这个 ZIP。先列出入口、依赖和可能的重复项，不要安装。

> 使用 $codex-plugin-setup 把 bin/Timer.exe 设为入口，参数为 --compact，导入后保持关闭。

> 使用 $codex-plugin-setup 检查用量插件为什么没有显示，先不要重启客户端。

插件以当前用户权限运行。启用前请核对来源、程序入口和参数。

## English

Extract the complete `codex-plugin-setup` directory into `$CODEX_HOME/skills` (default `~/.codex/skills`). Invoke `$codex-plugin-setup` in a new Codex session. The helper scripts require Node.js. Install the Windows manager separately to manage local programs. The standalone ZIP and the copy bundled with the manager contain the same Skill.
