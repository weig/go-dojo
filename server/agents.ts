import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { columns, type Color } from './rules.ts'

export const names = { claude: 'Claude Code', codex: 'Codex', agy: 'Antigravity' }
export type EngineId = keyof typeof names
export type Config = { engineId: EngineId; aiColor: Color; size: number; allowOnlineKifu: boolean }
export type Engine = { id: EngineId; name: string; version: string; reason: string }
const flags = {
  claude: ['--tools', '--safe-mode', '--strict-mcp-config', '--resume', '--system-prompt'],
  codex: ['--ignore-user-config', '--sandbox', '--json', 'resume'],
  agy: ['--conversation', '--settings', '--disable-slash-commands', 'stream-json'],
}
const run = promisify(execFile)
export async function detect(): Promise<Engine[]> {
  return Promise.all(
    (Object.keys(names) as EngineId[]).map(async (id) => {
      const config = { id, name: names[id], version: '', reason: '' }
      try {
        const [version, help] = await Promise.all(
          [['--version'], id === 'codex' ? ['exec', '--help'] : ['--help']].map((args) =>
            run(id, args, { timeout: 3000 }),
          ),
        )
        config.version = (version.stdout + version.stderr).match(/\d+\.\d+\.\d+/)?.[0] ?? ''
        if (!flags[id].every((f) => (help.stdout + help.stderr).includes(f))) config.reason = '版本不支持'
      } catch (e) {
        config.reason = (e as NodeJS.ErrnoException).code === 'ENOENT' ? '未安装' : '检测失败'
      }
      return config
    }),
  )
}

const doc = readFileSync(new URL('../docs/agent-prompt.md', import.meta.url), 'utf8').replaceAll(
  '\r\n',
  '\n',
)
export function prompt(c: Config) {
  const template = doc.split('```text\n')[1].split('```')[0]
  const policy = [...doc.matchAll(/^> (.+)$/gm)][Number(c.allowOnlineKifu)][1]
  return template
    .replace('{{color}}', c.aiColor === 'B' ? '黑棋（B）' : '白棋（W）')
    .replaceAll('{{size}}', String(c.size))
    .replace('{{columns}}', columns.slice(0, c.size))
    .replace('{{komi}}', '7.5')
    .replace('{{kifuPolicy}}', policy)
}
export function parseMove(text: string) {
  const match = /^\s*\{\s*"move"\s*:\s*"([A-Z][0-9]{1,2}|PASS|RESIGN)"\s*\}\s*$/.exec(text)
  return match?.[1] ?? null
}

