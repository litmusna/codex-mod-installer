# Codex 桌面插件安装助手

[下载 Skill 1.0.1](https://github.com/litmusna/codex-mod-installer/releases/download/v1.0.1/codex-mod-installer-v1.0.1.zip) · [Windows 插件管理器](https://github.com/litmusna/Codex-Plugin-Management-System) · [查看完整操作说明](SKILL.md)

用 `$codex-mod-installer` 让 Codex 在当前 Windows 用户的环境中检查和安装桌面插件。它会判断插件类型、定位 Mods、选择入口、核对参数，并区分已保存的开关和实际运行状态。适用于 [Codex 插件管理系统 1.0.1](https://github.com/litmusna/Codex-Plugin-Management-System/releases/tag/v1.0.1)。

## 安装

1. 下载上方 ZIP，完整解压。将 `codex-mod-installer` 文件夹放到 `%USERPROFILE%\.codex\skills\`。已自定义 `CODEX_HOME` 时，改用其下的 `skills` 文件夹。
2. 确认文件路径以 `skills\codex-mod-installer\SKILL.md` 结尾，旁边有 `agents\openai.yaml`。新建会话后输入 `$codex-mod-installer`。如果列表尚未更新，重新打开 Codex。
3. 在安装了 ChatGPT 桌面版的 Windows 账号下使用。管理器会将本地工具放在 `%LOCALAPPDATA%\Codex\Mods`。请保留 Skill 在技能目录中。

## 调用示例

> 使用 $codex-mod-installer 检查这个 ZIP 里的插件。把 bin/Timer.exe 作为入口，参数为 --compact，导入后保持关闭。

> 使用 $codex-mod-installer 查一下详细用量插件为什么没有显示，先不要重启客户端。

助手本身只包含操作说明和界面元数据。导入独立程序时默认保持关闭。程序会以当前用户权限运行，请核对来源、文件和参数。管理器内置的用量监视器需在安装时勾选，新登记后会自动启用。

## English

A Codex Skill for installing and checking local Windows desktop mods with Codex Plugin Management System. Extract the release ZIP into `$CODEX_HOME/skills` (default `~/.codex/skills`), then invoke `$codex-mod-installer` in a new session. Install the desktop manager separately. The skill helps distinguish EXE and JAR companions, managed integrations, marketplace plugins, Skills and MCP services.
