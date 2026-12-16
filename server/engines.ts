import { execFile } from 'node:child_process'
import { accessSync, constants, readdirSync, realpathSync, statSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, delimiter, dirname, isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'

export const names = { claude: 'Claude Code', codex: 'Codex', agy: 'Antigravity' }
export type EngineId = keyof typeof names
export type Engine = { id: EngineId; name: string; version: string; reason: string; binary?: string }
export type Login = 'present' | 'missing' | 'expired' | 'unknown'
export const loginCommand = { claude: 'claude auth login', codex: 'codex login', agy: 'agy login' }
const flags = {
  claude: ['--tools', '--safe-mode', '--strict-mcp-config', '--resume', '--system-prompt'],
  codex: ['--ignore-user-config', '--sandbox', '--json', 'resume'],
  agy: ['--conversation', '--settings', '--disable-slash-commands', 'stream-json'],
}
function versions(root: string, suffix: string) {
  try {
    return readdirSync(root)
      .filter((v) => /^v?\d+(\.\d+){1,2}$/.test(v))
      .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
      .map((v) => join(root, v, suffix))
  } catch {
    return []
  }
}
const defaults = () => ({ home: homedir(), path: process.env.PATH ?? '', env: process.env })
export function findBinary(
  id: EngineId,
  { home, path, env }: { home: string; path: string; env?: NodeJS.ProcessEnv } = defaults(),
) {
  const fnm = env?.FNM_DIR || join(home, '.local/share/fnm')
  const nvm = env?.NVM_DIR || join(home, '.nvm')
  const override = env?.['GODOJO_' + id.toUpperCase() + '_BIN']
  const dirs = [
    ...path.split(delimiter),
    ...(env ? [dirname(process.execPath), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin'] : []),
    ...[
      '.local/bin',
      '.codex/bin',
      '.npm-global/bin',
      '.volta/bin',
      '.bun/bin',
      'bin',
      '.local/share/pnpm',
      'Library/pnpm',
    ].map((d) => join(home, d)),
    join(fnm, 'aliases/default/bin'),
    ...versions(join(fnm, 'node-versions'), 'installation/bin'),
    ...versions(join(home, 'Library/Application Support/fnm/node-versions'), 'installation/bin'),
    ...versions(join(nvm, 'versions/node'), 'bin'),
    ...versions(join(home, '.local/share/mise/installs/node'), 'bin'),
    ...(env && id === 'codex'
      ? [
          '/Applications/Codex.app/Contents/Resources',
          join(home, 'Applications/Codex.app/Contents/Resources'),
        ]
      : []),
  ]
  const files = override ? [override] : [...new Set(dirs)].filter(isAbsolute).map((d) => join(d, id))
  for (const file of files) {
    if (!isAbsolute(file)) continue
    try {
      accessSync(file, constants.X_OK)
      if (statSync(file).isFile()) return join(realpathSync(dirname(file)), basename(file))
    } catch {
      continue
    }
  }
}
export function cliEnv(binary: string) {
  return {
    ...process.env,
    PATH: [isAbsolute(binary) ? dirname(binary) : '', dirname(process.execPath), process.env.PATH]
      .filter(Boolean)
      .join(delimiter),
  }
}
const run = promisify(execFile)
export async function detect(): Promise<Engine[]> {
  return Promise.all(
    (Object.keys(names) as EngineId[]).map(async (id) => {
      const binary = findBinary(id)
      const config: Engine = { id, name: names[id], version: '', reason: '', binary }
      if (!binary)
        return {
          ...config,
          reason: process.env['GODOJO_' + id.toUpperCase() + '_BIN'] ? '指定路径不可用' : '未找到命令',
        }
      try {
        const [version, help] = await Promise.all(
          [['--version'], id === 'codex' ? ['exec', '--help'] : ['--help']].map((args) =>
            run(binary, args, { timeout: 3000, env: cliEnv(binary) }),
          ),
        )
        config.version = (version.stdout + version.stderr).match(/\d+\.\d+\.\d+/)?.[0] ?? ''
        if (!flags[id].every((f) => (help.stdout + help.stderr).includes(f)))
          config.reason = '版本不支持'
      } catch {
        config.reason = '命令执行失败'
      }
      return config
    }),
  )
}

const unauthenticated =
  /not (?:logged|signed) in|please (?:log in|sign in|run \/login)|authentication_error|authentication failed|invalid (?:api key|access token|authentication)|(?:token|credentials?) (?:has |have )?expired|\b401\s+unauthorized|(?:status(?: code)?|HTTP(?:\/\d(?:\.\d)?)?|API Error)[\s":=]+401\b/i
export function failureMessage(id: EngineId, text: string) {
  if (/limit reached|quota|rate.limit|\b429\b|usage limit/i.test(text))
    return '引擎额度不足或请求受限，请稍后重试'
  if (unauthenticated.test(text)) return '认证失败，请在终端运行 ' + loginCommand[id] + ' 后重试'
  return '引擎调用失败，请检查网络和引擎配置后重试'
}
export function loginResult(id: EngineId, code: number, stdout: string, stderr = ''): Login {
  if (id === 'codex') {
    if (code === 0 && !unauthenticated.test(stdout + stderr)) return 'present'
  } else {
    try {
      const data = JSON.parse(stdout)
      if (id === 'claude') {
        if (data.loggedIn === false) return 'missing'
        if (code === 0 && data.loggedIn === true) {
          if (typeof data.loginExpiresAt === 'string' && Date.parse(data.loginExpiresAt) <= Date.now())
            return 'expired'
          return 'present'
        }
      } else if (code === 0 && data.status === 'SUCCESS') return 'present'
    } catch {
      /* Some CLIs report authentication errors as plain text. */
    }
  }
  return unauthenticated.test(stdout + stderr) ? 'missing' : 'unknown'
}
const statusArgs = {
  claude: ['--safe-mode', 'auth', 'status', '--json'],
  codex: ['login', 'status'],
  agy: ['usage', '--json'],
}
export async function checkLogin({ id, binary }: Engine): Promise<Login> {
  if (!binary) return 'unknown'
  try {
    const { stdout, stderr } = await run(binary, statusArgs[id], {
      cwd: tmpdir(),
      env: cliEnv(binary),
      timeout: id === 'agy' ? 8000 : 3000,
      maxBuffer: 256000,
    })
    return loginResult(id, 0, stdout, stderr)
  } catch (e) {
    const failure = e as { code?: number; stdout?: string; stderr?: string; killed?: boolean }
    if (failure.killed || typeof failure.code !== 'number') return 'unknown'
    return loginResult(id, failure.code, failure.stdout ?? '', failure.stderr)
  }
}
