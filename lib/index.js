/**
 * dsh-reveal-links —— Host 半侧
 * 路由 POST /reveal-links/api  { action: 'probe' | 'reveal', path?, imageSrc?, cwd? }
 *   probe  ：只回答是否存在（file/dir），不启动程序
 *   reveal ：文件 → explorer /select,"<file>"（打开所在文件夹并选中）；目录 → explorer "<dir>"
 * 启动一律 spawn argv，不拼 shell。
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const name = 'dsh-reveal-links'
export const inject = ['webServer', 'connection']

const API_PATH = '/reveal-links/api'
const MAX_BODY = 64 * 1024

function send(res, status, payload) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(payload))
}

async function readBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.byteLength
    if (size > MAX_BODY) return null
    chunks.push(chunk)
  }
  return Buffer.concat(chunks, size).toString('utf8')
}

function kindOf(p) {
  try { return fs.statSync(p).isDirectory() ? 'dir' : 'file' } catch { return 'missing' }
}

/** 正文写法 → 磁盘路径：去引号/尖括号、#L12、:12 行号后缀，展开 ~ 与 %VAR%。 */
export function normalizeText(raw) {
  let s = String(raw ?? '').trim()
  s = s.replace(/^[`'"<]+/, '').replace(/[`'">]+$/, '')
  s = s.replace(/#L\d+(?:-L?\d+)?$/i, '')
  s = s.replace(/(?<=[^:\\/]):\d+(?:[-–]\d+)?$/, '')
  if (s.startsWith('~/') || s.startsWith('~\\')) s = path.join(os.homedir(), s.slice(2))
  s = s.replace(/%([^%]+)%/g, (t, n) => process.env[n] ?? t)
  if (/^\/[A-Za-z]:[\\/]/.test(s)) s = s.slice(1)
  if (process.platform === 'win32') s = s.replace(/\//g, '\\')
  return s
}

/** 图片 src 里取真实路径：?path= / file:/// / /D:/x。取不到返回 ''（用户附件只有 sha256，不处理）。 */
export function pathFromSrc(src) {
  const text = String(src ?? '').trim()
  if (text === '') return ''
  // 只接受已知格式：file: URL，或带 path/file/filePath/target 查询参数的 http(s)/dsh-app/相对地址
  if (!/^file:/i.test(text) && !/[?&](?:path|file|filePath|target)=/i.test(text)) return ''
  if (/^[a-z][a-z0-9+.-]*:/i.test(text) && !/^(?:https?|file|dsh-app):/i.test(text)) return ''
  const tryValue = (v) => {
    if (typeof v !== 'string' || v === '') return ''
    let d = v
    try { d = decodeURIComponent(d) } catch { /* 原样 */ }
    if (d.startsWith('file:///')) d = d.slice(8)
    else if (d.startsWith('file://')) d = d.slice(7)
    return normalizeText(d)
  }
  try {
    const url = new URL(text)
    for (const key of ['path', 'file', 'filePath', 'target']) {
      const hit = tryValue(url.searchParams.get(key))
      if (hit !== '') return hit
    }
    if (url.protocol === 'file:') return tryValue(text)
  } catch { /* 非 URL */ }
  const m = /[?&](?:path|file|filePath|target)=([^&#]+)/i.exec(text)
  return m ? tryValue(m[1]) : ''
}

/** 拒绝设备路径（\\.\、\\?\）和含引号/控制字符的路径；合法返回 ''，否则返回原因。 */
export function rejectReason(p) {
  if (/^[\\/]{2}[.?][\\/]/.test(p)) return '不支持设备路径'
  if (/["\u0000-\u001f]/.test(p)) return '路径含非法字符'
  return ''
}

function reveal(target, kind) {
  if (process.platform !== 'win32') return false
  const p = path.normalize(target)
  if (rejectReason(p) !== '') return false
  const argv = kind === 'dir' ? [`"${p}"`] : [`/select,"${p}"`]
  spawn('explorer.exe', argv, { windowsVerbatimArguments: true, detached: true, stdio: 'ignore' }).unref()
  return true
}

export function apply(ctx, config = {}) {
  const allowAnyPath = config.allowAnyPath !== false
  const verbose = config.verbose === true
  const log = (line) => { if (verbose) { try { ctx.logger?.info?.(`[dsh-reveal-links] ${line}`) } catch { /* */ } } }

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: API_PATH,
    handler: async (req, res) => {
      const rejection = Reflect.get(ctx, 'connection')?.requestRejection?.(req)
      if (rejection !== undefined) { res.statusCode = rejection; res.end(); return }
      if (req.method !== 'POST') { res.statusCode = 405; res.setHeader('allow', 'POST'); res.end(); return }

      let body
      try {
        const text = await readBody(req)
        if (text === null) return send(res, 413, { message: 'body too large' })
        body = JSON.parse(text)
      } catch {
        return send(res, 400, { message: 'bad json' })
      }
      if (body === null || typeof body !== 'object') return send(res, 400, { message: 'bad body' })
      const action = body.action === 'probe' ? 'probe' : 'reveal'

      let target = typeof body.imageSrc === 'string' && body.imageSrc !== ''
        ? pathFromSrc(body.imageSrc)
        : normalizeText(body.path)
      const cwd = typeof body.cwd === 'string' && path.isAbsolute(body.cwd) ? body.cwd : ''
      if (target !== '' && !path.isAbsolute(target) && cwd !== '') target = path.resolve(cwd, target)
      if (target === '' || !path.isAbsolute(target)) return send(res, 404, { message: '没有可用的绝对路径' })
      if (rejectReason(target) !== '') return send(res, 400, { message: rejectReason(target) })
      target = path.resolve(path.normalize(target))
      if (rejectReason(target) !== '') return send(res, 400, { message: rejectReason(target) })

      if (!allowAnyPath && !target.toLowerCase().startsWith(os.homedir().toLowerCase())) {
        return send(res, 403, { message: 'out of scope' })
      }
      const kind = kindOf(target)
      if (kind === 'missing') return send(res, 404, { message: `不存在：${target}` })
      if (action === 'probe') return send(res, 200, { ok: true, kind, path: target })

      try {
        if (!reveal(target, kind)) return send(res, 501, { message: '仅支持 Windows' })
        log(`reveal ${kind} ${target}`)
        return send(res, 200, { ok: true, kind, path: target })
      } catch (error) {
        return send(res, 500, { message: String(error?.message ?? error) })
      }
    },
  }), 'dsh-reveal-links: route')
}