function invoke(
  id: EngineId,
  args: string[],
  cwd: string,
  input: string,
  signal: AbortSignal,
): Promise<string> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted()
    const child = spawn(id, args, { cwd, detached: true, stdio: 'pipe' })
    let stdout = '',
      stderr = '',
      stopped = false,
      pending = ''
    function stop(message: string) {
      if (stopped) return
      stopped = true
      if (child.pid)
        try {
          process.kill(-child.pid, 'SIGKILL')
        } catch {
          child.kill('SIGKILL')
        }
      reject(Error(message))
    }
    const cancel = () => stop('已取消')
    const timeout = setTimeout(() => stop('AI 响应超时，请重试'), 60000)
    signal.addEventListener('abort', cancel, { once: true })
    child.stdin.on('error', () => {})
    child.stdout.setEncoding('utf8').on('data', (s) => {
      stdout += s
      if (stdout.length > 1_000_000) stop('引擎输出过长')
      if (id === 'claude' || stopped) return
      const lines = (pending + s).split('\n')
      pending = lines.pop()!
      for (const line of lines) {
        if (!line.trim()) continue
        try {
          const event = JSON.parse(line)
          if (id === 'agy' && event.event === 'init' && event.init?.permission_mode !== 'strict')
            return stop('Antigravity 未启用严格权限')
          if (event.step_update && !allowedSteps.includes(event.step_update.step_type))
            return stop('引擎请求了不允许的工具')
          if (event.item && !['agent_message', 'reasoning'].includes(event.item.type))
            return stop('引擎请求了不允许的工具')
        } catch {
          return stop('引擎事件格式错误')
        }
      }
    })
    child.stderr.setEncoding('utf8').on('data', (s) => {
      stderr = (stderr + s).slice(-6000)
    })
    child.on('error', () => stop('无法启动引擎，请检查安装'))
    child.on('close', (code) => {
      clearTimeout(timeout)
      signal.removeEventListener('abort', cancel)
      if (stopped) return
      if (code === 0) return resolve(stdout)
      const msg = stderr + stdout
      if (/not logged|login|authenticat|401|sign in/i.test(msg))
        reject(Error('请在终端登录 ' + names[id] + ' 后重试'))
      else if (/limit reached|quota|rate.limit|429|usage limit/i.test(msg))
        reject(Error('引擎额度不足或请求受限，请稍后重试'))
      else reject(Error('引擎调用失败，请检查网络和登录状态后重试'))
    })
    child.stdin.end(input)
  })
}
export interface Opponent {
  ask(input: string, signal: AbortSignal): Promise<string>
  close(): void
}
const allowedSteps = ['user_input', 'system_message', 'agent_response']
export function session(c: Config): Opponent {
  const dir = mkdtempSync(join(tmpdir(), 'godojo-')),
    system = prompt(c)
  let thread = ''
  return {
    close() {
      rmSync(dir, { recursive: true, force: true })
    },
    async ask(input, signal) {
      if (c.engineId === 'agy') {
        const settings = {
          toolPermission: 'strict',
          permissions: {
            deny: [
              'command',
              'read_file',
              'write_file',
              'read_url',
              'execute_url',
              'download_url',
              'mcp',
            ].map((name) => name + '(*)'),
          },
        }
        const args = [
          '--settings',
          JSON.stringify(settings),
          '--disable-slash-commands',
          '--output-format',
          'stream-json',
        ]
        if (thread) args.push('--conversation', thread)
        args.push('-p', system + '\n' + input)
        const raw = await invoke('agy', args, dir, '', signal)
        const events = raw
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line))
        const result = events.at(-1)?.result
        if (events[0].init?.permission_mode !== 'strict') throw Error('Antigravity 未启用严格权限')
        if (events.some((e) => e.step_update && !allowedSteps.includes(e.step_update.step_type)))
          throw Error('引擎请求了不允许的工具')
        if (
          result?.status !== 'SUCCESS' ||
          !result.conversation_id ||
          (thread && thread !== result.conversation_id) ||
          typeof result.response !== 'string'
        )
          throw Error('Antigravity 会话异常，请重试')
        thread = result.conversation_id
        return result.response
      }
      if (c.engineId === 'claude') {
        const id = thread || randomUUID()
        const raw = await invoke(
          'claude',
          [
            '-p',
            '--safe-mode',
            '--tools',
            '',
            '--strict-mcp-config',
            '--disable-slash-commands',
            '--permission-mode',
            'dontAsk',
            '--system-prompt',
            system,
            '--output-format',
            'json',
            thread ? '--resume' : '--session-id',
            id,
          ],
          dir,
          input,
          signal,
        )
        const r = JSON.parse(raw)
        if (r.is_error || typeof r.result !== 'string' || r.session_id !== id)
          throw Error('Claude 会话异常，请重试')
        thread = id
        return r.result
      }
      const args = [
        'exec',
        '--json',
        '--skip-git-repo-check',
        '--ignore-user-config',
        '--sandbox',
        'read-only',
        ...['shell_tool', 'unified_exec', 'apps', 'plugins', 'hooks', 'multi_agent'].flatMap((key) => [
          '--disable',
          key,
        ]),
        '-c',
        'web_search="disabled"',
        '-c',
        'model_reasoning_effort="low"',
      ]
      if (thread) args.push('resume', thread)
      const raw = await invoke('codex', [...args, '-'], dir, system + '\n' + input, signal)
      let reply = '',
        id = '',
        finished = false
      for (const line of raw.trim().split('\n')) {
        const e = JSON.parse(line)
        if (e.type === 'thread.started') id = e.thread_id
        if (e.type === 'turn.completed') finished = true
        if (e.item && !['agent_message', 'reasoning'].includes(e.item.type))
          throw Error('引擎请求了不允许的工具')
        if (e.type === 'item.completed' && e.item.type === 'agent_message') reply = e.item.text
      }
      if (!finished || !id || (thread && thread !== id) || !reply)
        throw Error('Codex 会话异常，请重试')
      thread = id
      return reply
    },
  }
}
