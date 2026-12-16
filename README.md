# GoDojo

本地浏览器围棋陪练，支持 Claude Code、Codex 和 Antigravity CLI（agy）。服务端维护棋盘、执行规则、管理每局的独立 AI 会话。

## 安装与升级

支持 macOS 和 Linux。请先准备 Node.js 24 或更高版本（含 npm）、curl 和 tar。对局需要至少一个已登录的 AI CLI。

首次安装和后续升级使用同一条命令。当前安装源为公开的 `weig/GoDojo` 分支，运行前可以[查看脚本](install.sh)。

```sh
curl -fsSL https://raw.githubusercontent.com/weig/go-dojo/refs/heads/weig/GoDojo/install.sh | sh
```

脚本无需 sudo。应用安装在 `~/.godojo`，命令位于 `~/.local/bin/godojo`。如果终端提示找不到命令，请运行 `export PATH="$HOME/.local/bin:$PATH"` 并把该行加入 shell 配置。

## 启动与停止

```sh
godojo start
```

第一次运行会启动后台服务并打开浏览器。再次运行会复用服务，在新的配置页选择对手和执色，原对局继续保留。无图形环境可用 `NO_OPEN=1 godojo start` 只打印地址。日志保存在 `~/.godojo/server.log`。

```sh
godojo stop
```

停止会结束全部对局并通知已打开的配置页和对局页。升级期间当前服务继续运行原版本，等对局结束后依次执行 `godojo stop` 和 `godojo start` 即可切换。下载或构建失败会保留旧版。

## 对局

- 选择 AI 执色、引擎和棋盘。默认你执黑先行，使用 9 路棋盘。鼠标单击交叉点落子，触屏在同一点轻触两次。键盘可用方向键移动、回车确认。
- 服务器禁止自杀和全局同形。双方连续停手后实盘数子，白贴 7.5 分。请在停手前提净死子。引擎出错时可重试，重建会话并保留棋局。
- 刷新原对局地址可以继续。棋局保存在服务进程内，重启后消失。各 CLI 可能单独保存本地对话记录。
- 云端引擎需要网络和账号额度，会收到当前棋盘、完整本局棋谱、提子信息和规则。启动检测只检查程序与参数，认证和额度在实际落子时验证。
- 「允许 AI 查询互联网棋谱」默认关闭。开启后服务端按尺寸下载 [CWI 公开棋谱](https://homepages.cwi.nl/~aeb/go/games/)，在本地以相同手数和盘面匹配旋转、镜像局面。9 路使用 9x9 集合，13 路使用 2014 年的 8 局比赛，19 路使用 AlphaGo 集合。样本有限，停手后不查找后续手。查不到或超时由 AI 自行落子。
- 该选项只控制外部棋谱查询。程序使用工具权限、固定提示词和事件检查限制引擎，不能保证模型未从训练数据学过棋谱，也未对整个 CLI 进程进行物理断网隔离。

## 开发与验证

从源码启动可直接运行 `./start.sh`，它会安装依赖、构建前端并调用 `./godojo start`。用 `./godojo stop` 停止。源码和安装版共用当前用户的后台服务。

```sh
npm ci
npm test
npm run test:browser
```

第一组测试执行类型检查、构建和服务端测试。浏览器测试默认使用本机 Chrome，也可安装 Playwright Chromium 并设置 `BROWSER_CHANNEL=chromium`。自动化测试使用模拟对手和棋谱数据，不消耗模型额度。

- [系统架构与交互](docs/plan.md)
- [AI 静态提示词和逐手数据](docs/agent-prompt.md) 由服务端直接读取。编辑模板时请保留代码块和两种查谱权限引文，修改后重启服务并运行测试。
