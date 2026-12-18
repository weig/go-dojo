import { randomUUID } from 'node:crypto'
import { initial, play, forbidden, other, type Position } from './rules.ts'
import { session, parseMove, type Config, type Opponent } from './agents.ts'
import { lookup, type Reference } from './records.ts'

export type Phase = 'HUMAN_TURN' | 'AI_THINKING' | 'PAUSED' | 'FINISHED'
export type State = Omit<Position, 'history'> & {
  id: string
  config: Config
  revision: number
  phase: Phase
  message: string
  book: string
  since: number
}
export const errors: Record<string, string> = {
  PASS_NOT_ALLOWED: '五子棋不能停手',
  OCCUPIED: '这里已有棋子',
  OUT_OF_BOUNDS: '落点超出棋盘',
  SUICIDE: '落子后无气，不能自杀',
  SUPERKO: '全局同形禁止，不能在此回提',
  FINISHED: '本局已结束',
  WRONG_TURN: '还没轮到你',
}
export function turnInput(
  p: Position,
  forbiddenEmpty: Record<string, string>,
  rejected: { move: string | null; reason: string }[] = [],
  kifuReferences?: Reference[],
) {
  const go = p.gameType === 'go'
  const timeline = go ? p.timeline : p.timeline.map(({ n, color, move }) => ({ n, color, move }))
  return JSON.stringify({
    toPlay: p.toPlay,
    board: p.board,
    lastOpponentMove: timeline.at(-1) ?? null,
    timeline,
    ...(go && {
      captures: p.captures,
      consecutivePasses: p.consecutivePasses,
      forbiddenEmpty,
      kifuReferences,
    }),
    rejected,
  })
}

export class Game {
  id = randomUUID()
  config: Config
  position: Position
  phase: Phase = 'HUMAN_TURN'
  revision = 0
  message = ''
  book = ''
  since = Date.now()
  listeners = new Set<(s: State) => void>()
  requests = new Map<string, string>()
  controller?: AbortController
  agent: Opponent
  create: typeof session
  search: typeof lookup
  references?: Reference[]
  constructor(config: Config, create = session, search = lookup) {
    this.config = config
    this.create = create
    this.search = search
    this.position = initial(config.size, config.gameType)
    this.agent = create(config)
    this.advance()
  }
  snapshot(): State {
    const { history, ...p } = this.position
    return {
      ...p,
      id: this.id,
      config: this.config,
      revision: this.revision,
      phase: this.phase,
      message: this.message,
      book: this.book,
      since: this.since,
    }
  }
  publish() {
    this.revision++
    const s = this.snapshot()
    this.listeners.forEach((fn) => fn(s))
  }
  close() {
    this.controller?.abort()
    this.agent.close()
  }
  advance() {
    this.references = undefined
    this.message = ''
    this.since = Date.now()
    if (this.position.result) {
      this.phase = 'FINISHED'
      this.close()
    } else if (this.position.toPlay === this.config.aiColor) {
      this.phase = 'AI_THINKING'
      this.book = ''
    } else this.phase = 'HUMAN_TURN'
    this.publish()
    if (this.phase === 'AI_THINKING') void this.think()
  }
  submit(move: string, revision: number, key: string) {
    const identity = revision + ':' + move
    if (this.requests.get(key) === identity) return
    if (this.requests.has(key) || revision !== this.revision || this.position.result)
      throw Error('STALE')
    if (move === 'RETRY') {
      if (this.phase !== 'PAUSED') throw Error('STALE')
      this.close()
      this.agent = this.create(this.config)
      this.phase = 'AI_THINKING'
      this.message = ''
      this.since = Date.now()
      this.publish()
      void this.think()
    } else {
      if (this.phase !== 'HUMAN_TURN' && move !== 'RESIGN') throw Error('STALE')
      this.position = play(this.position, move, other(this.config.aiColor))
      this.advance()
    }
    this.requests.set(key, identity)
  }
  async think() {
    const cancel = new AbortController()
    this.controller = cancel
    const signal = cancel.signal
    try {
      const p = this.position
      const forbiddenEmpty = forbidden(p)
      if (p.gameType === 'go' && this.config.allowOnlineKifu && !this.references) {
        this.book = '正在查询棋谱'
        this.publish()
        let timer: NodeJS.Timeout | undefined
        try {
          this.references = await Promise.race([
            this.search(p, forbiddenEmpty),
            new Promise<never>((_, reject) => {
              timer = setTimeout(reject, 3000)
            }),
          ])
          this.book = this.references.length ? '已找到参考棋谱' : '无匹配棋谱'
        } catch {
          this.references = []
          this.book = '查谱失败，AI 自主落子'
        } finally {
          clearTimeout(timer)
        }
        if (signal.aborted) return
        this.publish()
      }
      const rejected: { move: string | null; reason: string }[] = []
      for (let attempt = 0; attempt < 3; attempt++) {
        const input = turnInput(p, forbiddenEmpty, rejected, this.references)
        if (input.length > 100000) throw Error('完整棋谱超出会话容量')
        const move = parseMove(await this.agent.ask(input, signal))
        if (signal.aborted) return
        if (move) {
          try {
            this.position = play(p, move)
          } catch (e) {
            if (!(e instanceof Error) || !errors[e.message]) throw e
            rejected.push({ move, reason: e.message })
          }
          if (this.position !== p) {
            this.advance()
            return
          }
        } else rejected.push({ move, reason: 'INVALID_OUTPUT' })
        this.message = 'AI 正在重新选点'
        this.publish()
      }
      throw Error('AI 连续三次未给出合法落子')
    } catch (e) {
      if (signal.aborted) return
      this.phase = 'PAUSED'
      this.message =
        e instanceof Error && /[\u4e00-\u9fff]/.test(e.message) && e.message.length < 70
          ? e.message
          : '引擎响应异常，请重试'
      this.publish()
    }
  }
}
