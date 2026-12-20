/* ══════════════ VISOR DE FOTOS (pedido de Luis, 18-dic) ══════════════
   Antes, tocar una foto de la ficha la abría en otra pestaña (con la
   dirección de Supabase a la vista, y desde ahí se podía guardar). Ahora se
   agranda encima del panel: zoom con la rueda del mouse, pellizcando con dos
   dedos o con doble toque; se mueve arrastrando; con varias fotos se pasa
   con las flechas o deslizando. Se cierra con ✕, Esc o tocando fuera.

   Uso:  verFotos(['url1','url2'], 0, { titulo:'Registro fotográfico',
                    protegida:true,                  // sin clic derecho ni arrastrar la imagen
                    resolver: url => Promise<url> }) // para pedir el enlace que se puede mostrar */
(function(){
  let dom = null, st = null

  function css(){
    const s = document.createElement('style')
    s.textContent = `
.vf-ov{position:fixed;inset:0;z-index:1600;background:rgba(10,10,12,.95);display:none;flex-direction:column;color:#fff;
  font-family:inherit;user-select:none;-webkit-user-select:none}
.vf-ov.open{display:flex}
.vf-sup{display:flex;align-items:center;gap:8px;padding:10px 12px}
.vf-tit{flex:1;font-size:.85rem;opacity:.85;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.vf-ov button{font-family:inherit;cursor:pointer;border:none;border-radius:9px;font-size:15px;padding:8px 13px;
  letter-spacing:0;text-transform:none;line-height:1.2;min-height:0;width:auto;margin:0;box-shadow:none;
  background:rgba(255,255,255,.14);color:#fff;-webkit-tap-highlight-color:transparent}
.vf-ov button:disabled{opacity:.3;cursor:default}
.vf-esc{flex:1;min-height:0;position:relative;overflow:hidden;touch-action:none;cursor:grab}
.vf-esc.arrastra{cursor:grabbing}
.vf-esc img{position:absolute;left:0;top:0;transform-origin:0 0;max-width:none;max-height:none;
  -webkit-user-drag:none;-webkit-touch-callout:none;user-select:none;box-shadow:0 2px 24px rgba(0,0,0,.6)}
.vf-msg{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:.9rem;opacity:.8;pointer-events:none}
.vf-ov .vf-lado{position:absolute;top:50%;transform:translateY(-50%);font-size:26px;padding:10px 15px;background:rgba(0,0,0,.45);z-index:2}
.vf-ov .vf-ant{left:10px}.vf-ov .vf-sig{right:10px}
.vf-pie{text-align:center;font-size:.75rem;opacity:.65;padding:6px 10px 12px}
@media(max-width:600px){ .vf-ov .vf-lado{display:none} .vf-ov button{padding:8px 11px} }`
    document.head.appendChild(s)
  }

  function crear(){
    css()
    const o = document.createElement('div')
    o.className = 'vf-ov'
    o.innerHTML = `
      <div class="vf-sup">
        <div class="vf-tit"></div>
        <button data-a="menos" title="Alejar">−</button>
        <button data-a="mas" title="Acercar">+</button>
        <button data-a="ajustar" title="Ver entera">⤢</button>
        <button data-a="cerrar" title="Cerrar (Esc)">✕</button>
      </div>
      <div class="vf-esc"><img alt="" draggable="false"><div class="vf-msg"></div>
        <button class="vf-lado vf-ant" data-a="ant" title="Anterior">‹</button>
        <button class="vf-lado vf-sig" data-a="sig" title="Siguiente">›</button></div>
      <div class="vf-pie"></div>`
    document.body.appendChild(o)
    dom = { ov:o, esc:o.querySelector('.vf-esc'), img:o.querySelector('img'), msg:o.querySelector('.vf-msg'),
      tit:o.querySelector('.vf-tit'), pie:o.querySelector('.vf-pie'), ant:o.querySelector('.vf-ant'), sig:o.querySelector('.vf-sig') }

    o.addEventListener('click', e => {
      const b = e.target.closest('button'); if(!b || !st) return
      const a = b.dataset.a, r = dom.esc.getBoundingClientRect()
      if(a === 'cerrar') cerrar()
      else if(a === 'mas') zoom(1.5, r.width / 2, r.height / 2)
      else if(a === 'menos') zoom(1 / 1.5, r.width / 2, r.height / 2)
      else if(a === 'ajustar') encajar()
      else if(a === 'ant') ir(-1)
      else if(a === 'sig') ir(1)
    })
    document.addEventListener('keydown', e => {
      if(!st) return
      const r = dom.esc.getBoundingClientRect()
      if(e.key === 'Escape'){ e.preventDefault(); e.stopPropagation(); cerrar() }
      else if(e.key === 'ArrowLeft') ir(-1)
      else if(e.key === 'ArrowRight') ir(1)
      else if(e.key === '+' || e.key === '=') zoom(1.5, r.width / 2, r.height / 2)
      else if(e.key === '-') zoom(1 / 1.5, r.width / 2, r.height / 2)
      else if(e.key === '0') encajar()
    }, true)
    dom.esc.addEventListener('wheel', e => {
      if(!st) return
      e.preventDefault()
      const r = dom.esc.getBoundingClientRect()
      zoom(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top)
    }, { passive:false })
    dom.esc.addEventListener('pointerdown', abajo)
    dom.esc.addEventListener('pointermove', mueve)
    dom.esc.addEventListener('pointerup', arriba)
    dom.esc.addEventListener('pointercancel', arriba)
    dom.img.addEventListener('contextmenu', e => { if(st && st.protegida) e.preventDefault() })
    dom.img.addEventListener('dragstart', e => e.preventDefault())
    window.addEventListener('resize', () => { if(st && st.listo) encajar() })
  }

  /* ── abrir, cerrar y pasar de foto ── */
  function verFotos(lista, i, opciones){
    lista = (lista || []).filter(Boolean)
    if(!lista.length) return
    if(!dom) crear()
    const o = opciones || {}
    st = { lista, i: Math.max(0, Math.min(lista.length - 1, i || 0)), protegida: !!o.protegida, resolver: o.resolver,
           k:1, x:0, y:0, iw:0, ih:0, listo:false, punteros:new Map(), toqueAnt:null, gesto:null }
    dom.tit.textContent = o.titulo || ''
    dom.img.dataset.clin = st.protegida ? '1' : ''
    dom.ov.classList.add('open')
    document.documentElement.style.overflow = 'hidden'
    mostrar()
  }
  function cerrar(){
    st = null
    if(!dom) return
    dom.ov.classList.remove('open')
    dom.img.removeAttribute('src')
    document.documentElement.style.overflow = ''
  }
  function ir(d){
    if(!st || st.lista.length < 2) return
    st.i = (st.i + d + st.lista.length) % st.lista.length
    mostrar()
  }
  async function mostrar(){
    const yo = st, n = st.lista.length
    dom.ant.style.display = dom.sig.style.display = n > 1 ? '' : 'none'
    dom.pie.textContent = (n > 1 ? (st.i + 1) + ' de ' + n + ' · ' : '') +
      (matchMedia('(pointer:coarse)').matches ? 'Pellizca o toca dos veces para acercar' + (n > 1 ? '; desliza para pasar de foto' : '')
                                              : 'Rueda del mouse o doble clic para acercar; arrastra para mover')
    st.listo = false
    dom.img.style.visibility = 'hidden'
    dom.msg.textContent = 'Cargando la foto…'
    let url = st.lista[st.i]
    try{ if(st.resolver) url = await st.resolver(url) }catch(e){ console.warn('visor:', e) }
    if(st !== yo) return
    dom.img.onload = () => {
      if(st !== yo) return
      st.iw = dom.img.naturalWidth; st.ih = dom.img.naturalHeight; st.listo = true
      dom.msg.textContent = ''
      encajar()
      dom.img.style.visibility = ''
    }
    dom.img.onerror = () => { if(st === yo) dom.msg.textContent = 'No se pudo abrir la foto. Revisa la conexión y vuelve a intentar.' }
    dom.img.src = url
  }

  /* ── zoom y movimiento ── */
  function base(){   // la escala que muestra la foto entera
    const r = dom.esc.getBoundingClientRect()
    return { r, f: Math.min(r.width / st.iw, r.height / st.ih) }
  }
  function encajar(){
    if(!st || !st.listo) return
    const { r, f } = base()
    dom.img.style.width = st.iw * f + 'px'; dom.img.style.height = st.ih * f + 'px'
    st.k = 1; st.x = (r.width - st.iw * f) / 2; st.y = (r.height - st.ih * f) / 2
    aplicar()
  }
  function limitar(){
    const { r, f } = base(), w = st.iw * f * st.k, h = st.ih * f * st.k
    st.x = w <= r.width ? (r.width - w) / 2 : Math.min(0, Math.max(r.width - w, st.x))
    st.y = h <= r.height ? (r.height - h) / 2 : Math.min(0, Math.max(r.height - h, st.y))
  }
  function aplicar(){ dom.img.style.transform = 'translate(' + st.x + 'px,' + st.y + 'px) scale(' + st.k + ')' }
  function zoom(z, px, py){
    if(!st || !st.listo) return
    const k = Math.max(1, Math.min(8, st.k * z)), real = k / st.k
    st.x = px - (px - st.x) * real; st.y = py - (py - st.y) * real; st.k = k
    limitar(); aplicar()
  }

  function local(e){ const r = dom.esc.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] }
  function abajo(e){
    if(!st || e.target.closest('button')) return
    dom.esc.setPointerCapture(e.pointerId)
    st.punteros.set(e.pointerId, local(e))
    if(st.punteros.size === 1){
      st.gesto = { desde: local(e), x0: st.x, y0: st.y, movio:false, t: Date.now() }
      dom.esc.classList.add('arrastra')
    } else if(st.punteros.size === 2){
      const [a, b] = [...st.punteros.values()]
      st.gesto = { pinza: Math.hypot(a[0] - b[0], a[1] - b[1]), medio: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], movio:true }
    }
  }
  function mueve(e){
    if(!st || !st.punteros.has(e.pointerId) || !st.gesto) return
    st.punteros.set(e.pointerId, local(e))
    const g = st.gesto
    if(st.punteros.size >= 2 && g.pinza){
      const [a, b] = [...st.punteros.values()]
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
      st.x += m[0] - g.medio[0]; st.y += m[1] - g.medio[1]
      zoom(d / g.pinza, m[0], m[1])
      g.pinza = d; g.medio = m
    } else if(st.punteros.size === 1 && g.desde){
      const p = local(e), dx = p[0] - g.desde[0], dy = p[1] - g.desde[1]
      if(Math.hypot(dx, dy) > 6) g.movio = true
      if(st.k > 1){ st.x = g.x0 + dx; st.y = g.y0 + dy; limitar(); aplicar() }
    }
  }
  function arriba(e){
    if(!st || !st.punteros.has(e.pointerId)) return
    const p = local(e)
    st.punteros.delete(e.pointerId)
    const g = st.gesto
    if(st.punteros.size) { st.gesto = null; return }     // queda un dedo de una pinza: se espera a que lo suelte
    dom.esc.classList.remove('arrastra')
    st.gesto = null
    if(!g || !g.desde) return
    const dx = p[0] - g.desde[0], dy = p[1] - g.desde[1]
    /* deslizar con la foto entera: pasar de foto */
    if(st.k === 1 && g.movio && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5){ ir(dx < 0 ? 1 : -1); return }
    if(g.movio) return
    /* doble toque (o doble clic): acercar ahí, o volver a la foto entera */
    const ahora = Date.now(), ant = st.toqueAnt
    if(ant && ahora - ant.t < 320 && Math.hypot(p[0] - ant.p[0], p[1] - ant.p[1]) < 30){
      st.toqueAnt = null
      if(st.k > 1) encajar(); else zoom(2.5, p[0], p[1])
      return
    }
    st.toqueAnt = { t: ahora, p }
    /* un toque fuera de la foto, sin zoom: cerrar (esperando por si era un doble toque) */
    const { f } = base(), sobreFoto = p[0] >= st.x && p[0] <= st.x + st.iw * f * st.k && p[1] >= st.y && p[1] <= st.y + st.ih * f * st.k
    if(!sobreFoto && st.k === 1){
      const yo = st
      setTimeout(() => { if(st === yo && st.toqueAnt && st.toqueAnt.t === ahora) cerrar() }, 330)
    }
  }

  window.verFotos = verFotos
})()
