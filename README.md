# 多智能体AI工作台

一个把多个 AI 智能体收进同一个窗口的工作台，混搭布局，中文界面。

集成的智能体：

- **Muse**（Meta）
- **WorkBuddy**（腾讯桌面 AI 智能体）
- **DSH**（DeepSeek Harness）
- **Gemini**（谷歌）
- **Antigravity**（谷歌）

## 功能

- **项目总览**：多条项目线的进度、今日任务、本周排期一眼看全
- **聊天工作台**：左侧一键切换/启动五个智能体，中间聊天，右侧账户状态与清单
- **全多账号**：每个工具都能登录并切换多个账号
- **处处标账号**：顶部、启动器、每个面板、每条消息都标明是哪个工具、哪个账号，切换账号全站同步
- **拉群**：两种群都支持——把不同智能体拉进同一群轮流发言，也可以把 Muse 的多个账号拉进同一群；群里可 `@` 指定某个智能体，删除 `@某人` 时整段一起删
- **右侧文件实时预览**：点任意文件就在右侧直接看，不用打开其他软件
  - Markdown 渲染成排版好的标题、表格、清单
  - Excel 多工作表表格、CSV 成表、JSON 美化高亮
  - Word、PDF、图片、HTML、文本、代码也能预览
  - 预览 / 源码编辑 / 分屏实时三种模式，编辑即时渲染
  - 本地文件可打开或拖入预览，磁盘改动自动刷新（Chrome/Edge）
- **分栏可拖**：三栏之间的分隔线可用鼠标拖动调宽度，双击恢复默认
- **背景一致**：深色页整页深色、浅色页整页浅色，不深浅混搭

## 桌面版怎么用（真能用，不是演示）

安装后打开，左侧点任意智能体，右侧直接打开它的真实网页，登录后就能用：

- **Muse**：内嵌 muse.ai，登录你的账号直接对话、干活
- **Gemini**：内嵌 gemini.google.com
- **DSH / DeepSeek**：内嵌 chat.deepseek.com，也可启动本机版
- **WorkBuddy / Antigravity**：闭源本机软件，点「启动本机版」拉起（首次点「选路径」指定 exe）
- **多账号**：每个工具可加多个账号，每个账号独立登录态、互不串号，顶部标明当前工具和账号
- **群聊 / 一问多答（v0.3）**：设置里填 DeepSeek / Gemini 密钥（或添加 OpenAI 兼容自定义服务：地址+密钥+模型名），一句话同时问多个模型、回复并排对比；`@某模型` 只叫它回答，删除 `@某模型` 整段一起删
- **话题与历史（v0.3）**：左侧话题列表新建/切换/删除，历史本地持久化；回复流式输出、Markdown+代码块渲染、一键复制、导出对话为 Markdown
- **助手预设（v0.3）**：内置通用/程序员/写作/翻译/职场周报，可改提示词、可自定义助手
- **附件进对话（v0.3）**：选文本/Markdown/CSV/JSON 等文件（≤200KB），内容随消息一起发给模型
- **文件预览**：点「打开文件预览」，右侧直接看本地文件内容

## 两种用法

### 1. 网页 Demo（免安装）

直接用 Chrome 或 Edge 打开 `demo/index.html` 就能点。账号与项目文件为演示数据，不会真登录；网页版拉不起本机软件。

### 2. Windows 桌面版（Electron）

桌面版在网页界面外加了一层本机能力：点击启动器可以直接拉起本机已安装的 WorkBuddy、DSH、Gemini、Antigravity（找不到时可在设置里指定 exe 路径）。

下载安装包：见本仓库 Releases 里的 `MultiAgentAIWorkbench-Setup-*.exe`（由 GitHub Actions 在 Windows 上自动构建）。

首次安装时 Windows SmartScreen 可能提示「未知发布者」（安装包暂未做代码签名）：点「更多信息」→「仍要运行」即可继续安装。

本地开发：

```bash
npm install
npm start          # 启动桌面版
npm run dist       # 打包 Windows NSIS 安装包（需在 Windows 上运行）
```

## 目录结构

```
app/index.html               桌面版界面（内嵌网页版多账号 + 原生对话区）
demo/index.html              早期网页 Demo（演示数据）
src/main.js                  Electron 主进程：窗口、本机软件启动、路径选择
src/preload.js               桌面桥：window.workbench
.github/workflows/           GitHub Actions：自动构建 Windows 安装包并发布 Release
```

## 说明与边界

- WorkBuddy、DSH、Gemini、Antigravity 是闭源桌面软件，没有公开接口能把它们的聊天窗口真正嵌进工作台；桌面版做的是启动入口与并排切换。群聊里让各智能体自动回话，需要各自有 API 或命令行接口做中转调度，正在逐步接入，能接的先接。
- Muse 的每个账号是独立智能体，多账号拉群靠工作台转发消息。
- 演示数据不含真实账号信息，请勿把真实密码、密钥写进仓库。

## 开源协议

MIT，见 [LICENSE](LICENSE)。

## 参考与致谢

v0.3 的话题列表、助手预设、多模型并排对比、模型服务设置等功能思路，借鉴了 [Cherry Studio](https://github.com/CherryHQ/cherry-studio) 等成熟开源桌面 AI 工作台的产品设计；本项目未复制其代码，全部为独立实现。Cherry Studio 采用 AGPL 协议，本项目为 MIT 协议。
