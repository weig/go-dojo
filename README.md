# GoDojo

GoDojo 让你在浏览器里和 Claude Code、Codex 或 Antigravity CLI（agy）下围棋。选择执色和 9、13、19 路棋盘，开局前可以检查登录状态、测试模型连接，也可以允许 AI 参考公开棋谱。

棋盘和裁判运行在本机。服务端负责提子、禁入点、全局同形和终局计分。每局有独立的 AI 会话，刷新页面可以继续下棋。

## 安装与升级

支持 macOS 和 Linux。请先准备 Node.js 24 或更高版本（含 npm）、curl 和 tar。对局需要至少一个已登录的 AI CLI。

首次安装请运行以下命令。运行前可以[查看安装脚本](install.sh)。

```sh
curl -fsSL https://raw.githubusercontent.com/weig/go-dojo/main/install.sh | sh
```

脚本无需 sudo。应用安装在 `~/.godojo`，命令位于 `~/.local/bin/godojo`。如果终端提示找不到命令，请运行 `export PATH="$HOME/.local/bin:$PATH"` 并把该行加入 shell 配置。

以后在任意目录运行以下命令即可升级。如果旧版还没有 `update` 命令，请先重新运行上面的安装命令一次。

```sh
godojo update
```

升级会从 `main` 下载最新源码包。与已安装的包相同时跳过构建，下载或构建失败时保留旧版。升级不会中断当前对局。若服务正在运行，请等所有对局结束后执行 `godojo stop` 和 `godojo start`，让新版本生效。

## 启动与停止

```sh
godojo start
```

第一次运行会启动后台服务并打开浏览器。再次运行会复用服务，在新的配置页选择对手和执色，原对局继续保留。无图形环境可用 `NO_OPEN=1 godojo start` 只打印地址。日志保存在 `~/.godojo/server.log`。

```sh
godojo stop
```

停止会结束全部对局并通知已打开的配置页和对局页。

## 登录与引擎检测

配置页自动检查所选 CLI 的登录状态。这个步骤不会调用模型。Claude Code 和 Codex 检查本机登录信息，Antigravity 查询账号用量，可能需要联网。明确未登录或已过期时，请按页面提示登录并点击「重新检测」。检查超时会显示「待确认」，仍可尝试开局。

「已登录」仅表示 CLI 报告有登录凭证。点击「测试连接」并确认后，GoDojo 才会用空棋盘发起一次独立的模型请求，可能消耗额度。测试不查询棋谱，也不使用现有对局数据。

如果终端能运行 Codex，配置页却找不到它，先在同一终端运行

```sh
command -v codex
godojo doctor
```

`godojo doctor` 会对比当前终端与后台服务最近检测到的程序路径和版本。若两边不同，先结束所有对局，再从能运行 Codex 的终端重启服务。GoDojo 也会检查 Homebrew、fnm、nvm 等常见安装位置。自定义安装路径可以通过环境变量指定，例如确认第一条命令返回绝对路径后运行

```sh
godojo stop
GODOJO_CODEX_BIN="$(command -v codex)" godojo start
```

Claude Code 和 Antigravity 分别使用 `GODOJO_CLAUDE_BIN` 和 `GODOJO_AGY_BIN`。请使用可信的 CLI 可执行文件路径。不要在反馈中粘贴凭证、登录输出或包含个人信息的完整路径。

## 对局

- 选择 AI 执色、引擎和棋盘。默认你执黑先行，使用 9 路棋盘。鼠标单击交叉点落子，触屏在同一点轻触两次。键盘可用方向键移动、回车确认。
- 服务器禁止自杀和全局同形。双方连续停手后实盘数子，白贴 7.5 分。请在停手前提净死子。引擎出错时可重试，重建会话并保留棋局。
- 刷新原对局地址可以继续。棋局保存在服务进程内，重启后消失。各 CLI 可能单独保存本地对话记录。
- 云端引擎需要网络和账号额度，会收到当前棋盘、完整本局棋谱、提子信息和规则。登录状态和额度都可能在对局过程中发生变化。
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
