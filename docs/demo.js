// Plays the hero's chat replica as one real turn: the same step words, status
// words and timings the app shows. Without this script the finished turn shows.
(() => {
  const app = document.getElementById('demo')
  if (!app) return
  const q = s => app.querySelector(s)
  const items = [...app.querySelectorAll('[data-at]')]
  const tools = items.filter(el => el.classList.contains('tool'))
  const replies = items.filter(el => el.classList.contains('reply'))
  const status = q('[data-status]'), step = q('[data-step]'), clockEl = q('[data-clock]')
  const draft = q('[data-draft]'), send = q('[data-send]')
  const total = q('[data-total]'), bar = q('[data-bar]'), pct = q('[data-pct]')
  const replay = document.querySelector('[data-replay]')
  const prompt = q('.you').textContent

  // Remember the finished state so every run ends exactly where the page started.
  const done = tools.map(t => t.querySelector('span').textContent)
  const replyText = replies.map(r => textNodes(r).map(n => n.data))

  function textNodes (el) {
    const out = [], w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    while (w.nextNode()) out.push(w.currentNode)
    return out
  }

  let timers = [], ticker = 0
  const at = (ms, fn) => timers.push(setTimeout(fn, ms))
  const stop = () => { timers.forEach(clearTimeout); timers = []; clearInterval(ticker) }

  function setTool (t, i, state) {
    const em = t.querySelector('em')
    t.querySelector('span').textContent = state === 'running' ? (t.dataset.run || done[i]) : done[i]
    em.textContent = state
    em.className = state === 'running' ? 'run' : 'ok'
  }

  // Streams a reply the way text deltas arrive, a few words at a time.
  function stream (r, i, start) {
    const nodes = textNodes(r), full = replyText[i]
    // Hold the finished height so the rows below never move while text streams in.
    r.style.minHeight = r.offsetHeight + 'px'
    nodes.forEach(n => { n.data = '' })
    const chunks = []
    full.forEach((t, k) => t.split(/(?<=\s)/).forEach(w => chunks.push([k, w])))
    at(start, () => r.classList.add('shown'))
    chunks.forEach(([k, w], j) => at(start + j * 45, () => { nodes[k].data += w }))
  }

  function play () {
    stop()
    app.classList.add('live')
    items.forEach(el => el.classList.remove('shown'))
    tools.forEach((t, i) => setTool(t, i, 'running'))
    replies.forEach((r, i) => textNodes(r).forEach((n, k) => { n.data = replyText[i][k] }))
    status.classList.remove('on')
    total.textContent = '$0.27'
    bar.style.width = '27%'
    pct.textContent = '27%'
    draft.textContent = prompt
    replay.style.visibility = 'hidden'

    const lead = 900
    at(lead - 150, () => send.classList.add('pressed'))
    at(lead, () => {
      send.classList.remove('pressed')
      draft.textContent = ''
      const t0 = Date.now()
      step.textContent = 'Starting Claude Code'
      clockEl.textContent = '0:00'
      status.classList.add('on')
      ticker = setInterval(() => { clockEl.textContent = '0:0' + Math.floor((Date.now() - t0) / 1000) }, 250)
    })
    const T = ms => lead + ms
    items.forEach(el => { if (!el.classList.contains('reply')) at(T(+el.dataset.at), () => el.classList.add('shown')) })
    at(T(700), () => { step.textContent = 'Waiting for the model' })
    replies.forEach((r, i) => stream(r, i, T(+r.dataset.at)))
    tools.forEach((t, i) => {
      at(T(+t.dataset.at - 450), () => { step.textContent = t.dataset.prep })
      at(T(+t.dataset.at), () => { step.textContent = t.dataset.run || done[i] })
      at(T(+t.dataset.doneAt), () => { setTool(t, i, 'done'); step.textContent = 'Waiting for the model' })
    })
    at(T(9400), () => {
      clearInterval(ticker)
      replies.forEach(r => { r.style.minHeight = '' })
      status.classList.remove('on')
      total.textContent = '$0.48'
      bar.style.width = '28%'
      pct.textContent = '28%'
      replay.style.visibility = ''
    })
  }

  replay.addEventListener('click', play)
  replay.hidden = false
  // With reduced motion the finished turn stays put until the reader asks for a replay.
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const io = new IntersectionObserver(es => {
    if (es.some(e => e.isIntersecting)) { io.disconnect(); play() }
  }, { threshold: 0.4 })
  io.observe(app)
})()
