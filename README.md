# 千千 · Qianqian for Qwen Code

一把折扇，两个昼夜主题。给 Qwen Code 加上千问大小姐插画、会话收藏和可切换的内核。独立社区项目，与官方无隶属关系。

[下载桌面版或 Web 版](https://github.com/WeedyRosmontis/qianqian-for-qwen-code/releases/latest) · [反馈问题](https://github.com/WeedyRosmontis/qianqian-for-qwen-code/issues)

![千千首页](docs/home.jpg)

## v0.1.1 更新

修复右侧工作区从全屏返回时可能出现「出了点问题」的错误。曾下载 v0.1.0 的用户请关闭旧版，将新版解压到独立目录运行。收藏、内核配置和工作区沿用本机已有数据。

## 快速开始

面向 Windows 10/11 x64 和 Linux x64（glibc）。预览版启动包需要 Node.js 22.16 以上、npm、curl 和 tar，首次运行联网安装依赖。桌面版使用 Electron，Web 版使用本机浏览器。首次使用请按 Qwen Code 提示配置你自己的模型或登录账号。

| 版本 | Windows | Linux |
| --- | --- | --- |
| 桌面 | 解压后双击 Desktop.cmd | 解压后运行 bash Desktop.sh |
| Web | 解压后双击 Web.cmd | 解压后运行 bash Web.sh |

从源码运行时，在项目目录执行以下命令。默认工作区为用户目录下的 qianqian-workspace，可在启动命令后加上工作目录的绝对路径。

```sh
npm ci --ignore-scripts
npm test
npm start
```

访问 http://127.0.0.1:4189 ，在终端按 Ctrl+C 退出。桌面版另外执行以下两条命令，使用本机端口 4190。

```sh
npm ci --prefix desktop --ignore-scripts
npm run desktop
```

## 试试这些操作

- 点右下角的小千千切换昼夜，打开星月画笺浏览插画。左下角卡面收纳收藏会话。
- 点右下角的内核版本。默认内置 0.29.6，首次使用 1.0 预览通道时先点「检查并更新」下载安装。切换前先等当前任务完成，切换会重连服务、打断进行中的操作。
- 两个通道均可手动更新，自动更新默认关闭。开启后立即检查，之后在启动时及每 24 小时检查。稳定通道使用 npm 的 0.29.x，预览通道从上游 GitHub Releases 选择 1.0.x 并校验 SHA-256。更新完成后重启生效。界面依赖固定在 0.29.6，更新内核不会升级界面或覆盖全局 qwen。
- 预览通道属于实验功能，模型配置可能需要单独设置。可将自有 1.0 配置放在 ~/.qianqian/preview-config/settings.json。部分扩展、项目钩子和定时任务仅适用于稳定通道。
- 语音与联网可选。启动前设置自己的环境变量 QIANQIAN_TOKEN_PLAN_KEY，所需阿里云 Token Plan 权限和额度由使用者提供。使用时相应的录音、待合成的文字或搜索词会发送至阿里云。可选的额度回退只在搜索额度耗尽时调用本地已登录的 Codex CLI，需要可用的 gpt-6-luna 和联网权限，搜索词会交给 Codex。默认关闭。命令行 MCP 入口为 node src/bridge.cjs --mcp。
- 本地服务仅供本机访问。不要将端口暴露给其他人。请只在可信工作区运行，并在批准命令前检查内容。内核和收藏索引存放在 ~/.qianqian，项目不会打包作者的账号、API Key 或聊天记录。

![昼间主题](docs/day.jpg)

## 美术与许可

代码采用 [Apache-2.0](LICENSE)。基于 [Qwen Code](https://github.com/QwenLM/qwen-code) 的 Web Shell，运行时校验上游文件并应用补丁。折扇的 Three.js 源码见 fan，进入该目录运行 npm install --ignore-scripts、npm run export 和 npm test 可复现并校验模型。Three.js 使用 MIT 许可。

插画包含 AI 辅助创作。插画、截图、标志及第三方美术素材不在代码许可范围内。**收藏卡面来自网络，原作者及原始链接待补充，未确认单独的再分发授权。** 欢迎通过 Issues 联系补充署名或处理。详见 [NOTICE](NOTICE)。可在 local-art 目录用自己的 qq-stars.png 和 thumb32-stars.webp 替换收藏卡面。演示里的 App 录屏人物动效未随包提供，公开版内含折扇动画和插画动效。

![星月画笺](docs/gallery.jpg)
