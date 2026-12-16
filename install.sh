#!/bin/sh
# Keep the installer inside a function so a truncated download cannot run half of it.
set -eu

install_godojo() {
  umask 077
  for tool in curl tar node npm; do
    if ! command -v "$tool" >/dev/null 2>&1; then
      echo "缺少 $tool，请先安装 curl、tar 和 Node.js 24 或更新版本（含 npm）。" >&2
      exit 1
    fi
  done
  if ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 24 ? 0 : 1)'; then
    echo '需要 Node.js 24 或更新版本。' >&2
    exit 1
  fi
  base="$HOME/.godojo"
  bin="$HOME/.local/bin"
  source_url='https://codeload.github.com/weig/go-dojo/tar.gz/refs/heads/main'
  mkdir -p "$base/releases" "$bin"
  if [ -e "$bin/godojo" ] || [ -L "$bin/godojo" ]; then
    if [ ! -L "$bin/godojo" ] || [ "$(readlink "$bin/godojo")" != "$base/current/godojo" ]; then
      echo "$bin/godojo 已存在，已取消安装以保护原文件。" >&2
      exit 1
    fi
  fi
  stage=$(mktemp -d "$base/releases/build.XXXXXXXX")
  trap 'if [ -n "$stage" ]; then rm -rf "$stage"; fi' EXIT
  trap 'exit 1' HUP INT TERM
  echo '正在下载 GoDojo…'
  curl -fsSL --retry 2 --proto '=https' --proto-redir '=https' "$source_url" -o "$stage/source.tar.gz"
  # Compare the downloaded archive with the last completed installation.
  digest=$(node -e '
    const data = require("node:fs").readFileSync(process.argv[1])
    console.log(require("node:crypto").createHash("sha256").update(data).digest("hex"))
  ' "$stage/source.tar.gz")
  if [ "${1:-}" = --update ] && [ -x "$base/current/godojo" ] &&
     [ -f "$base/current/dist/index.html" ] && [ -f "$base/current/.archive-sha256" ] &&
     [ "$digest" = "$(cat "$base/current/.archive-sha256")" ]; then
    echo 'GoDojo 已是最新版本。'
    return 0
  fi
  tar -xzf "$stage/source.tar.gz" --strip-components=1 -C "$stage"
  rm "$stage/source.tar.gz"
  (
    cd "$stage"
    npm ci --include=dev --ignore-scripts --no-audit --no-fund
    npm run build
    npm prune --omit=dev --ignore-scripts --no-audit --no-fund
    chmod +x godojo
    ./godojo --help >/dev/null
    node -e "import('./server/index.ts')"
  ) </dev/null
  printf '%s\n' "$digest" > "$stage/.archive-sha256"
  # Publish only a complete build. Keep any running server in its original directory.
  node - "$base" "$stage" "$bin" <<'JS'
const fs = require('node:fs')
const [base, build, bin] = process.argv.slice(2)
const current = base + '/current'
const command = bin + '/godojo'
const next = build + '.link'
fs.symlinkSync(build, next)
try {
  if (!fs.lstatSync(command, {throwIfNoEntry:false})) fs.symlinkSync(current + '/godojo', command)
  fs.renameSync(next, current)
} finally {
  fs.rmSync(next, {force:true})
}
JS
  stage=''
  if [ "${1:-}" = --update ]; then
    echo 'GoDojo 升级完成。'
  else
    echo 'GoDojo 安装完成。以后可运行 godojo update 升级。'
  fi
  case ":${PATH}:" in
    *":$bin:"*) ;;
    *) echo '请先执行以下命令，并将它加入 shell 配置以供以后使用。'
       # shellcheck disable=SC2016
       echo 'export PATH="$HOME/.local/bin:$PATH"' ;;
  esac
  if [ -S "$base/control.sock" ]; then
    echo '当前服务保留原版本。结束对局后执行 godojo stop，再运行 godojo start 使用新版本。'
  else
    echo '运行 godojo start 开始对局，godojo stop 停止服务。'
  fi
}

install_godojo "$@"
