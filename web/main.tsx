import { createRoot } from 'react-dom/client'
import { useState, useEffect, useRef, type ReactNode } from 'react'
import {
  BookOpen,
  Volume2,
  VolumeX,
  Check,
  ChevronDown,
  RefreshCw,
  Play,
  Globe,
  LoaderCircle,
  X,
  ArrowLeft,
  Flag,
  SkipForward,
  RotateCcw,
  Grid3X3,
  Bot,
} from 'lucide-react'
import { Illustration, Scenery, StoneDefs } from './Art.tsx'
import {
  columns,
  coord,
  other,
  gomokuSize,
  type Color,
  type GameType,
  type Result,
} from '../server/rules.ts'
import type { Engine, Config } from '../server/agents.ts'
import type { Login } from '../server/engines.ts'
import type { State } from '../server/games.ts'
import './font.css'
import './style.css'

const gameNames = { go: '围棋', gomoku: '五子棋' }
const color = (c: Color) => (c === 'B' ? '黑' : '白')
const token = document.querySelector<HTMLMetaElement>('meta[name=dojo]')!.content
async function api<T>(path: string, data?: object): Promise<T> {
  const response = await fetch(
    '/api/' + path,
    data
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Dojo': token },
          body: JSON.stringify(data),
        }
      : {},
  )
  const value = await response.json()
  if (!response.ok) throw Object.assign(Error(value.error || '请求失败'), { state: value.state })
  return value
}
const errorText = (err: unknown) =>
  err instanceof Error && !(err instanceof TypeError) ? err.message : '连接失败，请检查服务'
