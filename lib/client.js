/**
 * dsh-reveal-links —— 浏览器半侧（手写 bundle，无构建）
 *
 * 规则：
 *  - 只处理智能体消息：排除 [data-chat-flow-kind="user"|"steering"] 用户气泡（含用户发的图片/附件）。
 *  - 智能体正文里的绝对路径（C:\..、\\server\share\..）包成 <span data-dsh-reveal-link>，
 *    先问 Host 是否存在，存在才包（解决"路径后面跟说明文字"的边界问题：逐级缩短试探）。
 *  - 左键：不拦截（我们的 span 左键无动作；官方文件链接/卡片/图片的左键保持原功能）。
 *  - 右键：路径链接 / 官方文件链接 / 交付文件卡片 / 智能体插入的图片 → 资源管理器打开所在文件夹并选中。
 *    命中不到路径时不拦截，交还浏览器默认菜单。
 */
window.__ModuleLoader__.load({
  id: 'dsh-reveal-links',
  factory: () => {
    var module = { exports: {} }
    var exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

    const name = 'dsh-reveal-links'
    const inject = []
    // 文档相对地址：桌面端页面是 dsh-app://app/，带前导斜杠会落到协议根。
    const API = 'reveal-links/api'
    const MARK = 'data-dsh-reveal-link'
    const OWN = '__dshRevealOwn'

    const USER_SEL = '[data-chat-flow-kind="user"], [data-chat-flow-kind="steering"]'
    const SKIP_SEL = ['pre', 'button', 'a', 'input', 'textarea', 'script', 'style',
      '[contenteditable="true"]', '[contenteditable=""]', `[${MARK}]`, USER_SEL].join(',')
    const CARD_SEL = '[data-presented-file]'
    const FILE_LINK_SEL = 'button[class*="fileMention"], button[class*="fileLink"], a[href*="api/file?path="]'

    // ── 路径识别 ──
    const ATOM = String.raw`[^\u0000-\u001f\\/:*?"<>|]`
    const BODY = String.raw`${ATOM}*(?:(?:[\\/]|\s+(?=${ATOM}))${ATOM}*)*`
    const SRC = [
      String.raw`[A-Za-z]:[\\/]${BODY}`,
      String.raw`\\\\[^\\/:*?"<>|\u0000-\u001f\s]+\\[^\\/:*?"<>|\u0000-\u001f]+${BODY}`,
    ].join('|')
    const PATH_RE = new RegExp(`(^|[\\s(\\[{,，。:：;；=、"'「『（【<\`])(${SRC})`, 'g')
    const TAIL = ')]}>,.;:!?、，。；：！？）】」』""\'\'`'
    const trimTail = (s) => { while (s !== '' && TAIL.includes(s.charAt(s.length - 1))) s = s.slice(0, -1); return s }
    const isRoot = (s) => /^[A-Za-z]:[\\/]?$/.test(s)
    const looksAbs = (s) => typeof s === 'string' && (/^[A-Za-z]:[\\/]/.test(s) || s.startsWith('\\\\'))

    // ── Host 通讯 ──
    async function call(payload) {
      const r = await fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) })
      let data = null
      try { data = await r.json() } catch { /* */ }
      return { ok: r.ok, status: r.status, data }
    }

    const probeCache = new Map()
    /** true=存在，false=不存在，null=通道不可用 */
    function probe(p) {
      if (probeCache.has(p)) return probeCache.get(p)
      const task = call({ action: 'probe', path: p })
        .then((r) => (r.ok ? true : (r.status === 404 || r.status === 403 ? false : null)))
        .catch(() => null)
      task.then((v) => { if (v === null) probeCache.delete(p) })
      probeCache.set(p, task)
      if (probeCache.size > 3000) probeCache.delete(probeCache.keys().next().value)
      return task
    }

    /** 候选可能吞了后续说明文字：按分隔符/空格逐级缩短，取第一个真实存在的前缀。 */
    async function resolveCandidate(c) {
      let cur = trimTail(c)
      for (let i = 0; i < 48 && cur.length >= 4 && !isRoot(cur); i += 1) {
        const v = await probe(cur)
        if (v === true) return cur
        if (v === null) return null
        const cut = Math.max(cur.lastIndexOf('\\'), cur.lastIndexOf('/'), cur.lastIndexOf(' '))
        if (cut <= 2) break
        cur = trimTail(cur.slice(0, cut))
      }
      return null
    }

    // ── DOM 装饰 ──
    const skipped = (node) => { const p = node.parentElement; return p === null || p.closest(SKIP_SEL) !== null }

    function makeLink(p, text) {
      const el = document.createElement('span')
      el.setAttribute(MARK, '')
      el.dataset.path = p
      el[OWN] = true
      el.textContent = text
      el.title = `右键：在资源管理器中打开所在文件夹\n${p}`
      return el
    }

    async function decorateText(node) {
      const text = node.nodeValue
      if (!text || text.length < 4 || !/[\\]/.test(text) || skipped(node)) return
      const hits = []
      PATH_RE.lastIndex = 0
      let m
      while ((m = PATH_RE.exec(text)) !== null) {
        const start = m.index + m[1].length
        const known = await resolveCandidate(m[2])
        if (known !== null) hits.push({ start, end: start + known.length, path: known })
      }
      if (hits.length === 0 || node.parentNode === null || node.nodeValue !== text || skipped(node)) return
      const frag = document.createDocumentFragment()
      let cursor = 0
      for (const h of hits) {
        if (h.start < cursor) continue
        if (h.start > cursor) frag.appendChild(document.createTextNode(text.slice(cursor, h.start)))
        frag.appendChild(makeLink(h.path, text.slice(h.start, h.end)))
        cursor = h.end
      }
      if (cursor < text.length) frag.appendChild(document.createTextNode(text.slice(cursor)))
      node.parentNode.replaceChild(frag, node)
    }

    function roots() {
      for (const sel of ['[data-chat-flow]', '[data-conversation-scroll]']) {
        const found = Array.from(document.querySelectorAll(sel))
        if (found.length > 0) return found.filter((n) => !found.some((o) => o !== n && o.contains(n)))
      }
      return [document.body]
    }

    async function scanAll() {
      for (const root of roots()) {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
          acceptNode: (n) => (n.nodeValue && n.nodeValue.length >= 4 && n.nodeValue.includes('\\') && !skipped(n)
            ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
        })
        const list = []
        for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) list.push(n)
        for (const n of list) {
          if (n.parentNode === null) continue
          await decorateText(n)
        }
      }
    }

    // ── 提示 ──
    let toastEl = null
    let toastTimer = 0
    function toast(msg, bad) {
      if (toastEl === null) { toastEl = document.createElement('div'); toastEl.className = 'dsh-reveal-toast'; document.body.appendChild(toastEl) }
      toastEl.textContent = msg
      toastEl.toggleAttribute('data-bad', bad === true)
      toastEl.setAttribute('data-show', '')
      window.clearTimeout(toastTimer)
      toastTimer = window.setTimeout(() => toastEl && toastEl.removeAttribute('data-show'), 2200)
    }

    async function reveal(payload) {
      try {
        const r = await call({ action: 'reveal', ...payload })
        if (r.ok) toast(`已在资源管理器中打开：${r.data?.path ?? ''}`, false)
        else toast(`打不开：${r.data?.message ?? `HTTP ${r.status}`}`, true)
      } catch (e) {
        toast(`打不开：${e?.message ?? e}`, true)
      }
    }

    // ── 右键目标解析 ──
    function firstLine(v) {
      const line = String(v ?? '').split(/[\r\n]/).map((s) => s.trim()).find(looksAbs) ?? ''
      return line
    }

    function pathOf(el) {
      const own = el.closest(`[${MARK}]`)
      if (own) return own.dataset.path ?? ''
      const card = el.closest(CARD_SEL)
      if (card) {
        const attr = card.getAttribute('data-presented-file')
        if (looksAbs(attr)) return attr
        for (const t of card.querySelectorAll('[title]')) { const v = firstLine(t.getAttribute('title')); if (v) return v }
      }
      const link = el.closest(FILE_LINK_SEL)
      if (link) {
        const v = firstLine(link.getAttribute('title')) || firstLine(link.textContent)
        if (v) return v
        const href = link.getAttribute('href')
        if (href) return { imageSrc: href }
      }
      return ''
    }

    function imageOf(el) {
      if (el.tagName === 'IMG') return el
      const frame = el.closest('button[data-variant], .agy-image-thumb-wrap, .agy-image-card, .agy-lightbox-img-wrap, .agy-lightbox-body')
      return frame ? frame.querySelector('img') : null
    }

    function onContextMenu(event) {
      const el = event.target instanceof Element ? event.target : null
      if (el === null || el.closest(USER_SEL) !== null) return // 用户自己的内容不管
      if (el.closest('input, textarea, [contenteditable="true"], [contenteditable=""]')) return
      const p = pathOf(el)
      if (typeof p === 'string' && p !== '') {
        event.preventDefault(); event.stopPropagation()
        void reveal({ path: p })
        return
      }
      if (p && typeof p === 'object') {
        event.preventDefault(); event.stopPropagation()
        void reveal(p)
        return
      }
      const img = imageOf(el)
      if (img === null) return
      const src = img.currentSrc || img.getAttribute('src') || ''
      // 附件存储（只有 sha256）的图不在 URL 里带路径 → 不拦截
      if (!/[?&](?:path|file|filePath|target)=|^file:/i.test(src)) return
      event.preventDefault(); event.stopPropagation()
      void reveal({ imageSrc: src })
    }

    // ── 生命周期 ──
    function install() {
      const sheet = document.createElement('style')
      sheet.textContent = `
[${MARK}] { color: var(--dsw-alias-link, #4d6bfe); cursor: context-menu; text-decoration: underline dotted; text-underline-offset: 3px; border-radius: 3px; }
[${MARK}]:hover { background: color-mix(in srgb, currentColor 10%, transparent); }
.dsh-reveal-toast { position: fixed; z-index: 2147483000; left: 50%; bottom: 92px; transform: translate(-50%, 8px); max-width: min(72vw, 720px);
  padding: 8px 14px; border-radius: 10px; background: var(--dsw-alias-bg-layer-2, #2b2b2b); color: var(--dsw-alias-label-primary, #eee);
  box-shadow: 0 8px 28px rgb(0 0 0 / 28%); font-size: 12px; line-height: 18px; word-break: break-all; opacity: 0; pointer-events: none; transition: opacity 140ms, transform 140ms; }
.dsh-reveal-toast[data-show] { opacity: 1; transform: translate(-50%, 0); }
.dsh-reveal-toast[data-bad] { color: var(--dsw-alias-state-error-primary, #ff6b6b); }
`
      document.head.appendChild(sheet)
      document.addEventListener('contextmenu', onContextMenu, true)

      let frame = 0
      let running = false
      let again = false
      const schedule = () => {
        if (frame !== 0) return
        frame = window.requestAnimationFrame(() => {
          frame = 0
          if (running) { again = true; return }
          running = true
          scanAll().catch((e) => console.error('[dsh-reveal-links] scan failed', e)).finally(() => {
            running = false
            if (again) { again = false; schedule() }
          })
        })
      }
      const observer = new MutationObserver((records) => {
        const onlyOurs = records.every((r) => r.type === 'childList' && r.removedNodes.length === 0
          && Array.from(r.addedNodes).every((n) => n[OWN] === true || n.nodeType === Node.TEXT_NODE))
        if (!onlyOurs) schedule()
      })
      observer.observe(document.body, { childList: true, subtree: true, characterData: true })
      schedule()

      return () => {
        observer.disconnect()
        if (frame !== 0) window.cancelAnimationFrame(frame)
        document.removeEventListener('contextmenu', onContextMenu, true)
        sheet.remove()
        for (const el of document.querySelectorAll(`[${MARK}]`)) {
          const parent = el.parentNode
          if (parent === null) continue
          parent.replaceChild(document.createTextNode(el.textContent ?? ''), el)
          parent.normalize()
        }
        if (toastEl) { toastEl.remove(); toastEl = null }
      }
    }

    function apply(ctx) {
      ctx.effect(() => install(), 'dsh-reveal-links: dom')
    }

    exports.name = name
    exports.inject = inject
    exports.apply = apply
    return module.exports
  },
})