let audio: AudioContext | undefined
function enableSound() {
  if (!window.AudioContext) return
  audio ??= new AudioContext()
  void audio.resume()
}
function sound() {
  if (!audio) return
  const ctx = audio
  for (const hz of [770, 1250, 2450]) {
    const osc = ctx.createOscillator(),
      gain = ctx.createGain()
    osc.frequency.value = hz
    gain.gain.value = 0.075
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.08)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + 0.09)
  }
}
function Stone({ c }: { c: Color }) {
  return <i className={'stone ' + c} />
}
function Modal({ children, close }: { children: ReactNode; close: () => void }) {
  const el = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    el.current?.showModal()
  }, [])
  return (
    <dialog ref={el} onCancel={close}>
      <button className="icon exit" aria-label="关闭" onClick={close}>
        <X />
      </button>
      {children}
    </dialog>
  )
}
const statusLabels = {
  checking: '检查中',
  present: '已登录',
  missing: '未登录',
  expired: '已过期',
  unknown: '待确认',
  testing: '测试中',
  verified: '连接成功',
  failed: '测试失败',
}
type Status = keyof typeof statusLabels
function Setup({
  start,
  busy,
  gameType,
  choose,
}: {
  start: (c: Config) => void
  busy: boolean
  gameType: GameType
  choose: (type: GameType) => void
}) {
  const go = gameType === 'go'
  const [engines, setEngines] = useState<Engine[]>([]),
    [loading, setLoading] = useState(true)
  const [engine, setEngine] = useState(''),
    [err, setErr] = useState('')
  const [status, setStatus] = useState<Status>('checking')
  const [aiColor, pick] = useState<Color>('W'),
    [size, resize] = useState(9),
    [online, toggle] = useState(false)
  async function refresh(manual = false) {
    setLoading(true)
    setStatus('checking')
    setErr('')
    try {
      const list = await api<Engine[]>(manual ? 'engines/refresh' : 'engines', manual ? {} : undefined)
      setEngines(list)
      setEngine(
        list.find((e) => e.id === engine && !e.reason)?.id ?? list.find((e) => !e.reason)?.id ?? '',
      )
    } catch (e) {
      setErr(errorText(e))
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    void refresh(true)
  }, [])
  const selected = engines.find((e) => e.id === engine)
  useEffect(() => {
    if (!selected || loading) return
    let current = true
    setErr('')
    setStatus('checking')
    api<{ status: Login }>('engines/login', { engineId: selected.id })
      .then((r) => {
        if (current) setStatus(r.status)
      })
      .catch(() => {
        if (current) setStatus('unknown')
      })
    return () => {
      current = false
    }
  }, [selected, loading])
  const blocked = status === 'missing' || status === 'expired'
  const testing = status === 'testing'
  async function testConnection() {
    if (
      !selected ||
      !window.confirm(
        '将用空棋盘向 ' + selected.name + ' 发送一次模型请求，可能消耗账号额度。继续吗？',
      )
    )
      return
    setErr('')
    setStatus('testing')
    try {
      await api('engines/test', { engineId: selected.id, gameType })
      setStatus('verified')
    } catch (e) {
      setErr(errorText(e))
      setStatus('failed')
    }
  }
  return (
    <main className="setup">
      <section className="hero">
        <div className="headline">
          <h1>{gameNames[gameType]}陪练</h1>
          <span className="seal">弈</span>
        </div>
        <div className="tagline">与 AI 对弈，磨练棋艺</div>
        <Illustration gomoku={!go} />
      </section>
      <section className="panel config">
        <div className="between">
          <h2>对局设置</h2>
          <div role="group" aria-label="棋种" className="game-type">
            {(['go', 'gomoku'] as const).map((type) => (
              <button
                key={type}
                aria-pressed={gameType === type}
                disabled={busy || testing}
                onClick={() => choose(type)}
              >
                {gameNames[type]}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <h3>AI 执色</h3>
          <div className="options color">
            {(['B', 'W'] as const).map((c) => (
              <button key={c} aria-pressed={aiColor === c} onClick={() => pick(c)}>
                <Stone c={c} />
                <span>
                  {color(c)}棋<small>{c === 'B' ? 'AI 先行' : '你先行'}</small>
                </span>
                {aiColor === c && <Check size={16} />}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <div className="between">
            <h3>AI 引擎</h3>
            <button
              className="refresh"
              onClick={() => refresh(true)}
              disabled={loading || testing || busy}
            >
              <RefreshCw size={14} className={loading ? 'spin' : ''} />
              重新检测
            </button>
          </div>
          <div className="select">
            <Bot size={21} />
            <select
              aria-label="AI 引擎"
              disabled={loading || testing || busy}
              value={engine}
              onChange={(e) => {
                setStatus('checking')
                setEngine(e.target.value)
              }}
            >
              {!selected && <option value="">{loading ? '正在检测…' : '暂无可用引擎'}</option>}
              {engines.map((e) => (
                <option key={e.id} disabled={!!e.reason} value={e.id}>
                  {e.name}
                  {e.reason ? ' · ' + e.reason : ''}
                </option>
              ))}
            </select>
            {selected && (
              <span role="status" className={'ready ' + status}>
                {statusLabels[status]}
              </span>
            )}
            <ChevronDown size={17} />
          </div>
          {selected && (
            <div className="between auth">
              {blocked ? (
                <small>
                  请在终端运行{' '}
                  <code>
                    {
                      { claude: 'claude auth login', codex: 'codex login', agy: 'agy login' }[
                        selected.id
                      ]
                    }
                  </code>{' '}
                  后重新检测
                </small>
              ) : (
                <>
                  <small>
                    {status === 'verified'
                      ? '模型已正常响应'
                      : testing
                        ? '正在验证模型响应…'
                        : status === 'checking'
                          ? '正在检查登录状态…'
                          : status === 'unknown'
                            ? '无法确认登录，可测试连接'
                            : '可在开局前验证模型响应'}
                  </small>
                  <button
                    className="refresh"
                    disabled={busy || testing || loading || status === 'checking'}
                    onClick={testConnection}
                  >
                    测试连接
                  </button>
                </>
              )}
            </div>
          )}
          {err && <p role="alert">{err}</p>}
          {!loading && engines.some((e) => e.reason) && (
            <details className="diagnostics">
              <summary>找不到已安装的引擎？</summary>
              <small>
                在终端运行 <code>godojo doctor</code>，对比终端和后台服务检测到的路径。若刚安装或切换了
                Node 版本，请在对局结束后重启服务。
              </small>
            </details>
          )}
          {!loading && !selected && <small>未找到可用的 CLI。请检查安装路径，再重新检测。</small>}
        </div>
        {go ? (
          <>
            <div className="field">
              <h3>棋盘大小</h3>
              <div className="options sizes">
                {[9, 13, 19].map((n) => (
                  <button key={n} aria-pressed={size === n} onClick={() => resize(n)}>
                    <Grid3X3 size={17} />
                    {n} 路
                  </button>
                ))}
              </div>
            </div>
            <label className="toggle">
              <Globe size={19} />
              允许 AI 查询互联网棋谱
              <input
                type="checkbox"
                role="switch"
                checked={online}
                onChange={(e) => toggle(e.target.checked)}
              />
              <span />
            </label>
            {online && <small className="privacy">从 CWI 下载公开棋谱，在本机匹配局面。</small>}
          </>
        ) : (
          <div className="gomoku-info">
            <Grid3X3 size={18} />
            {gomokuSize} × {gomokuSize} · 无禁手，连成五子或以上即胜
          </div>
        )}
        <button
          className="primary"
          disabled={!selected || loading || busy || blocked || testing || status === 'checking'}
          onClick={() =>
            selected &&
            start({
              engineId: selected.id,
              gameType,
              aiColor,
              size: go ? size : gomokuSize,
              allowOnlineKifu: go && online,
            })
          }
        >
          {busy ? <LoaderCircle className="spin" /> : <Play size={18} fill="currentColor" />}开始对局
        </button>
        <small className="hint">云端 AI 会接收本局棋谱，可能消耗账号额度</small>
      </section>
    </main>
  )
}

function Board({ s, move, disabled }: { s: State; move: (m: string) => void; disabled: boolean }) {
  const n = s.size,
    last = s.timeline.at(-1),
    points = n === 9 ? [2, 4, 6] : [3, (n - 1) / 2, n - 4]
  const [select, set] = useState(''),
    [focus, focusAt] = useState(Math.floor((n * n) / 2))
  const grid = useRef<SVGSVGElement>(null)
  const touch = useRef(false)
  useEffect(() => set(''), [s.revision])
  const v = n + 1
  function key(e: React.KeyboardEvent<SVGGElement>, i: number) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      if (!disabled) move(coord(i, n))
      return
    }
    const j = i + ({ ArrowDown: n, ArrowUp: -n, ArrowLeft: -1, ArrowRight: 1 }[e.key] ?? 0)
    if (i !== j) {
      e.preventDefault()
      grid.current?.querySelector<SVGGElement>('[data-i="' + j + '"]')?.focus()
    }
  }
  return (
    <section>
      <svg
        ref={grid}
        className={'board' + (disabled ? ' locked' : '')}
        viewBox={'0 0 ' + v + ' ' + v}
        aria-label={gameNames[s.gameType] + '棋盘'}
      >
        <StoneDefs />
        <rect width={v} height={v} fill="url(#wood)" />
        <rect width={v} height={v} opacity=".21" filter="url(#grain)" />
        {Array.from({ length: n }, (_, i) => (
          <g key={i}>
            <path
              d={'M1 ' + (i + 1) + 'H' + n + ' M' + (i + 1) + ' 1V' + n}
              stroke="#513417"
              strokeWidth={0.002 * v}
              fill="none"
            />
            {[0.39, n + 0.61].map((k) => (
              <g
                key={k}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={0.024 * v}
                fill="#67451f"
              >
                <text x={i + 1} y={k}>
                  {columns[i]}
                </text>
                <text x={k} y={i + 1}>
                  {n - i}
                </text>
              </g>
            ))}
          </g>
        ))}
        {s.board.flatMap((r, y) =>
          [...r].map((c, x) => {
            const i = y * n + x,
              m = coord(i, n),
              winning = s.result?.winningLine?.includes(m),
              owner = s.result?.territory?.[y][x],
              star =
                points.includes(x) &&
                points.includes(y) &&
                (n === 19 || (x === points[1]) === (y === points[1]))
            return (
              <g
                className="cell"
                key={i}
                transform={'translate(' + (x + 1) + ' ' + (y + 1) + ')'}
                tabIndex={!disabled && i === focus ? 0 : -1}
                data-i={i}
                onFocus={() => focusAt(i)}
                onKeyDown={(e) => key(e, i)}
                role="button"
                aria-disabled={disabled}
                aria-label={m + (c === '.' ? '' : color(c as Color) + '棋')}
                onPointerDown={(e) => {
                  touch.current = e.pointerType === 'touch'
                }}
                onClick={() => {
                  if (disabled) return
                  if (touch.current && m !== select) {
                    set(m)
                    return
                  }
                  move(m)
                }}
              >
                {star && <circle r=".08" fill="#452e19" />}
                {c !== '.' ? (
                  <>
                    <circle r=".46" cx=".03" cy=".05" fill="#472706" opacity=".55" />
                    <circle r=".46" fill={'url(#' + c + ')'} />
                    {winning ? (
                      <circle
                        className="winning"
                        r=".32"
                        stroke={c === 'B' ? '#ffcf67' : '#ae3c22'}
                        strokeWidth=".07"
                        fill="none"
                      />
                    ) : (
                      last?.move === m && (
                        <circle
                          r=".15"
                          stroke={c === 'B' ? 'white' : '#205c56'}
                          strokeWidth=".045"
                          fill="none"
                        />
                      )
                    )}
                  </>
                ) : (
                  <>
                    {last?.captured.includes(m) && (
                      <circle
                        key={last.n}
                        className="removed"
                        r=".44"
                        fill={'url(#' + other(last.color) + ')'}
                      />
                    )}
                    {owner && owner !== '.' && (
                      <rect
                        x="-.12"
                        y="-.12"
                        width=".24"
                        height=".24"
                        fill={owner === 'W' ? 'white' : 'black'}
                      />
                    )}
                    {!disabled && (
                      <circle
                        className={'ghost ' + (select === m ? 'show' : '')}
                        r=".44"
                        fill={'url(#' + s.toPlay + ')'}
                      />
                    )}
                  </>
                )}
                <rect className="target" x="-.5" y="-.5" width="1" height="1" fill="transparent" />
              </g>
            )
          }),
        )}
      </svg>
      {select && !disabled && <div className="touch">再次轻触 {select} 落子</div>}
    </section>
  )
}
function resultText(result: Result) {
  if (!result.winner) return '和棋 · 棋盘已满'
  const reason = result.winningLine ? '五子连珠' : result.margin ? result.margin + ' 分' : '对方认输'
  return color(result.winner) + '方胜 · ' + reason
}

function Match({
  s,
  busy,
  submit,
  start,
  back,
}: {
  s: State
  busy: boolean
  submit: (m: string) => void
  start: (c: Config) => void
  back: () => void
}) {
  const [seconds, set] = useState(0),
    [confirm, ask] = useState(false)
  const go = s.gameType === 'go'
  const thinking = s.phase === 'AI_THINKING',
    human = s.phase === 'HUMAN_TURN',
    done = s.result
  const engine = { claude: 'Claude Code', codex: 'Codex', agy: 'Antigravity' }[s.config.engineId]
  useEffect(() => {
    const tick = () => set(Math.max(0, Math.floor((Date.now() - s.since) / 1000)))
    tick()
    if (thinking) {
      const t = setInterval(tick, 1000)
      return () => clearInterval(t)
    }
  }, [s.since, thinking])
  const last = s.timeline.at(-1)
  const status = done
    ? resultText(done)
    : human
      ? '你执' + color(s.toPlay) + '，请落子'
      : thinking
        ? s.message || color(s.toPlay) + '方 AI 正在思考…'
        : '对局已暂停'
  return (
    <main className="match">
      <Board s={s} move={submit} disabled={!human || busy} />
      <section className="panel side">
        <div className="between info">
          <span>
            {go ? s.size + ' 路' : '五子棋'} ·{' '}
            {s.timeline.length ? '第 ' + s.timeline.length + ' 手' : '黑先'}
          </span>
          <span>{go ? (s.config.allowOnlineKifu ? '允许查谱' : '查谱关闭') : '自由规则'}</span>
        </div>
        <h2 role="status">
          {thinking && <LoaderCircle className="spin" size={21} />}
          {status}
          {thinking && <small>{seconds}s</small>}
        </h2>
        {s.book && <small>{s.book}</small>}
        {(['B', 'W'] as const).map((c) => (
          <div key={c} className={'player ' + (!done && s.toPlay === c ? 'active' : '')}>
            <Stone c={c} />
            <b>{s.config.aiColor === c ? engine : '你'}</b>
            <span>{color(c)}棋</span>
            {go && <span>提 {s.captures[c]} 子</span>}
          </div>
        ))}
        {done?.points &&
          (['B', 'W'] as const).map((c) => {
            const stones = s.board.join('').split(c).length - 1
            return (
              <p key={c}>
                {color(c)}棋　{stones} 子 + {done.points![c] - stones - (c === 'W' ? 7.5 : 0)} 空
                {c === 'W' ? ' + 7.5' : ''} = {done.points![c]} 分
              </p>
            )
          })}
        <details open className="history">
          <summary>落子记录</summary>
          <div>
            {!last
              ? '等待第一手'
              : s.timeline.toReversed().map((t) => (
                  <div key={t.n}>
                    <span>{t.n}</span>
                    {color(t.color)}　
                    {t.move === 'PASS' ? '停一手' : t.move === 'RESIGN' ? '认输' : t.move}{' '}
                    {t.captured.length > 0 && (
                      <strong>
                        提 {t.captured.length} 子 · {t.captured.join('、')}
                      </strong>
                    )}
                  </div>
                ))}
          </div>
        </details>
        {last?.move === 'PASS' && !done && <p>上一手已停，再停一手将立即计分。</p>}
        {s.phase === 'PAUSED' && (
          <>
            <p role="alert">{s.message}</p>
            <button className="primary" disabled={busy} onClick={() => submit('RETRY')}>
              <RefreshCw size={18} />
              重试
            </button>
          </>
        )}
        {done ? (
          <>
            <button className="primary" disabled={busy} onClick={() => start(s.config)}>
              <RotateCcw size={18} />
              再来一局
            </button>
            <button className="return" onClick={back}>
              <ArrowLeft size={17} />
              返回设置
            </button>
          </>
        ) : (
          <div className="options actions">
            {go && (
              <button disabled={!human || busy} onClick={() => submit('PASS')}>
                <SkipForward size={18} />
                停一手
              </button>
            )}
            <button disabled={busy} onClick={() => ask(true)}>
              <Flag size={17} />
              认输
            </button>
          </div>
        )}
      </section>
      {confirm && !done && (
        <Modal close={() => ask(false)}>
          <h2>确认认输？</h2>
          <p>本局将立即结束。</p>
          <div className="options">
            <button onClick={() => ask(false)}>继续对局</button>
            <button
              onClick={() => {
                ask(false)
                submit('RESIGN')
              }}
            >
              确认认输
            </button>
          </div>
        </Modal>
      )}
    </main>
  )
}
function App() {
  const [gameType, choose] = useState<GameType>('go')
  const [s, set] = useState<State>(),
    [busy, lock] = useState(false),
    [rules, show] = useState(false)
  const [error, warn] = useState(''),
    [silent, mute] = useState(false),
    [stopped, stop] = useState(false),
    [disconnected, offline] = useState(false)
  const currentType = s?.gameType ?? gameType
  useEffect(() => {
    document.title = 'GoDojo · ' + gameNames[currentType] + '陪练'
  }, [currentType])
  const path = location.pathname.split('/')[2]
  const active = useRef<State | undefined>(undefined),
    muted = useRef(false)
  function update(next: State) {
    const cur = active.current
    if (cur && cur.id === next.id) {
      if (next.revision <= cur.revision) return
      if (
        next.timeline.length > cur.timeline.length &&
        !muted.current &&
        next.timeline.at(-1)!.move.length <= 3
      )
        sound()
    }
    active.current = next
    set(next)
  }
  useEffect(() => {
    if (!path || s) return
    api<State>('games/' + path)
      .then(update)
      .catch((e) => {
        history.replaceState({}, '', '/')
        warn(errorText(e))
      })
  }, [])
  useEffect(() => {
    if (stopped) return
    const events = new EventSource(s ? '/api/games/' + s.id + '/events' : '/api/events')
    events.addEventListener('shutdown', () => {
      events.close()
      stop(true)
    })
    events.onmessage = (e) => {
      const next = JSON.parse(e.data)
      if (next.id === active.current?.id) update(next)
    }
    events.onerror = () => offline(true)
    events.onopen = () => offline(false)
    return () => events.close()
  }, [s?.id, stopped])
  useEffect(() => {
    if (error) {
      const t = setTimeout(() => warn(''), 4200)
      return () => clearTimeout(t)
    }
  }, [error])
  async function request(path: string, data: object) {
    if (busy || disconnected || stopped) return
    enableSound()
    lock(true)
    warn('')
    try {
      const next = await api<State>(path, data)
      history.replaceState({}, '', '/game/' + next.id)
      update(next)
    } catch (e: any) {
      if (e.state) update(e.state)
      warn(errorText(e))
    } finally {
      lock(false)
    }
  }
  const start = (config: Config) => request('games', config)
  function submit(move: string) {
    if (!s) return
    void request('games/' + s.id + (move === 'RETRY' ? '/retry' : '/moves'), {
      move,
      expectedRevision: s.revision,
      requestId: crypto.randomUUID(),
    })
  }
  if (stopped)
    return (
      <div className="app">
        <Scenery />
        <section role="alert" className="panel stopped">
          <h2>与服务器的连接已断开</h2>
          <p>GoDojo 已停止，所有对局已结束。</p>
          <p>
            在终端运行 <code>godojo start</code> 即可打开新对局。
          </p>
        </section>
      </div>
    )
  return (
    <div className={s ? 'app playing' : 'app'}>
      <Scenery />
      <header>
        <div className="logo">
          <svg viewBox="0 0 40 40" width="38">
            <rect width="40" height="40" rx="11" fill="#165e55" />
            <path d="M13 5V35M27 5V35M5 13H35M5 27H35" stroke="#a2c7b8" strokeWidth="1.4" />
            <circle cx="13" cy="13" r="6.3" fill="#fff" />
            <circle cx="27" cy="27" r="6.3" fill="#102827" />
          </svg>
          GoDojo
        </div>
        <nav>
          <button
            className="icon"
            aria-label={silent ? '开启声音' : '关闭声音'}
            onClick={() => {
              enableSound()
              muted.current = !silent
              mute(!silent)
              if (silent) sound()
            }}
          >
            {silent ? <VolumeX /> : <Volume2 />}
          </button>
          <button className="help" onClick={() => show(true)}>
            <BookOpen size={18} />
            规则说明
          </button>
        </nav>
      </header>
      {s ? (
        <Match
          key={s.id}
          s={s}
          submit={submit}
          busy={busy}
          start={start}
          back={() => location.assign('/')}
        />
      ) : path && !error ? (
        <div className="loading">正在恢复对局…</div>
      ) : (
        <Setup busy={busy} start={start} gameType={gameType} choose={choose} />
      )}
      {(error || disconnected) && (
        <div role="alert" className="toast">
          {error || '与服务器断开，正在重新连接…'}
        </div>
      )}
      {rules && (
        <Modal close={() => show(false)}>
          {currentType === 'gomoku' ? (
            <>
              <h2>五子棋规则</h2>
              <h3>落子</h3>
              <p>
                在 {gomokuSize} × {gomokuSize}{' '}
                棋盘上，黑先白后，轮流在空交叉点落一子。落子后不能移动或移除。双方均无禁手，不能停手。
              </p>
              <h3>胜负</h3>
              <p>
                横、竖或斜线上先连成五子或以上的一方获胜。棋盘下满且无人获胜则为和棋。认输立即结束。
              </p>
            </>
          ) : (
            <>
              <h2>围棋规则</h2>
              <h3>落子与提子</h3>
              <p>
                黑先白后，轮流在空交叉点落子。同色棋子上下左右相连成块，紧邻的空点是气。落子后先提掉无气的对方棋块。
              </p>
              <h3>禁入点</h3>
              <p>提子后己方仍无气的落子无效。落子后的盘面也不能与本局任何历史盘面相同。</p>
              <h3>终局与计分</h3>
              <p>
                连续两次停手即按实盘计分，请先提净死子。每颗在盘棋子和每个仅由己方围住的空点各计 1
                分，提子不另计分，白贴 7.5 分。认输立即结束。
              </p>
            </>
          )}
          <button className="primary" onClick={() => show(false)}>
            知道了
          </button>
        </Modal>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
