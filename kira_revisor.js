/* Revisor de CE · Kira  — versión 1.28.19
   Úsalo estando en app.kira-learning.com: como marcador o pegándolo en la Consola (F12).
   Toma tu sesión automáticamente; no hace falta copiar ningún token.
   Revisar = solo lectura. Asignar (todo, por escuela o por clase) = siempre pide confirmación.
   Pendiente = a la clase le falta su curso. Duplicada = tiene su curso 2 o más veces.
   Docentes/estudiantes: únicos por email; accedió = tiene fecha de último acceso; sin cuentas genéricas. */
(window.__kiraRevisorMain = async (prev) => {
  const API = 'https://core.app.kira-learning.com';
  const ORG = '019dde40-eb01-74bf-a1cd-3916d486bff0';
  const SHEET_ID = '1T_IQAR7NF04GGlUzy4s_DDSgBB-UJVfOU1Q_Um02h7U';

  if (!/kira-learning\.com$/.test(location.hostname)) { alert('Abre primero app.kira-learning.com y vuelve a ejecutar el Revisor.'); return; }
  const old = document.getElementById('kira-revisor-host'); if (old) old.remove();
  if (window.__kiraRevisorAbort) { try { window.__kiraRevisorAbort.abort(); } catch (e) {} }
  // «Refrescar» siempre trae la última versión publicada en GitHub Pages (aunque el marcador tenga el código completo)
  const GITHUB_SRC = 'https://gerardozelaya97.github.io/kiracontenido/kira_revisor.js';
  const SELF_SRC = GITHUB_SRC;
  if (SELF_SRC) window.__kiraRevisorSrc = SELF_SRC;

  // ---------- Velocidad de Kira ----------
  const SLOW_MS = 4000, VERY_SLOW_MS = 10000, TIMEOUT_MS = 45000;
  let ctl = new AbortController(); window.__kiraRevisorAbort = ctl;
  const speed = { samples: [], slow: false, onChange: null };
  function recordSpeed(ms, failed) {
    speed.samples.push(failed ? TIMEOUT_MS : ms); if (speed.samples.length > 8) speed.samples.shift();
    const recent = speed.samples.slice(-5), avg = recent.reduce((a, b) => a + b, 0) / recent.length;
    const slowNow = recent.length >= 2 ? avg > SLOW_MS || recent.filter(x => x > VERY_SLOW_MS).length >= 2 : ms > VERY_SLOW_MS || failed;
    const changed = slowNow !== speed.slow; speed.slow = slowNow; speed.avg = avg;
    if (speed.onChange) speed.onChange(changed);
  }
  const cancelled = () => Object.assign(new Error('Consulta cancelada (se limpió el revisor).'), { fatal: true, cancelled: true });
  async function kfetch(url, opts = {}) {
    // Si el revisor ya se cerró o se refrescó, no se envía nada más a Kira
    if (ctl.signal.aborted) throw cancelled();
    const t0 = performance.now(); const local = new AbortController();
    const onAbort = () => local.abort(); ctl.signal.addEventListener('abort', onAbort);
    const timer = setTimeout(() => local.abort(), TIMEOUT_MS);
    try {
      const r = await fetch(url, { ...opts, signal: local.signal });
      recordSpeed(performance.now() - t0, false); return r;
    } catch (e) {
      if (ctl.signal.aborted) throw cancelled();
      recordSpeed(performance.now() - t0, true);
      if (local.signal.aborted) throw Object.assign(new Error('Kira no respondió en ' + Math.round(TIMEOUT_MS / 1000) + ' segundos'), { timeout: true });
      throw e;
    } finally { clearTimeout(timer); ctl.signal.removeEventListener('abort', onAbort); }
  }

  // Límite de tiempo para cualquier paso (también al leer la respuesta, que antes podía quedarse esperando para siempre)
  const withTimeout = (p, ms, text) => new Promise((ok, bad) => { const t = setTimeout(() => bad(new Error(text)), ms); p.then(v => { clearTimeout(t); ok(v); }, e => { clearTimeout(t); bad(e); }); });

  // ---------- Sesión (token automático) ----------
  let H = null, tokenAt = 0, tokenP = null;
  async function headers(force) {
    if (!H || force || Date.now() - tokenAt > 4 * 60 * 1000) {
      // Si varias consultas piden la sesión a la vez, se hace una sola petición y todas la comparten
      tokenP ||= (async () => {
        const s = await (await kfetch('/api/auth/session', { credentials: 'include' })).json();
        if (!s || !s.access_token) throw Object.assign(new Error('No hay sesión activa en Kira. Inicia sesión y vuelve a intentar.'), { fatal: true });
        H = { Authorization: 'Bearer ' + s.access_token, currentRole: String(s.role ?? 7), Accept: 'application/json' };
        window.__kiraRevisorUser = (s.user && s.user.name) || '';
        tokenAt = Date.now();
      })().finally(() => { tokenP = null; });
      await tokenP;
    }
    return H;
  }

  // ---------- Cola central: máximo de consultas a la vez (10 con Kira normal, 4 si está lenta) ----------
  const POOL = { active: 0, q: [] };
  const poolMax = () => speed.slow ? 4 : speed.avg && speed.avg < 600 ? 24 : speed.avg && speed.avg < 1200 ? 16 : 10;
  const poolGet = () => new Promise(ok => { if (POOL.active < poolMax()) { POOL.active++; ok(); } else POOL.q.push(ok); });
  const poolPut = () => { POOL.active--; while (POOL.q.length && POOL.active < poolMax()) { POOL.active++; POOL.q.shift()(); } };
  const APIN = { n: 0 };
  // Trabajadores por lista: tantos como deje la cola central (máx. 12; 4 si Kira está lenta)
  const nW = () => Math.max(3, Math.min(12, poolMax()));
  const runW = f => Promise.all(Array.from({ length: nW() }, f));
  async function apiGet(path, params) { APIN.n++; await poolGet(); try { return await apiGetRaw(path, params); } finally { poolPut(); } }
  // Medición de una búsqueda: tiempo y consultas a Kira (se muestra al final)
  const meter = () => { const t0 = Date.now(), n0 = APIN.n; return () => { const sec = Math.round((Date.now() - t0) / 1000); return ` · ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')} min · ${(APIN.n - n0).toLocaleString()} consultas a Kira`; }; };
  // ---------- API (solo GET) ----------
  async function apiGetRaw(path, params) {
    const u = new URL(API + path);
    for (const [k, v] of params || []) u.searchParams.append(k, v);
    let lastErr, authFail = false, timeouts = 0;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const r = await kfetch(u, { method: 'GET', headers: await headers(authFail) });
        authFail = false;
        if (r.status === 401 || r.status === 403) { lastErr = new Error('Sin permiso (HTTP ' + r.status + ')'); authFail = true; continue; }
        if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { status: r.status });
        const j = await withTimeout(r.json(), TIMEOUT_MS, 'Kira dejó de enviar la respuesta (' + Math.round(TIMEOUT_MS / 1000) + ' s)');
        if (j.success === false) throw new Error(j.msg || 'Error de la API');
        return j.data;
      } catch (e) {
        lastErr = e; if (e.fatal) throw e;
        // Un 400/404 no cambia al reintentar (solo 408 y 429 valen la pena)
        if (e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429) throw e;
        // Si Kira no responde, se reintenta una sola vez (antes podían ser 3 esperas de 45 s)
        if (e.timeout && ++timeouts >= 2) throw e;
        await new Promise(res => setTimeout(res, 600 * (attempt + 1)));
      }
    }
    throw lastErr;
  }
  // Algunos registros de Kira no traen código pero lo tienen en el nombre (ej. "Complejo Educativo John F. Kennedy 13385")
  const codeOf = s => { const c = String(s.code ?? '').trim(); if (c && c !== 'undefined' && c !== 'null') return c; const m = String(s.name || '').match(/(?:^|\D)(\d{5})(?!\d)/); return m ? m[1] : ''; };
  // Directorio de escuelas en memoria: con muchos códigos se descarga la lista completa una vez y se busca ahí
  const DIR = { map: null, idMap: null, at: 0, p: null }, DIR_TTL = 30 * 60 * 1000;
  const dirFresh = () => DIR.map && Date.now() - DIR.at < DIR_TTL;
  function setDir(list) { list.forEach(s => s.parentOrgName && ORGS.add(s.parentOrgName)); if (orgUI) setTimeout(orgUI, 0); const map = new Map(), idMap = new Map(), cnt = new Map(); for (const s of list) { const c = codeOf(s); if (c) { if (!map.has(c)) map.set(c, []); map.get(c).push(s); } idMap.set(s.schoolId, s.schoolId); if (s.orgId) idMap.set(s.orgId, s.schoolId); cnt.set(s.schoolId, +s.classesCount || 0); } DIR.map = map; DIR.idMap = idMap; DIR.cnt = cnt; DIR.at = Date.now(); }
  async function loadDir(onProg) { if (dirFresh()) return; DIR.p ||= allSchools(onProg).then(setDir).finally(() => { DIR.p = null; }); await DIR.p; }
  // Clases ya leídas en lote (por escuela), válidas 10 minutos
  const CLS = new Map(), CLS_TTL = 10 * 60 * 1000; let clsBatchOK = null;
  const clsFresh = id => { const c = CLS.get(id); return c && Date.now() - c.at < CLS_TTL; };
  const itemSchool = it => it.schoolId || (it.school && (it.school.id || it.school.schoolId)) || it.schoolOrgId || it.orgId || (Array.isArray(it.schoolIds) && it.schoolIds.length === 1 ? it.schoolIds[0] : null);
  async function prefetchClasses(ids, onProg) {
    ids = [...new Set(ids)].filter(id => !clsFresh(id));
    if (clsBatchOK === false || ids.length < 6 || !DIR.idMap) return;
    // Kira devuelve como máximo 100 clases por consulta: se agrupan escuelas hasta ~95 clases para no tener que pedir más páginas
    const chunks = []; let cur = [], sum = 0;
    for (const id of ids) { const n = (DIR.cnt && DIR.cnt.get(id)) || 30; if (cur.length && (sum + n > 95 || cur.length >= 25)) { chunks.push(cur); cur = []; sum = 0; } cur.push(id); sum += n; }
    if (cur.length) chunks.push(cur);
    let k = 0, done = 0;
    const w = async () => { while (k < chunks.length && clsBatchOK !== false) { const ch = chunks[k++];
      try { const items = await getClassesRaw(ch); const by = new Map(ch.map(id => [id, []])); let ok = true;
        for (const it of items) { const sid = DIR.idMap.get(itemSchool(it)); if (!sid || !by.has(sid)) { ok = false; break; } by.get(sid).push(it); }
        if (!ok) { clsBatchOK = false; return; } clsBatchOK = true; const now = Date.now(); for (const [id, L] of by) CLS.set(id, { at: now, items: L });
      } catch (e) {}
      done++; if (onProg) onProg(done, chunks.length); } };
    await Promise.all(Array.from({ length: 16 }, w));
  }
  // Prepara una búsqueda grande: directorio (≥ 60 códigos) y, si se pide, las clases en lote
  async function prep(codes, el, withClasses) {
    codes = [...new Set(codes)];
    if (codes.length >= 60 && !dirFresh()) { try { await loadDir((d, t) => msg(el, `Cargando el directorio de escuelas de Kira… ${d}/${t} páginas (una sola vez)`)); } catch (e) {} }
    if (withClasses && dirFresh()) { const ids = codes.flatMap(c => (DIR.map.get(c) || []).map(s => s.schoolId)); await prefetchClasses(ids, (d, t) => msg(el, `Leyendo clases en lote… ${d}/${t}`)); }
  }
  // Personas de cada clase y de cada escuela, guardadas 10 minutos y compartidas entre pestañas
  const ROS = new Map(), PEO = new Map(), DETM = new Map(), TSKM = new Map(), MEM_TTL = 10 * 60 * 1000;
  const memGet = (M, k, f) => { const c = M.get(k); if (c && Date.now() - c.at < MEM_TTL) return c.p; const pr = f(); M.set(k, { at: Date.now(), p: pr }); pr.catch(() => M.delete(k)); return pr; };
  const rosterCached = id => memGet(ROS, id, async () => { const d = await apiGet(`/class/${id}`, []); const L = []; for (const role of ['teacher', 'student']) for (const o of peopleOfClass(d, role)) L.push({ role, o }); return L; });
  const peopleOf = orgId => memGet(PEO, orgId, async () => { const m = new Map(); for (const p of await getPeople(orgId)) { const e = String(p.email || (p.user && p.user.email) || '').trim().toLowerCase(); if (e && !m.has(e)) m.set(e, p); } return m; });
  // Clases de una persona (Kira → Lista → perfil → Clases): una consulta trae todas sus clases, su rol y la fecha en que se agregó
  const PCL = new Map();
  const personClasses = uid => memGet(PCL, uid, async () => { const d = await apiGet(`/org/${ORG}/people/${uid}/classes`, []); return Array.isArray(d) ? d : (d && (d.items || d.classes)) || []; });
  // Índice global de personas por un término común (ej. «Co-Docente»): ~15 páginas en paralelo en vez de leer escuela por escuela
  const GIDX = new Map();
  const globalIdx = (term, onProg) => memGet(GIDX, term, async () => {
    const pg = async p => { const d = await apiGet(`/org/${ORG}/people`, [['pageSize', '100'], ['page', String(p)], ['searchTerm', term]]); return d || {}; };
    const first = await pg(0); const total = +first.totalPeople || 0, n = Math.min(400, Math.ceil(total / 100)); const out = [...(first.people || [])]; let next = 1, done = 1;
    const w = async () => { while (next < n) { const p = next++; out.push(...((await pg(p)).people || [])); done++; if (onProg) onProg(done, n); } };
    await Promise.all(Array.from({ length: 16 }, w));
    const m = new Map(); for (const x of out) { const e = String(x.email || '').trim().toLowerCase(); if (e && !m.has(e)) m.set(e, x); } return m; });
  const statusOf = o => String((o && (o.status || o.membershipStatus || o.invitationStatus || (o.user && o.user.status))) || '').toUpperCase();
  // Si un código aparece en varias escuelas (ej. una copia sin código o en otra organización) se registra y se puede elegir la organización
  const ORGPREF = { org: '', soloCodigo: false }, MULTI = new Map(), ORGS = new Set();
  const realCode = s => { const c = String(s.code ?? '').trim(); return c && c !== 'undefined' && c !== 'null'; };
  function pickSchools(code, hits) {
    hits.forEach(s => s.parentOrgName && ORGS.add(s.parentOrgName));
    if (hits.length > 1 && !MULTI.has(code)) { MULTI.set(code, hits); orgUI && orgUI(); }
    let L = hits;
    if (ORGPREF.soloCodigo) { const f = L.filter(realCode); if (f.length) L = f; }
    if (ORGPREF.org) { const f = L.filter(s => s.parentOrgName === ORGPREF.org); if (f.length) L = f; }
    return L;
  }
  let orgUI = null;
  async function findSchools(code) { return pickSchools(code, await findSchoolsAll(code)); }
  async function findSchoolsAll(code) {
    if (dirFresh()) { const hit = DIR.map.get(code); if (hit) return hit; }
    const d = await apiGet(`/org/${ORG}/schools`, [['pageSize', '50'], ['page', '0'], ['searchTerm', code]]);
    return (d.schools || []).filter(s => codeOf(s) === code);
  }
  async function getClasses(schoolIds) {
    if (schoolIds.length && schoolIds.every(clsFresh)) return schoolIds.flatMap(id => CLS.get(id).items);
    return getClassesRaw(schoolIds);
  }
  async function getClassesRaw(schoolIds) {
    const items = []; let cursor = null;
    for (let guard = 0; guard < 50; guard++) {
      const p = schoolIds.map(id => ['schoolIds[]', id]);
      p.push(['archivedFilter', 'ACTIVE'], ['sortField', 'CREATED_AT'], ['sortDirection', 'DESC'], ['limit', '500']);
      if (cursor) p.push(['cursor', cursor]);
      const d = await apiGet(`/org/${ORG}/classes/picker`, p);
      items.push(...(d.items || []));
      if (!d.hasMore || !d.nextCursor) break;
      cursor = d.nextCursor;
    }
    return items;
  }

  // ---------- Asignación (solo tras confirmar) ----------
  const COURSE_CREATOR = '019b8fc64e9b718bb427a921db1c3d27'; // Kira El Salvador
  async function apiSend(method, path, body) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const r = await kfetch(API + path, { method, headers: { ...(await headers(attempt > 0)), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if ((r.status === 401 || r.status === 403) && attempt === 0) continue;
      const t = await withTimeout(r.text(), TIMEOUT_MS, 'Kira dejó de enviar la respuesta (' + Math.round(TIMEOUT_MS / 1000) + ' s)'); let j = null; try { j = JSON.parse(t); } catch (e) {}
      if (!r.ok || (j && j.success === false)) throw Object.assign(new Error((j && j.msg) || ('HTTP ' + r.status)), { status: r.status || (j && j.code) });
      return j ? j.data : null;
    }
  }
  const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  // Catálogo: título normalizado -> {id, title}. Todas las escuelas esperan la misma carga completa;
  // si la carga falla, se vuelve a intentar en la siguiente escuela (nunca se usa un catálogo a medias)
  let catalogP = null;
  function loadCatalog() {
    return catalogP ||= (async () => {
      const catalog = {}; let cursor = null;
      for (let guard = 0; guard < 20; guard++) {
        const body = { types: ['COURSE'], pageSize: 100, creatorIds: [COURSE_CREATOR], sortField: 'TITLE', sortDirection: 'ASC' };
        if (cursor) body.cursor = cursor;
        const d = await apiSend('POST', `/org/${ORG}/resources`, body);
        for (const it of d.items || []) catalog[norm(it.title)] = { id: it.id, title: String(it.title).trim() };
        if (!d.hasMore || !d.nextCursor) break;
        cursor = d.nextCursor;
      }
      return catalog;
    })().catch(e => { catalogP = null; throw e; });
  }
  // Mismos valores que usa Kira al asignar a mano (capturados del modal "Asignar")
  function assignBody(course, classIds) {
    return {
      title: course.title, resourceType: 'COURSE', resourceMetadataId: course.id, classIds,
      selectAllMatchingClasses: false, organizationId: ORG,
      requiredSubmissionToProgress: true, aiTutorEnabled: true, aiFeedbackEnabled: true, instantFeedbackEnabled: true,
      readAloudEnabled: true, studentViewRubricEnabled: false, numberOfAttempts: 3,
      shuffleQuestions: false, shuffleOptions: false,
      calculatorFourFunction: false, calculatorScientific: false, calculatorGraphing: false,
      autoSequenceEnabled: false, courseStepLocking: false, lockUnscheduledContent: false
    };
  }
  // Explica de quién es el error al asignar: plataforma Kira, permisos, datos o lentitud
  function errExplain(e) {
    const st = +(e && e.status) || 0, m = String((e && e.message) || '');
    if (st >= 500) return { kind: 'kira', text: `Falla de la plataforma Kira (error ${st} del servidor). No es error del revisor ni de los datos.` };
    if (st === 401 || st === 403) return { kind: 'perm', text: `Kira no permite esta acción con tu cuenta (sin permiso, ${st}).` };
    if (st === 429) return { kind: 'slow', text: 'Kira está saturado (demasiadas peticiones). Espera unos minutos.' };
    if (st >= 400) return { kind: 'data', text: `Kira rechazó los datos (${st}): ${m}` };
    if (/no respondió|dejó de enviar|Failed to fetch|NetworkError/i.test(m)) return { kind: 'slow', text: 'Kira no respondió a tiempo: la plataforma está lenta o sin conexión.' };
    return { kind: 'other', text: m || 'Error desconocido' };
  }
  // Estado de la cola de asignaciones de Kira (todas las cuentas): detecta si está lenta o detenida
  async function queueStatus() {
    const jobs = await listJobs(), now = Date.now();
    const pend = jobs.filter(j => /PENDING|PROCESSING|RUNNING|QUEUED/i.test(j.status));
    const oldest = pend.reduce((a, j) => Math.min(a, Date.parse(j.createdAt) || now), now);
    const lastDone = jobs.filter(j => j.status === 'DONE').reduce((a, j) => Math.max(a, Date.parse(j.updatedAt || j.completedAt || j.createdAt) || 0), 0);
    const mins = Math.round((now - oldest) / 60000);
    return { pend, mins, lastDone, stuck: pend.length > 0 && mins >= 10, jobs };
  }
  const hhmm = t => t ? new Date(t).toLocaleTimeString('es-SV', { hour: '2-digit', minute: '2-digit' }) : '—';
  const queueAlert = q => q && q.stuck ? `<div class="alert" style="margin-top:10px;background:#fbe4e2;border-color:#b3261e55;color:#7a1c16"><b>⚠ Kira está lento o detenido para asignar.</b> Hay ${q.pend.length} asignación(es) en cola sin procesar desde hace ${q.mins} min (desde las ${hhmm(Date.now() - q.mins * 60000)}). Último trabajo completado: ${hhmm(q.lastDone)}<br>Lo que asignes ahora puede tardar o fallar; es un problema de la plataforma, no del revisor.</div>` : '';
  async function listJobs() {
    const d = await apiGet('/kira-assignment/v2/bulk-assign', [['organizationId', ORG]]);
    return d.jobs || [];
  }

  // ---------- Hoja de Google ----------
  function parseCSV(t) {
    const out = []; let row = [], f = '', q = false;
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"') q = true;
      else if (c === ',') { row.push(f); f = ''; }
      else if (c === '\n') { row.push(f); out.push(row); row = []; f = ''; }
      else if (c !== '\r') f += c;
    }
    if (f || row.length) { row.push(f); out.push(row); }
    // Filas completas entre comillas ("B9,10005,…"): Sheets a veces exporta así; se vuelven a separar
    const nh = out.length ? out[0].length : 0;
    if (nh > 1) for (let i = 1; i < out.length; i++) if (out[i].length === 1 && out[i][0].includes(',')) { const r2 = parseCSV(out[i][0])[0]; if (r2 && r2.length > 1) out[i] = r2; }
    return out;
  }
  async function loadSheet(id, tab) {
    const r = await fetch(`https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(tab)}`, { credentials: 'omit' });
    const t = await r.text();
    if (!r.ok || t.trim().startsWith('<')) throw new Error('La hoja no es accesible (¿está compartida con enlace?)');
    return parseCSV(t);
  }

  // Cursos que ya tiene cada clase (misma consulta que usa Kira para el aviso "Este recurso ya está asignado")
  async function getAssigned(classIds) {
    const map = {}, batches = [];
    for (let i = 0; i < classIds.length; i += 25) batches.push(classIds.slice(i, i + 25));
    // Lotes de 25 clases, 3 a la vez
    let k = 0;
    const w = async () => { while (k < batches.length) {
      const d = await apiSend('POST', '/kira-assignment/v2/assigned-resources-for-classes', { classIds: batches[k++], organizationId: ORG });
      for (const it of (d && d.items) || []) (map[it.classId] ||= []).push({ rid: it.resourceMetadataId, title: String(it.title || '').trim(), type: it.resourceType, at: it.assignedAt, ...datesOf(it), archived: isArchivedTask(it), rawItem: it });
    } };
    await Promise.all(Array.from({ length: Math.min(6, nW()) }, w));
    return map;
  }
  // Personas de la escuela (misma consulta que la página "Lista" de Kira / people.csv)
  async function getPeople(orgId) {
    const SIZE = 100, MAX_PAGES = 200;
    const page = async p => { const d = await apiGet(`/org/${orgId}/people`, [['pageSize', String(SIZE)], ['page', String(p)]]); return { d, list: (d && d.people) || [] }; };
    const p0 = await page(0);
    if (p0.list.length < SIZE) return p0.list;
    const total = +(p0.d && p0.d.totalPeople) || 0;
    if (!total) {
      // Kira no dijo cuántas personas hay: página por página, como antes
      const all = [...p0.list];
      for (let p = 1; p < MAX_PAGES; p++) { const { list } = await page(p); all.push(...list); if (list.length < SIZE) break; }
      return all;
    }
    // Con el total conocido, las demás páginas se piden 3 a la vez
    const n = Math.min(MAX_PAGES, Math.ceil(total / SIZE)), pages = [p0.list]; let next = 1;
    const w = async () => { while (next < n) { const p = next++; pages[p] = (await page(p)).list; } };
    await runW(w);
    return pages.flat();
  }
  /* Conteo por email único (reglas del usuario):
     - docentes y estudiantes con la misma regla
     - accedió = tiene fecha de último acceso (lastActiveAt)
     - invitado = estado INVITED (aún no activa su cuenta)
     - no cuentan las cuentas genéricas ("Co-docente …" o email = código de la escuela) */
  function countPeople(people, code) {
    const roleOf = p => (p.roleMemberships || []).map(r => r.role && r.role.baseRole).filter(Boolean);
    const generic = p => /co-?docente/i.test(p.name || '') || String(p.email || '').toLowerCase().split('@')[0] === String(code).toLowerCase();
    const res = {};
    for (const [key, role] of [['t', 'teacher'], ['s', 'student']]) {
      const byEmail = new Map();
      for (const p of people) {
        if (!roleOf(p).includes(role) || generic(p)) continue;
        const e = String(p.email || '').trim().toLowerCase(); if (!e) continue;
        const prev = byEmail.get(e) || { acc: false, inv: false, last: 0, first: 0 };
        const t = p.lastActiveAt ? Date.parse(p.lastActiveAt) || 0 : 0;
        const fRaw = p.firstActiveAt || p.firstLoginAt || p.firstLoginDate || p.activatedAt || p.acceptedAt || p.joinedAt;
        const f = p.lastActiveAt && fRaw ? Date.parse(fRaw) || 0 : 0;
        byEmail.set(e, { acc: prev.acc || !!p.lastActiveAt, inv: prev.inv || String(p.status).toUpperCase() === 'INVITED', last: Math.max(prev.last, t), first: f && prev.first ? Math.min(prev.first, f) : (f || prev.first) });
      }
      const v = [...byEmail.values()];
      res[key + 'U'] = byEmail.size;
      res[key + 'A'] = v.filter(x => x.acc).length;
      res[key + 'I'] = v.filter(x => !x.acc && x.inv).length;
      res[key + 'Last'] = v.map(x => x.last).filter(Boolean); // solo fechas de último acceso, sin datos personales
      res[key + 'First'] = v.filter(x => x.acc).map(x => x.first || 0); // primer acceso (0 = Kira no lo informa)
    }
    return res;
  }
  // Índice de estudiantes de la escuela (email / id → accedió, invitado), solo en memoria
  function studentIndex(people, code) {
    const idx = new Map();
    for (const p of people) {
      const roles = (p.roleMemberships || []).map(r => r.role && r.role.baseRole);
      if (!roles.includes('student')) continue;
      const v = { acc: !!p.lastActiveAt, inv: String(p.status).toUpperCase() === 'INVITED', name: p.name || [p.firstName, p.lastName].filter(Boolean).join(' ') };
      for (const k of [p.email && String(p.email).trim().toLowerCase(), p.userId, p.id, p.user && p.user.id].filter(Boolean)) {
        const o = idx.get(k) || { acc: false, inv: false, name: '' }; idx.set(k, { acc: o.acc || v.acc, inv: o.inv || v.inv, name: o.name || v.name });
      }
    }
    return idx;
  }
  // Estudiantes de una clase (GET /class/{id}); busca la lista de estudiantes dentro de la respuesta
  function rosterOf(d) {
    let best = null, bestScore = -1;
    const walk = (o, key, depth) => {
      if (!o || typeof o !== 'object' || depth > 5) return;
      if (Array.isArray(o)) {
        const items = o.filter(x => x && typeof x === 'object');
        if (items.length && items.some(x => x.email || x.userId || x.studentId || (x.user && (x.user.email || x.user.id)))) {
          if (/teacher|instructor|docente|co-?teacher/i.test(key)) return;
          const sc = (/student|estudiante|member|roster|people|users/i.test(key) ? 10 : 0) + items.length / 1000;
          if (sc > bestScore) { best = items; bestScore = sc; }
        }
        items.forEach(x => walk(x, key, depth + 1)); return;
      }
      for (const k of Object.keys(o)) walk(o[k], k, depth + 1);
    };
    walk(d, 'root', 0);
    return (best || []).filter(x => { const r = String(x.role || x.baseRole || (x.role && x.role.baseRole) || '').toLowerCase(); return !r || r.includes('student'); });
  }
  async function classInvited(classId, idx) {
    const d = await getClassRaw(classId);
    const list = rosterOf(d);
    if (!list.length) return null;
    let inv = 0, tot = 0; const seen = new Set(), names = [];
    for (const x of list) {
      const u = x.user || {};
      const email = String(x.email || u.email || '').trim().toLowerCase();
      const ids = [email, x.userId, x.studentId, x.id, u.id].filter(Boolean);
      const key = ids[0]; if (!key || seen.has(key)) continue; seen.add(key); tot++;
      const hit = ids.map(k => idx && idx.get(k)).find(Boolean);
      const st = String(x.status || x.inviteStatus || x.membershipStatus || u.status || '').toUpperCase();
      const acc = hit ? hit.acc : !!(x.lastActiveAt || u.lastActiveAt);
      const isInv = hit ? hit.inv : /INVIT|PENDING/.test(st);
      if (!acc && isInv) { inv++; names.push((x.name || [x.firstName, x.lastName].filter(Boolean).join(' ') || u.name || (hit && hit.name) || email || 'Sin nombre').trim()); }
    }
    return { inv, tot, names: names.sort((a, b) => a.localeCompare(b, 'es')) };
  }
  // Datos completos de una clase (se guardan para no pedirlos dos veces)
  const classCache = new Map();
  function getClassRaw(classId) {
    if (!classCache.has(classId)) classCache.set(classId, apiGet(`/class/${classId}`, []).catch(e => { classCache.delete(classId); throw e; }));
    return classCache.get(classId);
  }

  // ---------- Matrícula (CSV con el mismo formato de las matrículas) ----------
  const normPerson = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toUpperCase();
  const splitPerson = o => {
    const u = (o && o.user) || {};
    const first = o.firstName || o.givenName || o.first_name || u.firstName || u.givenName || '';
    const last = o.lastName || o.familyName || o.last_name || u.lastName || u.familyName || '';
    const full = o.name || o.fullName || o.displayName || u.name || u.fullName || [first, last].filter(Boolean).join(' ');
    return { first: String(first).trim(), last: String(last).trim(), full: String(full).trim() };
  };
  /* Separa "NOMBRES APELLIDOS" (como lo guarda Kira) en nombre y apellido:
     - "APELLIDOS, NOMBRES" con coma → se separa por la coma
     - docentes con correo nombre.nombre.apellido@… → los nombres salen del correo
     - si no: los 2 últimos apellidos (uniendo DE, DEL, DE LA, VDA. DE…) y lo demás son nombres */
  function splitFullName(full, email) {
    full = String(full || '').replace(/\s+/g, ' ').trim();
    if (!full) return { first: '', last: '' };
    if (full.includes(',')) { const [a, ...b] = full.split(','); return { first: b.join(' ').trim(), last: a.trim() }; }
    const w = full.split(' '), N = w.map(normPerson);
    // Por correo: marta.areli.ayala@… → nombres = MARTA ARELI
    const local = String(email || '').toLowerCase().split('@')[0];
    if (local && /[a-z]/.test(local) && local.includes('.')) {
      const parts = local.split(/[._-]+/).filter(Boolean).map(normPerson);
      let k = 0; while (k < N.length && k < parts.length && N[k] === parts[k]) k++;
      if (k > 0 && k < N.length && k < parts.length) return { first: w.slice(0, k).join(' '), last: w.slice(k).join(' ') };
    }
    const PART = new Set(['DE', 'DEL', 'LA', 'LAS', 'LOS', 'Y', 'VDA', 'VDA.', 'VIUDA', 'SAN', 'SANTA']);
    const units = [];
    for (let i = w.length - 1; i >= 0; i--) {
      if (units.length && PART.has(N[i]) && i > 0) { units[0] = w[i] + ' ' + units[0]; continue; }
      units.unshift(w[i]);
    }
    // Nombres compuestos que no son apellidos: MARÍA DE LOS ÁNGELES, JOSÉ DE JESÚS, ANA DEL CARMEN…
    const NAMEC = /^(DE LOS ANGELES|DE JESUS|DEL CARMEN|DE LA PAZ|DEL ROSARIO|DE LOURDES|DE FATIMA|DE MARIA|DEL PILAR|DE LOS SANTOS|DE LA LUZ|DEL TRANSITO|DE LA O)$/;
    for (let i = units.length - 2; i > 0; i--) if (NAMEC.test(normPerson(units[i]))) { units[i - 1] += ' ' + units[i]; units.splice(i, 1); }
    if (units.length === 1) return { first: units[0], last: '' };
    if (units.length === 2) return { first: units[0], last: units[1] };
    if (units.length === 3) return { first: units[0], last: units.slice(1).join(' '), guess: w.length === 3 };
    return { first: units.slice(0, -2).join(' '), last: units.slice(-2).join(' ') };
  }
  // Índice de todas las personas del CE (email / id → nombre y roles)
  function personIndex(people, code) {
    const idx = new Map(), teachersByName = new Map();
    for (const p of people) {
      const roles = (p.roleMemberships || []).map(r => r.role && r.role.baseRole).filter(Boolean);
      const generic = /co-?docente/i.test(p.name || '') || String(p.email || '').toLowerCase().split('@')[0] === String(code).toLowerCase();
      const v = { ...splitPerson(p), email: String(p.email || '').trim().toLowerCase(), roles, generic, status: String(p.status || '').toUpperCase() };
      for (const k of [v.email, p.userId, p.id, p.user && p.user.id].filter(Boolean)) if (!idx.has(k)) idx.set(k, v);
      if (roles.includes('teacher') && !generic && v.full) { const n = normPerson(v.full); teachersByName.set(n, teachersByName.has(n) ? null : v); }
    }
    idx.teachersByName = teachersByName;
    return idx;
  }
  // Separa el nombre de clase de Kira: "10 TÉCNICO INFRA A Matutino Clase Matemática"
  function partsOfClass(x) {
    const t = String(x.name || '').trim().split(/\s+/);
    if (t.length < 5) return { grado: x.grade ?? '', track: '-', subtrack: '-', seccion: x.section || '', turno: x.block || '', tipo: x.refuerzo ? 'Refuerzo' : 'Clase', asig: x.subject || '' };
    const mid = t.slice(1, -4);
    return { grado: t[0], track: mid[0] || '-', subtrack: mid.slice(1).join(' ') || '-', seccion: t[t.length - 4], turno: t[t.length - 3], tipo: t[t.length - 2], asig: t[t.length - 1] };
  }
  // Personas de una clase según el rol: busca las listas de estudiantes o de docentes en la respuesta
  function peopleOfClass(d, want) {
    const out = [];
    const isPerson = o => o && typeof o === 'object' && !Array.isArray(o) && (o.email || o.userId || o.studentId || o.teacherId || (o.user && (o.user.email || o.user.id)));
    const roleTxt = o => String((o.role && (o.role.baseRole || o.role.name || o.role)) || o.baseRole || o.classRole || o.memberRole || '').toLowerCase();
    const walk = (o, key, depth, ctx) => {
      if (!o || typeof o !== 'object' || depth > 6) return;
      const k = String(key || '');
      const c = /co-?teacher|teacher|instructor|docente|owner/i.test(k) ? 'teacher' : /student|estudiante|learner|alumno/i.test(k) ? 'student' : ctx;
      if (Array.isArray(o)) { o.forEach(x => walk(x, key, depth + 1, c)); return; }
      if (isPerson(o)) {
        const r = roleTxt(o);
        const role = /teacher|instructor|docente/.test(r) ? 'teacher' : /student/.test(r) ? 'student' : c;
        if (role) out.push({ o, role });
        return;
      }
      for (const kk of Object.keys(o)) walk(o[kk], kk, depth + 1, c);
    };
    walk(d, 'root', 0, null);
    return out.filter(z => z.role === want).map(z => z.o);
  }
  async function matricula(r, role) {
    const rows = r.rows.filter(x => x.classId), idx = r.pIdx || new Map(), L = [];
    let next = 0, done = 0, splitOk = 0, total = 0, fallback = 0, guessed = 0, skippedInv = 0;
    const btns = $$(`button.mat[data-code="${CSS.escape(r.code)}"]`);
    const label = t => btns.forEach(b => { if (b.dataset.role === role) b.textContent = t; });
    btns.forEach(b => b.disabled = true);
    const per = new Array(rows.length);
    const work = async () => {
      while (next < rows.length) {
        const i = next++, x = rows[i], cp = partsOfClass(x), lines = [];
        let list = [];
        try { list = peopleOfClass(await getClassRaw(x.classId), role); } catch (e) { list = []; }
        const seen = new Set();
        for (const o of list) {
          const u = o.user || {};
          const email = String(o.email || u.email || '').trim().toLowerCase();
          const hit = [email, o.userId, o.studentId, o.teacherId, o.id, u.id].filter(Boolean).map(k => idx.get(k)).find(Boolean);
          if (hit && hit.generic) continue;
          // Solo personas ACTIVAS (se omiten las invitadas que aún no activan su cuenta)
          const stc = String((hit && hit.status) || o.status || o.inviteStatus || o.membershipStatus || u.status || '').toUpperCase();
          if (/INVIT|PENDING/.test(stc)) { skippedInv++; continue; }
          const sp = splitPerson(o), em = email || (hit && hit.email) || '';
          const key = em || sp.full; if (!key || seen.has(key)) continue; seen.add(key);
          let first = sp.first || (hit && hit.first) || '', last = sp.last || (hit && hit.last) || '';
          if (!last) { const z = splitFullName(first && !sp.last && !(hit && hit.last) ? first : (sp.full || (hit && hit.full) || first), em); first = z.first; last = z.last; if (z.guess) guessed++; }
          total++; if (last) splitOk++;
          lines.push([last.toUpperCase(), first.toUpperCase(), em]);
        }
        // Docentes: si Kira no los trae en la clase, se usa el docente principal de la lista de clases
        if (role === 'teacher' && !lines.length && x.teacher && !/co-?docente/i.test(x.teacher)) {
          const t = idx.teachersByName && idx.teachersByName.get(normPerson(x.teacher));
          if (t && /INVIT|PENDING/.test(t.status || '')) { skippedInv++; } else {
          let sp = t || { first: x.teacher, last: '', email: '' };
          if (!sp.last) { const z = splitFullName(sp.full || sp.first, sp.email); sp = { ...sp, first: z.first, last: z.last }; if (z.guess) guessed++; }
          total++; fallback++; if (sp.last) splitOk++;
          lines.push([String(sp.last || '').toUpperCase(), String(sp.first || x.teacher).toUpperCase(), sp.email || '']);
          }
        }
        lines.sort((a, b) => (a[0] + ' ' + a[1]).localeCompare(b[0] + ' ' + b[1], 'es'));
        per[i] = lines.map(l => [r.code, r.name, cp.grado, cp.track, cp.subtrack, cp.seccion, cp.turno, cp.tipo, cp.asig, role === 'teacher' ? 'Teacher' : 'Student', l[2], l[0], l[1], x.name]);
        done++; label(`${role === 'teacher' ? 'Docentes' : 'Estudiantes'} ${done}/${rows.length}…`);
      }
    };
    try {
      await Promise.all([work(), work(), work(), work()]);
      const order = rows.map((x, i) => ({ x, i })).sort((a, b) => (a.x.grade ?? 99) - (b.x.grade ?? 99) || String(a.x.name).localeCompare(String(b.x.name), 'es', { numeric: true }));
      for (const { i } of order) L.push(...(per[i] || []));
      const head = ['CODIGO_CE', 'NOMBRE_CE', 'GRADO', 'TRACK', 'SUBTRACK', 'SECCION', 'TURNO', 'TIPO', 'ASIGNATURA', 'ROL', 'CORREO', 'APELLIDO', 'NOMBRE', 'ClassName (KIRA)'];
      const csv = '\ufeff' + [head, ...L].map(l => l.map(v => { v = String(v ?? ''); return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }).join(',')).join('\r\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const who = role === 'teacher' ? 'Docentes' : 'Estudiantes';
      a.download = `${who} KIRA - ${r.code} - ${String(r.name).replace(/[\\/:*?"<>|]/g, '')} - ${who}.csv`;
      root.appendChild(a); a.click(); a.remove();
      const note = $(`#matmsg-${CSS.escape(r.code)}`);
      if (note) note.innerHTML = `${who} activos: ${L.length} fila(s) en ${rows.length} clase(s).` + (skippedInv ? ` Se omitieron ${skippedInv} fila(s) de invitados.` : '') + (total && splitOk < total ? ` <span class="bad">${total - splitOk} sin apellido separado.</span>` : '') + (guessed ? ` <span class="hint" style="margin:0">${guessed} nombre(s) de 3 palabras: se tomó 1 nombre + 2 apellidos; revísalos.</span>` : '') + (fallback ? ` ${fallback} clase(s) con el docente principal de la lista de clases.` : '') + (!L.length ? ' <span class="bad">Kira no devolvió personas para estas clases.</span>' : '');
    } finally {
      btns.forEach(b => { b.disabled = false; b.textContent = b.dataset.role === 'teacher' ? 'Matrícula docentes (CSV)' : 'Matrícula estudiantes (CSV)'; });
    }
  }

  // Al abrir un CE: cuenta invitados por clase (4 a la vez) y actualiza la tabla de detalle
  async function loadClassInvites(r, i) {
    if (r.invLoading || r.invDone) return; r.invLoading = true;
    const rows = r.rows.filter(x => x.classId); let next = 0;
    const paint = x => { if (i < 0) return; const el = root.getElementById ? root.getElementById('inv-' + x.classId) : $('#inv-' + CSS.escape(x.classId)); if (el) el.innerHTML = invCell(x); };
    const sumEl = () => $('#invsum' + i);
    const work = async () => { while (next < rows.length) { const x = rows[next++]; try { x.inv = await classInvited(x.classId, r.stuIdx); } catch (e) { x.inv = { err: e.message }; } paint(x); } };
    await Promise.all([work(), work(), work(), work()]);
    r.invLoading = false; r.invDone = true;
    const el = i >= 0 && sumEl(); if (el) el.innerHTML = invSummary(r);
  }
  const invCell = x => x.inv === undefined ? '<span class="hint">…</span>' : x.inv === null ? '<span class="hint" title="Kira no devolvió la lista de estudiantes de esta clase">—</span>' : x.inv.err ? '<span class="hint bad" title="' + esc(x.inv.err) + '">error</span>' : (x.inv.inv ? `<b style="color:#9a5b00">${x.inv.inv}</b>` : '0');
  const invSummary = r => { const ok = r.rows.filter(x => x.inv && !x.inv.err); if (!ok.length) return r.invDone ? '<span class="hint">No se pudo obtener la lista de estudiantes por clase.</span>' : '<span class="hint">Contando invitados por sección…</span>'; const t = ok.reduce((a, x) => a + x.inv.inv, 0); return `<span class="hint">Estudiantes invitados (sin acceder) por sección: <b>${t}</b> en ${ok.filter(x => x.inv.inv).length} de ${ok.length} clase(s).</span>`; };

  // Revisa una escuela completa: clases + cursos asignados + catálogo + personas
  let autoSectionInv = true; // en revisiones grandes, los invitados por sección se cargan con un botón
  async function reviewSchool(code, schools) {
    const classes = schools.length ? await getClasses(schools.map(s => s.schoolId)) : [];
    const withTasks = classes.filter(c => (c.assignmentsCount ?? 0) > 0).map(c => c.classId);
    const assigned = withTasks.length ? await getAssigned(withTasks) : {};
    const cat = await loadCatalog();
    const r = analyze(code, schools, classes, assigned, cat);
    r.orgIds = schools.map(s => s.orgId).filter(Boolean);
    // Las personas se piden al mismo tiempo que las tareas (antes era una cosa después de la otra)
    const peopleP = Promise.all([...new Set(r.orgIds)].map(o => getPeople(o))).then(L => L.flat());
    peopleP.catch(() => {});
    if (autoSectionInv) await Promise.all([
      (async () => { if (r.dom.length) { try { await loadDominio(r); } catch (e) {} } try { await loadArchived(r); } catch (e) {} })(),
      (async () => { try { await loadDupProgress(r); } catch (e) {} })()]);
    try {
      const people = await peopleP;
      r.people = countPeople(people, code);
      r.stuIdx = studentIndex(people, code);
      r.pIdx = personIndex(people, code);
      // Invitados por sección: ya no se cuentan al revisar (pedía cada clase una por una).
      // Se cargan al abrir el CE o con el botón "Cargar invitados por sección".
      if (!(r.people.sI > 0)) { r.rows.forEach(x => { x.inv = { inv: 0, tot: null, names: [] }; }); r.invDone = true; }
    } catch (e) { r.people = null; r.peopleError = e.message; }
    return r;
  }

  // ---------- Clasificación ----------
  function gradeOf(c) {
    const m = String(c.name || '').match(/^\s*(\d{1,2})(?!\d)/); if (m) return +m[1];
    const g = String(c.gradeLevel || ''); const d = g.match(/(\d{1,2})/); if (d) return +d[1];
    if (/kinder|pre/i.test(g)) return 0;
    return null;
  }
  function subjectOf(c) {
    const n = String(c.name || '');
    if (c.subject === 'MATHEMATICS' || /matem/i.test(n)) return 'Matemáticas';
    if (c.subject === 'ENGLISH_LANGUAGE_ARTS' || /lenguaje/i.test(n)) return 'Lenguaje';
    // Igual que Kira: SCIENCE se muestra como «Ciencia»
    if (c.subject === 'SCIENCE' || /ciencia/i.test(n)) return 'Ciencia';
    if (c.subject === 'SOCIAL_STUDIES') return 'Estudios Sociales';
    return c.subject || 'Otra';
  }
  const isRefuerzo = c => /refuerzo|remedia/i.test(String(c.name || ''));
  // Clases de Dominio: "5 - - B Matutino Dominio 1" → Dominio 1 = Lenguaje, Dominio 19 = Matemáticas
  const domNum = c => { const m = String(c.name || '').match(/dominio\s*(\d+)/i); return m ? +m[1] : null; };
  const DOM_SUBJ = { 1: 'Lenguaje', 19: 'Matemáticas' };
  // Fechas de una tarea (desbloqueo y vencimiento), buscando los nombres de campo que usa Kira
  function datesOf(o) {
    let due = null, avail = null;
    const walk = (x, d, pk = '') => {
      if (!x || typeof x !== 'object' || d > 3) return;
      for (const [k0, v] of Object.entries(x)) {
        const k = pk ? pk + '.' + k0 : k0;
        if (v && typeof v === 'object') { walk(v, d + 1, k); continue; }
        if (v == null || v === '') continue;
        const isDate = typeof v === 'number' ? v > 1e9 : /^\d{4}-\d{2}-\d{2}/.test(String(v));
        if (!isDate) continue;
        if (!due && /due|deadline|vence|close|end(s)?(date|at|time)?\b|\.end/i.test(k) && !/overdue|count|start/i.test(k)) due = v;
        else if (!avail && /avail|unlock|start|open|release|publish|schedul|visible/i.test(k) && !/unavailable/i.test(k)) avail = v;
      }
    };
    walk(o, 0);
    return { due, avail };
  }
  const fmtDate = v => { if (!v) return ''; const d = new Date(typeof v === 'number' && v < 1e12 ? v * 1000 : v); return isNaN(d) ? String(v) : d.toLocaleDateString('es-SV', { day: '2-digit', month: '2-digit', year: 'numeric' }); };
  // ¿La tarea está archivada? (Kira la muestra en el filtro "Archivado")
  const isArchivedTask = x => Object.entries(x).some(([k, v]) => (/^(archived|isarchived)$/i.test(k) && v === true) || (/^(archivedat|archiveddate)$/i.test(k) && !!v) || (/^(status|state|assignmentstatus|lifecycle)$/i.test(k) && /archiv/i.test(String(v))));
  // Estado de Dominio de una clase: activas, archivadas y duplicadas
  const domState = x => {
    const t = x.domTasks || [], act = t.filter(z => !z.archived), arc = t.filter(z => z.archived);
    const arcN = arc.length + (x.archCount || 0);
    const st = act.length >= 2 ? 'Duplicado' : act.length === 1 ? 'Asignado' : arcN ? 'Solo archivado' : x.domLoaded ? 'Sin asignar' : 'Sin cargar';
    return { act, arc, arcN, st };
  };
  const domPill = st => ({ 'Asignado': 'p-ok', 'Duplicado': 'p-bad', 'Solo archivado': 'p-warn', 'Sin asignar': 'p-warn' }[st] || 'p-gray');
  // Tareas de una clase: se piden una sola vez por revisión (archivadas, duplicadas y Dominio usan la misma respuesta).
  // Solo vive en memoria mientras el panel está abierto; se borra al volver a revisar el CE.
  const taskCache = new Map();
  function classTasks(classId) {
    if (!taskCache.has(classId)) taskCache.set(classId, fetchClassTasks(classId).catch(e => { taskCache.delete(classId); throw e; }));
    return taskCache.get(classId);
  }
  // Tareas de una clase (misma consulta que la pestaña "Tareas" de Kira)
  async function fetchClassTasks(classId) {
    const d = await apiGet(`/kira-assignment/v2/class/${classId}`, []);
    const out = [], seen = new Set();
    const walk = (x, depth, path = '') => {
      if (!x || typeof x !== 'object' || depth > 5) return;
      if (Array.isArray(x)) { x.forEach(y => walk(y, depth + 1, path)); return; }
      const title = x.title || x.resourceTitle || x.name;
      if (typeof title === 'string' && (x.assignmentId || x.id || x.resourceMetadataId || x.dueDate !== undefined || x.dueAt !== undefined)) {
        const key = (x.assignmentId || x.id || '') + '|' + title;
        if (!seen.has(key)) {
          seen.add(key);
          // Kira guarda las fechas y el archivado por clase dentro de "classes": se usa la entrada de esta clase
          const ce = Array.isArray(x.classes) ? x.classes.find(c => c && [c.classId, c.id, c.class && c.class.id, c.class && c.class.classId].includes(classId)) || (x.classes.length === 1 ? x.classes[0] : null) : null;
          const dc = ce ? datesOf(ce) : {}, dx = datesOf({ ...x, classes: undefined });
          out.push({ title: title.trim(), progress: progressOf(ce, x), created: x.createdAt || x.assignedAt || (ce && (ce.createdAt || ce.assignedAt)) || null, rids: (x.resources || []).map(rr => rr && (rr.resourceMetadataId || rr.resourceId || rr.id)).filter(Boolean).concat([x.resourceMetadataId].filter(Boolean)), due: dc.due || dx.due, avail: dc.avail || dx.avail, archived: (ce && isArchivedTask(ce)) || isArchivedTask(x) || /archiv/i.test(path), raw: x, classEntry: ce, path });
        }
        return;
      }
      for (const [k, v] of Object.entries(x)) walk(v, depth + 1, path ? path + '.' + k : k);
    };
    walk(d, 0);
    out.top = d && typeof d === 'object' ? Object.keys(d) : [];
    return out;
  }
  // Avance (%) de una tarea: busca campos de progreso/completado en la entrada de la clase y en la tarea
  function progressOf(...objs) {
    for (const o of objs) {
      if (!o || typeof o !== 'object') continue;
      let found = null;
      const walk = (x, d, pk) => {
        if (found != null || !x || typeof x !== 'object' || d > 3) return;
        const done = x.completedCount ?? x.completedStudents ?? x.studentsCompleted ?? x.completed;
        const tot = x.studentCount ?? x.totalStudents ?? x.studentsCount ?? x.assignedStudents ?? x.total;
        if (typeof done === 'number' && typeof tot === 'number' && tot > 0) { found = 100 * done / tot; return; }
        for (const [k, v] of Object.entries(x)) {
          if (typeof v === 'number' && /progress|completion|percent|pct|avgcompletion|averageprogress/i.test(k) && !/count|total/i.test(k)) { found = v <= 1 && !/percent|pct/i.test(k) ? v * 100 : v; return; }
        }
        for (const [k, v] of Object.entries(x)) if (v && typeof v === 'object' && !Array.isArray(v)) walk(v, d + 1, k);
      };
      walk(o, 0, '');
      if (found != null) return Math.round(found * 10) / 10;
    }
    return null;
  }
  // Avance real de una copia, igual que Kira: lecciones completadas por los estudiantes ÷ (estudiantes × lecciones)
  // (detalle: resources[].gradableCount y classes[].students[].resourceProgress[].completedGradables)
  function detailProgress(det, classId) {
    const D = det && det.data ? det.data : det;
    if (!D || !Array.isArray(D.resources) || !Array.isArray(D.classes)) return null;
    const gc = {}; let G = 0;
    for (const r of D.resources) { const g = Math.max(1, +r.gradableCount || 0); gc[r.metadataId || r.id] = g; G += g; }
    const cls = D.classes.find(c => c && (c.id === classId || c.classId === classId)) || (D.classes.length === 1 ? D.classes[0] : null);
    const st = cls && Array.isArray(cls.students) ? cls.students : null;
    if (!st || !st.length || !G) return null;
    let done = 0, lessons = 0;
    for (const u of st) for (const p of (u.resourceProgress || [])) { const g = gc[p.resourceMetadataId] || 1; const c = Math.min(g, +p.completedGradables || 0); done += c; if (c >= g) lessons++; }
    return { pct: Math.round(1000 * done / (st.length * G)) / 10, students: st.length, resources: D.resources.length, lessons };
  }
  // Avance a partir de la lista de estudiantes de la tarea: % que completó/entregó
  function studentsProgress(o) {
    if (!o || typeof o !== 'object') return null;
    let best = null;
    const walk = (x, d) => {
      if (best != null || !x || typeof x !== 'object' || d > 4) return;
      if (Array.isArray(x)) {
        const st = x.filter(y => y && typeof y === 'object' && (y.studentId || y.userId || y.student || y.email));
        if (st.length >= 1 && st.length === x.length) {
          const vals = st.map(y => { const p = y.progress ?? y.completion ?? y.completionPercentage ?? y.percentComplete ?? y.score;
            if (typeof p === 'number') return p <= 1 ? p * 100 : p;
            const s = String(y.status || y.state || y.submissionStatus || '').toLowerCase();
            if (y.completed === true || y.isCompleted === true || /complet|submit|entreg|done|graded/.test(s)) return 100;
            if (s || y.completed === false) return 0; return null; }).filter(v => v != null);
          if (vals.length) { best = vals.reduce((a, b) => a + b, 0) / vals.length; return; }
        }
        x.forEach(y => walk(y, d + 1)); return;
      }
      for (const v of Object.values(x)) if (v && typeof v === 'object') walk(v, d + 1);
    };
    walk(o, 0);
    return best == null ? null : Math.round(best * 10) / 10;
  }
  // Duplicadas: avance de cada copia del curso, para saber cuál conservar (solo lectura)
  async function loadDupProgress(r) {
    const todo = [...(r.dup || []), ...(r.refDup || [])];
    if (r.dupDone || r.dupLoading || !todo.length) return; r.dupLoading = true;
    let k = 0; const rows = todo.filter(x => !x.dupLoaded);
    const w = async () => { while (k < rows.length) { const x = rows[k++];
      try {
        const t = await classTasks(x.classId), cid = x.course && x.course.id;
        let copies = t.filter(z => (cid && z.rids && z.rids.includes(cid)) || (x.target && norm(z.title) === norm(x.target)));
        // Lo que se ve en la pestaña Tareas manda: si otra tarea aparece 2 o más veces con el mismo nombre, esa es la duplicada
        const byTitle = {}; for (const z of t) (byTitle[norm(z.title)] ||= []).push(z);
        const rep = Object.values(byTitle).filter(a => a.length >= 2).sort((a, b) => b.length - a.length)[0];
        x.dupTitle = null;
        if (copies.length < 2 && rep) { copies = rep; x.dupTitle = rep[0].title; x.times = rep.length; }
        else if (copies.length >= 2) { x.times = copies.length; }
        // Si la lista no trae el avance, se lee el detalle de cada copia (solo lectura)
        for (const z of copies.filter(z => z.progress == null && z.raw && z.raw.id)) {
          try { const det = await withTimeout(apiGet(`/kira-assignment/v2/${z.raw.id}/detail`, []), 20000);
            const ce = det && Array.isArray(det.classes) ? det.classes.find(c => c && [c.classId, c.id, c.class && c.class.id].includes(x.classId)) : null;
            const dp = detailProgress(det, x.classId);
            if (dp) { z.progress = dp.pct; z.prog = dp; } else { z.progress = progressOf(ce, det); if (z.progress == null) z.progress = studentsProgress(ce) ?? studentsProgress(det); }
          } catch (e) {}
        }
        copies.sort((a, b) => ((b.progress ?? -1) - (a.progress ?? -1)) || (Date.parse(a.created || 0) - Date.parse(b.created || 0)));
        x.dupCopies = copies;
        // Las demás tareas de la clase (no son copias del curso) y las archivadas según Kira (pestaña "Archivado")
        x.dupOthers = t.filter(z => !copies.includes(z)).map(z => z.title);
        try { const a = await withTimeout(apiGet('/kira-assignment/v2/tab-count', [['tab', 'archived'], ['classId', x.classId]]), 20000); x.dupArch = typeof a === 'number' ? a : (a && (a.count ?? a.total)) ?? null; } catch (e) { x.dupArch = null; }
      } catch (e) { x.dupErr = e.message; x.dupCopies = []; }
      x.dupLoaded = true; } };
    await runW(w);
    r.dupLoading = false; r.dupDone = true;
  }
  const keepIdx = x => { const c = x.dupCopies || []; if (!c.length) return -1; return c.some(z => z.progress != null) ? 0 : c.reduce((bi, z, i) => Date.parse(z.created || 0) < Date.parse(c[bi].created || 0) ? i : bi, 0); };
  // Revisado en Kira: solo hay una tarea con este curso, así que no es duplicado
  const notDup = x => x.dupLoaded && !x.dupErr && (x.dupCopies || []).length === 1;
  const notDupWhy = x => {
    const o = x.dupOthers || [], parts = [];
    if (o.length) parts.push(o.length === 1 ? `la otra tarea de la clase es distinta: ${o[0]}` : `las otras ${o.length} tareas de la clase son distintas: ${o.join('; ')}`);
    if (x.dupArch) parts.push(`${x.dupArch} archivada${x.dupArch > 1 ? 's' : ''} en Kira`);
    else if (x.dupArch === 0) parts.push('ninguna archivada');
    return 'no es duplicado: Kira tiene una sola tarea con este curso' + (parts.length ? ' · ' + parts.join(' · ') : '');
  };
  // Motivo de la sugerencia, en palabras
  const keepWhy = (x, z) => {
    const c = x.dupCopies || [];
    if (c.length === 1) return notDupWhy(x);
    if (z.progress != null) { const o = c.filter(y => y !== z && y.progress != null).map(y => y.progress + '%'); return `${z.progress}% de avance${o.length ? ` (las otras: ${o.join(', ')})` : ' (mayor avance)'}`; }
    return `asignada primero (${fmtDate(z.created) || '—'}); Kira no informa el avance, por eso se usa la fecha`;
  };
  const copyWhy = (x, z) => z.progress != null ? `${z.progress}% de avance, menor` : `asignada después (${fmtDate(z.created) || '—'})`;
  const dupTxt = x => notDup(x) ? (z => `${esc(z.title)} · <span class="hint" style="margin:0">asignada ${esc(fmtDate(z.created)) || '—'}</span>${z.progress != null ? ` · <b>${z.progress}%</b>` : ''} <span class="pill p-ok">${esc(notDupWhy(x))}</span>`)(x.dupCopies[0]) : (x.dupCopies || []).map((z, i) => `${esc(z.title)} · <span class="hint" style="margin:0">asignada ${esc(fmtDate(z.created)) || '—'}</span> · <b>${z.progress != null ? z.progress + '%' : 'avance sin dato'}</b>${i === keepIdx(x) ? ` <span class="pill p-ok">conservar · ${esc(keepWhy(x, z))}</span>` : ` <span class="pill p-gray">copia · ${esc(copyWhy(x, z))}</span>`}`).join('<br>');
  // Tareas archivadas por clase: Kira cuenta todas en "Tareas", pero la lista de la clase solo trae las activas
  async function loadArchived(r) {
    if (r.archDone || r.archLoading || !r.rows) return; r.archLoading = true;
    const rows = r.rows.filter(x => !x.archLoaded); let k = 0;
    const w = async () => { while (k < rows.length) { const x = rows[k++];
      if (!(x.tareas > 0)) { x.archN = 0; x.archLoaded = true; continue; }
      if (x.st === 'dominio' && x.domLoaded) { x.archN = (x.archCount || 0) + (x.domTasks || []).filter(z => z.archived).length; x.archLoaded = true; continue; }
      try { const t = await classTasks(x.classId); x.archN = Math.max(0, (x.tareas || 0) - t.length); } catch (e) { x.archN = null; x.archErr = e.message; }
      x.archLoaded = true; } };
    await runW(w);
    r.archLoading = false; r.archDone = true;
  }
  const archOf = r => (r.rows || []).reduce((a, x) => a + (x.archN || 0), 0);
  const archCell = x => !x.archLoaded ? (x.tareas > 0 ? '<span class="hint">…</span>' : '') : x.archN == null ? '<span class="hint" title="' + esc(x.archErr || '') + '">—</span>' : x.archN ? `<span class="pill p-gray">${x.archN}</span>` : '';
  // Carga las tareas (con fechas) de las clases de Dominio de un CE
  async function loadDominio(r) {
    const rows = r.rows.filter(x => x.st === 'dominio' && !x.domLoaded); let k = 0;
    const w = async () => { while (k < rows.length) { const x = rows[k++];
      try {
        const t = await classTasks(x.classId); const dom = t.filter(z => /dominio/i.test(z.title)); x.domTasks = dom.length ? dom : t; x.domTop = t.top;
        // Kira no devuelve aquí las tareas archivadas: son las que cuenta en "Tareas" pero no vienen en la lista
        x.archCount = Math.max(0, (x.tareas || 0) - t.length);
        // Vencimiento: si no vino en la lista, se lee el detalle de la tarea activa
        for (const z of x.domTasks.filter(z => !z.archived && !z.due && z.raw && z.raw.id)) {
          try { const det = await apiGet(`/kira-assignment/v2/${z.raw.id}/detail`, []); x.detailRaw = det;
            const ce = det && Array.isArray(det.classes) ? det.classes.find(c => c && [c.classId, c.id].includes(x.classId)) : null;
            const dd = { ...(det ? datesOf({ ...det, classes: undefined }) : {}), ...(ce ? Object.fromEntries(Object.entries(datesOf(ce)).filter(([, v]) => v)) : {}) };
            if (dd.due) z.due = dd.due; if (dd.avail && !z.avail) z.avail = dd.avail;
          } catch (e) {}
        }
      }
      catch (e) { x.domErr = e.message; x.domTasks = (x.items || []).filter(it => /dominio/i.test(it.title)); }
      x.domLoaded = true; } };
    await runW(w);
  }
  /* Estado de cada clase:
     ok       = tiene su curso (Lenguaje/Matemáticas Grado X) una vez
     dup      = tiene su curso 2 o más veces (duplicado real, como el aviso de Kira)
     pend     = NO tiene su curso (aunque tenga otras tareas) → se puede asignar
     nocurso  = no hay curso en el catálogo para ese grado/materia
     refuerzo / otra = no se tocan */
  // ¿El curso es de otra materia u otro grado que la clase? (ej. "Matemáticas Grado 2" en "3 A Clase Lenguaje")
  function courseMismatch(title, subject, grade) {
    const t = norm(title);
    if (/dominio/.test(t)) return '';
    const subj = /matem/.test(t) ? 'Matemáticas' : /lengua/.test(t) ? 'Lenguaje' : '';
    if (!subj) return '';
    if (subj !== subject) return 'otra materia';
    if (grade == null || /remedia/.test(t)) return ''; // Remediación usa contenido de grados anteriores a propósito
    const range = t.match(/grados?\s*(\d{1,2})\s*(?:-|a|al)\s*(\d{1,2})/);
    if (range) return grade >= +range[1] && grade <= +range[2] ? '' : 'otro grado';
    const one = t.match(/grado\s*(\d{1,2})\b/);
    if (one && +one[1] !== grade) return 'otro grado';
    return '';
  }
  function analyze(code, schools, classes, assigned, cat) {
    const rows = classes.map(c => {
      const r = {
        classId: c.classId, name: c.name, grade: gradeOf(c), subject: subjectOf(c), tareas: c.assignmentsCount ?? 0,
        students: c.studentsCount, section: c.section, block: c.scheduleBlock, refuerzo: isRefuerzo(c), teacher: c.primaryTeacherName || '',
        items: (assigned && assigned[c.classId]) || []
      };
      r.dom = domNum(c);
      if (r.dom != null) { r.subject = DOM_SUBJ[r.dom] || ('Dominio ' + r.dom); r.domTasks = r.items.filter(it => /dominio/i.test(it.title)); }
      const isMain = r.dom == null && !r.refuerzo && (r.subject === 'Lenguaje' || r.subject === 'Matemáticas');
      if (r.dom != null) r.st = 'dominio';
      else if (r.refuerzo) r.st = 'refuerzo';
      else if (!isMain) r.st = 'otra';
      else {
        r.target = r.grade == null ? null : `${r.subject} Grado ${r.grade}`;
        r.course = r.target && cat ? cat[norm(r.target)] : null;
        const same = r.items.filter(it => (r.course && it.rid === r.course.id) || (r.target && norm(it.title) === norm(r.target)));
        r.times = same.length;
        r.others = r.items.filter(it => !same.includes(it)).map(it => it.title);
        if (r.times >= 2) r.st = 'dup';
        else if (r.times === 1) r.st = 'ok';
        else if (!r.course) r.st = 'nocurso';
        else r.st = 'pend';
      }
      return r;
    }).sort((a, b) => (a.grade ?? 99) - (b.grade ?? 99) || a.subject.localeCompare(b.subject) || String(a.name).localeCompare(b.name));
    const main = rows.filter(r => ['ok', 'dup', 'pend', 'nocurso'].includes(r.st));
    for (const x of rows) {
      // Refuerzo / Remediación: el mismo curso 2 o más veces
      if (x.st === 'refuerzo') {
        const g = {}; for (const it of x.items) { const k = it.rid || norm(it.title); (g[k] ||= []).push(it); }
        const rep = Object.values(g).filter(a => a.length >= 2).sort((a, b) => b.length - a.length)[0];
        if (rep) { x.refDup = true; x.times = rep.length; x.target = rep[0].title; x.course = { id: rep[0].rid, title: rep[0].title }; }
      }
      // Cursos que no corresponden a la clase (otra materia u otro grado)
      if (x.dom == null && (x.subject === 'Lenguaje' || x.subject === 'Matemáticas')) {
        x.wrong = [];
        for (const it of x.items) { const w = courseMismatch(it.title, x.subject, x.grade); if (w) x.wrong.push({ title: it.title, why: w }); }
      }
    }
    const refDup = rows.filter(x => x.refDup), wrong = rows.filter(x => x.wrong && x.wrong.length);
    const pend = rows.filter(r => r.st === 'pend'), dup = rows.filter(r => r.st === 'dup'), ref = rows.filter(r => r.st === 'refuerzo');
    const nocurso = rows.filter(r => r.st === 'nocurso'), otherCourse = main.filter(r => r.others && r.others.length);
    const estado = !schools.length ? 'No encontrada' : !rows.length ? 'Sin clases' : pend.length ? 'Pendiente' : 'Completa';
    const grades = [...new Set(main.map(r => r.grade).filter(g => g != null))].sort((a, b) => a - b);
    const orgs = [...new Set(schools.map(s => String(s.parentOrgName || s.orgName || '').trim()).filter(Boolean))];
    // Una sola organización por CE: prioriza "El Salvador 1/2/3"; ignora la que es el nombre de la propia escuela
    const isNum = o => /^el salvador\s*\d+$/i.test(o);
    const isSelf = o => /^(centro|complejo|instituto|escuela|colegio|liceo|c\.?\s?e\.?\s)/i.test(o) || schools.some(s => String(s.name || '').trim().toLowerCase() === o.toLowerCase());
    const orgOne = orgs.find(isNum) || orgs.find(o => !isSelf(o)) || '';
    const dom = rows.filter(r => r.st === 'dominio');
    return { dom, refDup, wrong, code, name: schools[0]?.name || '', org: orgOne, nSchools: schools.length, schoolIds: schools.map(s => s.schoolId), estado, rows, pend, dup, ref, nocurso, otherCourse, grades };
  }

  // ---------- Interfaz (panel encima de Kira) ----------
  const host = document.createElement('div');
  host.id = 'kira-revisor-host';
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;';
  document.body.appendChild(host);
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
<style>
:host{--bg:#f6f5f2;--panel:#fff;--ink:#1d1b18;--muted:#6b675f;--line:#e3e0d8;--accent:#5b3fd0;--accent-ink:#fff;
 --ok:#1f7a4d;--ok-bg:#e3f4ea;--warn:#9a5b00;--warn-bg:#fdf0d9;--bad:#b3261e;--bad-bg:#fbe4e2;--info:#315f9e;--info-bg:#e3ecf8;--gray-bg:#efede8}
*{box-sizing:border-box}
.back{position:absolute;inset:0;background:rgba(20,18,25,.45)}
.win{position:absolute;inset:3vh 3vw;background:var(--bg);color:var(--ink);border-radius:14px;box-shadow:0 20px 60px rgba(0,0,0,.35);
 display:flex;flex-direction:column;font:14px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;overflow:hidden}
.top{display:flex;align-items:center;gap:10px;padding:14px 18px;border-bottom:1px solid var(--line);background:var(--panel)}
.top h1{font-size:17px;margin:0;flex:1}
.safe{font-size:12px;color:var(--ok);background:var(--ok-bg);padding:3px 10px;border-radius:999px}
.body{overflow:auto;padding:16px 18px 30px}
.card{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:14px;margin-bottom:14px}
.card h2{font-size:14px;margin:0 0 10px}
label.l{font-size:12.5px;color:var(--muted);display:block;margin-bottom:4px}
input[type=text],textarea,select{width:100%;padding:7px 9px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--ink);font:inherit}
textarea{min-height:80px;font-family:ui-monospace,Consolas,monospace;font-size:13px}
.row{display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end}.row>*{flex:1;min-width:150px}.row>.s{flex:0 0 auto;min-width:0}
button{font:inherit;padding:7px 13px;border-radius:8px;border:1px solid var(--line);background:var(--panel);color:var(--ink);cursor:pointer}
button.p{background:var(--accent);color:var(--accent-ink);border-color:var(--accent);font-weight:600}
button:disabled{opacity:.5;cursor:default}
.bcprog{border:1px solid var(--line);border-radius:10px;padding:10px 12px;margin:6px 0;background:var(--panel);font-size:13px}.bcprog .bar{height:8px;border-radius:6px;background:#ece9e1;overflow:hidden;margin:6px 0}.bcprog .bar i{display:block;height:100%;background:#5b3fd0;transition:width .4s}.bcspin{display:inline-block;width:12px;height:12px;border:2px solid #cfc8f5;border-top-color:#5b3fd0;border-radius:50%;animation:bcsp .8s linear infinite;vertical-align:-2px;margin-right:6px}@keyframes bcsp{to{transform:rotate(360deg)}}
.aywrap{overflow:auto;max-height:62vh;margin-top:8px;border:1px solid var(--line);border-radius:10px}button.bcall{background:var(--panel);color:#5b3fd0;border:1px solid #5b3fd0;font-weight:600}button.bcall.bcoff{color:#b3261e;border-color:#b3261e}#bctable{width:100%;border-collapse:collapse;font-size:13px}#bctable th,#bctable td{padding:6px 10px;border-bottom:1px solid var(--line)}#bctable thead th{position:sticky;top:0;background:var(--panel);z-index:1;text-align:left;white-space:nowrap}#bctable thead tr.bcf th{top:31px;padding-top:0}#bctable .n{text-align:right;width:1%;white-space:nowrap}#bctable .w1{width:1%;white-space:nowrap}#bctable .bcf input{width:100%;box-sizing:border-box;min-width:60px;font:inherit;font-size:12px;font-weight:400;padding:4px 6px;border:1px solid var(--line);border-radius:6px;background:var(--panel);color:inherit}#bctable tbody tr:hover{background:var(--gray-bg)}#aytable,#rftable{width:100%;border-collapse:collapse;font-size:13px}#aytable th,#aytable td,#rftable th,#rftable td{padding:6px 10px}#rftable thead th{position:sticky;top:0;background:var(--panel);z-index:1;text-align:left;white-space:nowrap;border-bottom:1px solid var(--line)}#rftable .n{text-align:right;width:1%}#rftable .w1{width:1%;white-space:nowrap}#aytable thead th{position:sticky;top:0;background:var(--panel);z-index:1;text-align:left;white-space:nowrap}#aytable thead tr.ayf th{top:31px;padding-top:0;border-bottom:1px solid var(--line)}#aytable .n{text-align:right;width:1%;white-space:nowrap}#aytable .w1{width:1%;white-space:nowrap}#aytable .ayf input{width:100%;box-sizing:border-box;min-width:60px;font:inherit;font-size:12px;font-weight:400;padding:4px 6px;border:1px solid var(--line);border-radius:6px;background:var(--panel);color:inherit}#aytable tbody tr:hover{background:var(--gray-bg)}.simback{position:fixed;inset:0;z-index:30;background:rgba(20,18,25,.5);display:flex;align-items:center;justify-content:center;padding:16px}.simbox{background:var(--panel);border-radius:12px;max-width:900px;width:100%;max-height:88%;display:flex;flex-direction:column}.simalert{background:var(--info-bg,#e3ecf8);color:var(--info,#315f9e);padding:8px 10px;border-radius:8px;font-size:13px;margin-bottom:10px}.arf.on{background:var(--accent);color:#fff;border-color:var(--accent)}.vtf.on{background:var(--accent);color:#fff;border-color:var(--accent)}
.tabs{display:none!important}
.gnav{display:flex;flex-wrap:wrap;gap:6px;align-items:center;border-bottom:1px solid var(--line);padding-bottom:10px;margin-bottom:8px}.gwrap{position:relative}
button.ggrp{border:1px solid transparent;background:none;border-radius:8px;padding:8px 14px;font-weight:600;color:var(--ink);display:inline-flex;gap:6px;align-items:center}button.ggrp:hover{background:var(--gray-bg)}button.ggrp.on{background:#efeafc;color:var(--accent)}button.ggrp.act{color:var(--bad);border-color:#f1c9c5;background:#fdf3f2}button.ggrp.act.on{background:#fbe4e2}
.gdd{position:absolute;top:calc(100% + 6px);left:0;z-index:40;min-width:240px;background:var(--panel);border:1px solid var(--line);border-radius:10px;box-shadow:0 12px 30px rgba(0,0,0,.15);padding:6px}.gdd button{display:block;width:100%;text-align:left;border:0;background:none;border-radius:6px;padding:8px 10px;font-weight:400;color:var(--ink)}.gdd button:hover{background:var(--gray-bg)}.gdd button.on{background:#efeafc;color:var(--accent);font-weight:600}
.gcrumb{font-size:12px;color:var(--muted);margin:0 0 10px}.gcrumb b{color:var(--ink)}
.tabs button{border:0;border-bottom:2px solid transparent;border-radius:0;background:none;color:var(--muted)}
.tabs button.on{color:var(--ink);border-bottom-color:var(--accent);font-weight:600}
.hint{font-size:12.5px;color:var(--muted);margin-top:6px}
.msg{font-size:13px;margin-top:6px}.ok{color:var(--ok)}.bad{color:var(--bad)}.msg.warn{color:var(--warn)}
.mono{font-family:ui-monospace,Consolas,monospace;font-size:12.5px}
span.mono{background:var(--gray-bg);padding:1px 5px;border-radius:4px}
.pill{display:inline-block;padding:1px 8px;border-radius:999px;font-size:12px;font-weight:600;white-space:nowrap}
.p-ok{background:var(--ok-bg);color:var(--ok)}.p-warn{background:var(--warn-bg);color:var(--warn)}.p-bad{background:var(--bad-bg);color:var(--bad)}
.p-info{background:var(--info-bg);color:var(--info)}.p-gray{background:var(--gray-bg);color:var(--muted)}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px;margin-bottom:12px}
.stat{border:1px solid var(--line);border-radius:10px;padding:8px 10px}.stat b{display:block;font-size:20px}.stat span{font-size:12px;color:var(--muted)}
table{width:100%;border-collapse:collapse;font-size:13px}th,td{text-align:left;padding:6px 8px;border-bottom:1px solid var(--line);vertical-align:top}
th{font-size:12px;color:var(--muted)}tr.sch{cursor:pointer}tr.sch:hover td{background:var(--gray-bg)}thead th{position:sticky;top:0;z-index:3;background:var(--panel);box-shadow:inset 0 -1px 0 var(--line)}table.dt thead th{top:var(--hh,34px);z-index:2;background:var(--bg)}tr.det>td{background:var(--bg);padding-left:26px}table.dt{table-layout:fixed;min-width:1200px}table.dt td{overflow-wrap:break-word}table.dt th{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}table.dt button{white-space:nowrap}table.dt .pill{white-space:normal}
.list{max-height:220px;overflow:auto;border:1px solid var(--line);border-radius:8px;margin-top:8px}
.list label{display:flex;gap:8px;padding:5px 9px;border-bottom:1px solid var(--line);font-size:13px}
.bar{height:5px;background:var(--gray-bg);border-radius:4px;overflow:hidden;margin-top:8px}.bar i{display:block;height:100%;width:0;background:var(--accent)}
.hidden{display:none}
button.warn{background:#b3261e;color:#fff;border-color:#b3261e;font-weight:600}
.dlgback{position:absolute;inset:0;z-index:10;background:rgba(20,18,25,.5);display:flex;align-items:center;justify-content:center;padding:16px}
.dlg{background:var(--panel);border-radius:12px;max-width:720px;width:100%;max-height:88%;display:flex;flex-direction:column;box-shadow:0 20px 50px rgba(0,0,0,.35)}
.dlg h3{margin:0;padding:14px 16px;border-bottom:1px solid var(--line);font-size:16px}
.dlg .c{padding:14px 16px;overflow:auto}
.dlg .f{padding:12px 16px;border-top:1px solid var(--line);display:flex;gap:8px;justify-content:flex-end;align-items:center}
.dlgback.hidden{display:none}
#slowbar.hidden{display:none!important}
.alert{background:var(--warn-bg);color:var(--warn);padding:8px 10px;border-radius:8px;font-size:13px;margin-bottom:10px}
</style>
<div class="back"></div>
<div class="win">
  <div class="top"><h1>Revisor Kira Contenido <span style="font-size:12px;color:var(--muted);font-weight:500">versión 1.28.19</span></h1><span class="safe">Revisar es solo lectura · Asignar pide confirmación</span><span id="kstat" class="pill p-gray" title="Tiempo promedio de respuesta de Kira">Kira: midiendo…</span><label style="font-size:12px;display:inline-flex;align-items:center;gap:4px" title="Si un código existe en varias organizaciones, usar solo esta">Organización <select id="orgsel" style="font-size:12px;max-width:170px"><option value="">Todas</option></select></label><label style="font-size:12px;display:inline-flex;align-items:center;gap:3px" title="No usar escuelas que no tienen código y solo lo llevan en el nombre"><input type="checkbox" id="orgcode"> Solo con código</label><button id="orgbtn" class="hidden" title="Códigos que aparecen en varias escuelas u organizaciones">CE en varias organizaciones (0)</button><button id="clear" title="Borra el texto escrito en los campos de códigos y nombres">Limpiar</button><button id="refresh" title="Detiene consultas trabadas y vuelve a cargar el revisor con datos nuevos de Kira, sin cerrarlo">Refrescar</button><button id="close">Cerrar</button></div>
  <div id="slowbar" class="hidden" style="background:#fdf0d9;color:#9a5b00;border-bottom:1px solid #f0d9a8;padding:9px 18px;font-size:13.5px;display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline"><b style="white-space:nowrap">⚠ Kira está lento.</b><span>Puede que estemos presentando retraso en Revisor Kira Contenido.</span><span id="slowinfo" class="hint" style="margin:0;flex-basis:100%"></span></div>
  <div class="dlgback hidden" id="orgdlg"><div class="dlg" style="max-width:min(1100px,96vw);width:100%"><h3>Códigos que aparecen en varias escuelas</h3><div class="c" id="orgdlgC" style="max-height:65vh;overflow:auto"></div><div class="f"><button id="orgdlgX" class="p">Cerrar</button></div></div></div>
  <div class="dlgback hidden" id="dlg"><div class="dlg"><h3 id="dlgT">Confirmar asignación</h3><div class="c" id="dlgC"></div><div class="f" id="dlgF"></div></div></div>
  <div class="body">
    <div class="card">
      <h2>Centros escolares a revisar</h2>
      <div class="tabs"><button data-tab="paste" class="on">Pegar códigos</button><button data-tab="name">Buscar por nombre</button><button data-tab="sheet">Desde la hoja de Google</button><button data-tab="acc">Acceso por fechas</button><button data-tab="dup">Escuelas duplicadas</button><button data-tab="rol">Roles de docentes</button><button data-tab="gen">Datos generales</button><button data-tab="grp">Clases por grupo</button><button data-tab="avc">Avance de clases</button><button data-tab="carga">Corregir carga (CSV)</button><button data-tab="ves">Validar escuelas</button><button data-tab="vca">Validar carga</button><button data-tab="cmat">Clases por materia</button><button data-tab="estm">Estudiantes por materia</button><button data-tab="vt">Validar turnos</button><button data-tab="arc">Archivar clases</button><button data-tab="gce">Grados por CE</button><button data-tab="ay">Clases por año escolar</button><button data-tab="rf">Asignar Refuerzo (aulas)</button><button data-tab="bc">Buscar clases</button></div>
      <div class="gnav" id="gnav"></div><div class="gcrumb" id="gcrumb"></div>
      <div id="t-paste"><label class="l">Códigos CE (separados por espacio, coma o salto de línea)</label><textarea id="codes" placeholder="70058, 64013&#10;— o, para asignar por clase, una clase por línea: —&#10;10050-2 - - A Matutino Regular Ciencias-F1"></textarea><p class="hint" style="margin:4px 0 0">Solo códigos = revisión normal. Líneas <span class="mono">código-ClassName-sufijo</span> (ej. <span class="mono">10050-2 - - A Matutino Regular Ciencias-F1</span>) = <b>asignar por clase</b>: revisa qué curso le toca a cada clase y lo asigna en Kira después de confirmar.</p>
        <div class="row" style="margin-top:6px;align-items:center;gap:10px"><input id="simsheet" type="hidden" value="https://docs.google.com/spreadsheets/d/1VC4cvPUl-1p2Md_0QupkLVKHg3aRoSZ6B2ZteeQ4vRc/edit?gid=0#gid=0">
          <div class="s hidden"><label style="font-size:13px"><input type="checkbox" id="simf1show"> Mostrar Ciencias de Fase 1 / Multigrado</label></div></div></div>
      <div id="t-name" class="hidden">
        <div class="row">
          <div><label class="l">Nombres de escuelas, uno por línea (no importan comillas, tildes ni mayúsculas)</label><textarea id="nq" placeholder='COMPLEJO EDUCATIVO " JOHN F. KENNEDY "&#10;CENTRO ESCOLAR CANTÓN LAS VENTAS&#10;ilobasco'></textarea></div>
          <div class="s"><button id="nsearch">Buscar todos</button></div>
        </div>
        <div id="nmsg" class="msg"></div><div id="nlist" class="list hidden"></div>
        <div class="row hidden" id="nadd" style="margin-top:8px"><div class="s"><button id="naddbtn" class="p">Agregar seleccionadas a la lista de códigos</button></div></div>
        <p class="hint">Revisa el código antes de agregar: hay escuelas con el mismo nombre o nombres muy parecidos.</p>
      </div>
      <div id="t-sheet" class="hidden">
        <div class="row">
          <div><label class="l">ID de la hoja</label><input id="sid" type="text" value="${SHEET_ID}"></div>
          <div class="s" style="width:130px"><label class="l">Pestaña</label><select id="stab"><option>DIA 1</option><option selected>DIA 2</option><option value="*">Ambas</option></select></div>
          <div class="s" style="width:140px"><label class="l">Encargado</label><input id="who" type="text" value="Gerardo"></div>
          <div class="s"><button id="load">Cargar hoja</button></div>
        </div>
        <label style="display:flex;gap:6px;align-items:center;margin-top:8px;font-size:13px"><input type="checkbox" id="incl"> Incluir también los que ya están en "Asignado"</label>
        <div id="smsg" class="msg"></div><div id="slist" class="list hidden"></div>
      </div>
      <div id="t-grp" class="hidden">
        <p class="hint" style="margin-top:0">Muestra el grupo y bloque de cada escuela (según la hoja Datos escalada) y cuenta sus clases en Kira; al final suma las clases por grupo. Funciona con cualquier grupo: si pegas <span class="mono">10005 G7</span>, usa ese grupo. Solo lectura.</p>
        <label class="l">Códigos CE (separados por espacio, coma o salto de línea; opcional: el grupo al lado, ej. <span class="mono">10005 G3</span>)</label>
        <textarea id="grpcodes" placeholder="10001, 10002, 10011"></textarea>
        <div class="row" style="margin-top:8px;align-items:flex-end">
          <div class="s"><label class="l">Actualizar grupos con un CSV (opcional: columnas Código_CE, Grupo y Bloque)</label><input id="grpfile" type="file" accept=".csv,text/csv"></div>
          <div class="s"><button id="grpgo" class="p">Contar clases por grupo</button></div>
          <div class="s"><button id="grpdl" class="hidden">Por grupo (CSV)</button></div>
          <div class="s"><button id="grpdl2" class="hidden">Por escuela (CSV)</button></div>
        </div>
        <div id="grpmsg" class="msg"></div>
        <div id="grpview" style="margin-top:10px"></div>
      </div>
      <div id="t-avc" class="hidden">
        <p class="hint" style="margin-top:0">Busca en cada sección de <b>Clase</b> (sin Refuerzo ni Remediación) de Lenguaje y Matemática la última clase «Día N» asignada y la última finalizada. Una escuela cumple la meta si <b>todas</b> sus secciones la alcanzan; en «ambas» deben cumplir Lenguaje y Matemática. Solo lectura.</p>
        <label class="l">Códigos CE (opcional: grupo o bloque al lado, ej. <span class="mono">10005 B1</span> o <span class="mono">10005 G3</span>)</label>
        <textarea id="avccodes" placeholder="10001, 10002, 10011"></textarea>
        <div class="row" style="margin-top:8px;align-items:flex-end">
          <div class="s"><label class="l">Metas (clase N; <span class="mono">&gt;155</span> = más de 155)</label><input id="avcmeta" value="160, >155" style="width:130px"></div>
          <div class="s"><label class="l">Clase finalizada si la completó</label><select id="avccrit"><option value="1">al menos 1 alumno (como Kira)</option><option value="50">la mayoría (más del 50 %)</option><option value="100">todos los alumnos</option></select></div>
          <div class="s"><label class="l">Rango opcional (desde-hasta)</label><input id="avcrango" placeholder="56-115" style="width:100px"></div>
          <div class="s"><label class="l">Agrupar por</label><select id="avcby"><option value="g">Grupo (G3, G4…)</option><option value="b">Bloque (B1, B2…)</option></select></div>
          <div class="s"><button id="avcgo" class="p">Revisar avance</button></div><div class="s"><button id="avcretry" class="hidden" title="Repite la búsqueda: lo que ya se leyó bien no se vuelve a pedir a Kira">Reintentar las que fallaron</button></div>
        </div>
        <div class="row" style="margin-top:8px">
          <div class="s"><button id="avcdl1" class="hidden">Por grupo (CSV)</button></div>
          <div class="s"><button id="avcdl2" class="hidden">Por escuela (CSV)</button></div>
          <div class="s"><button id="avcdl3" class="hidden">Por sección (CSV)</button></div>
          <div class="s"><button id="avcdl4" class="hidden">Clases por curso (CSV)</button></div>
          <div class="s"><button id="avcdiag" class="hidden">Copiar diagnóstico</button></div>
        </div>
        <div id="avcmsg" class="msg"></div>
        <div id="avcview" style="margin-top:10px"></div>
      </div>
      <div id="t-carga" class="hidden">
        <label class="l">Archivo de carga (el mismo CSV que subes en Kira → Importar usuarios desde CSV)</label>
        <div class="row" style="align-items:flex-end"><div><input id="cfile" type="file" accept=".csv,text/csv"></div>
          <div class="s" style="width:auto"><label class="l">Informe de errores de Kira (opcional)</label><input id="cerr" type="file" accept=".csv,text/csv"></div>
          <div class="s"><button id="crun" class="p">Revisar y corregir</button></div></div>
        <div id="cmsg" class="msg"></div><div class="bar hidden" id="cbar"><i></i></div><div id="cout"></div>
        <p class="hint">Solo lectura: compara cada fila con las clases que existen en Kira y arma un archivo nuevo. No sube nada a Kira.</p>
      </div>
      <div id="t-ves" class="hidden">
        <p class="hint" style="margin-top:0">Pega los códigos CE que subiste: dice si cada escuela existe en Kira, el día en que se creó, en qué organización quedó y si es la que corresponde. Solo lectura.</p>
        <label class="l">Códigos CE (separados por espacio, coma o salto de línea)</label>
        <textarea id="vescodes" placeholder="10869, 12139, 62034"></textarea>
        <div class="row" style="margin-top:8px;align-items:flex-end">
          <div class="s"><label class="l">Organización que corresponde</label><input id="vesorg" value="El Salvador 1" style="width:200px"></div>
          <div class="s"><button id="vesgo" class="p">Validar escuelas</button></div>
          <div class="s"><button id="vesdl" class="hidden">Descargar (CSV)</button></div>
        </div>
        <div id="vesmsg" class="msg"></div>
        <div id="vesview" style="margin-top:10px"></div>
      </div>
      <div id="t-vca" class="hidden">
        <p class="hint" style="margin-top:0">Revisa si lo que subiste a Kira quedó bien: cada persona en su clase, con su rol, la fecha en que se agregó y los duplicados. Usa <b>una</b> de las dos formas. Solo lectura.</p>
        <div class="row" style="align-items:flex-start;gap:18px">
          <div style="flex:1;min-width:260px"><label class="l"><b>Forma 1:</b> archivo de la carga (CSV con CODIGO_CE, EMAIL y ClassName)</label><input id="vcafile" type="file" accept=".csv,text/csv"><p class="hint">Revisa fila por fila. Es la forma más exacta.</p></div>
          <div style="flex:1;min-width:260px"><label class="l"><b>Forma 2:</b> pegar códigos (cada código repetido tantas veces como clases del co-docente)</label><textarea id="vcacodes" placeholder="10001&#10;10001&#10;10002"></textarea>
            <label class="l" style="margin-top:6px">Correo del co-docente</label><input id="vcapat" value="{codigo}@clases.edu.sv" style="width:240px"></div>
        </div>
        <div class="row" style="margin-top:6px"><div class="s"><label class="l">Materia a revisar (opcional; ej. Ciencias)</label><input id="vcaasig" value="Ciencias" style="width:160px"></div>
        </div>
        <div class="row" style="margin-top:8px"><div class="s"><button id="vcago" class="p">Validar carga</button></div><div class="s"><button id="vcaretry" class="hidden" title="Repite la búsqueda: lo que ya se leyó bien no se vuelve a pedir a Kira">Reintentar las que fallaron</button></div>
          <div class="s"><button id="vcadl1" class="hidden">Detalle (CSV)</button></div><div class="s"><button id="vcadl2" class="hidden">Por escuela (CSV)</button></div><div class="s"><button id="vcadl3" class="hidden">Faltantes para volver a subir (CSV)</button></div></div>
        <div id="vcamsg" class="msg"></div>
        <div id="vcaview" style="margin-top:10px"></div>
      </div>
      <div id="t-cmat" class="hidden">
        <p class="hint" style="margin-top:0">Pega códigos de escuela (pueden venir repetidos): muestra cuántas clases tiene cada escuela en Kira de Lenguaje, Matemática y Ciencias, y al hacer clic, la lista de clases como en Kira → Clases. Solo lectura.</p>
        <label class="l">Códigos CE</label><textarea id="cmcodes" placeholder="10001&#10;10002"></textarea>
        <div class="row" style="margin-top:8px;align-items:center"><div class="s"><label style="font-size:13px"><input type="checkbox" id="cmreg" checked> Contar por materia solo las clases regulares (sin Refuerzo ni Remediación)</label></div>
          <div class="s"><button id="cmgo" class="p">Ver clases</button></div><div class="s"><button id="cmretry" class="hidden" title="Repite la búsqueda: lo que ya se leyó bien no se vuelve a pedir a Kira">Reintentar las que fallaron</button></div><div class="s"><button id="cmdl1" class="hidden">Por escuela (CSV)</button></div><div class="s"><button id="cmdl2" class="hidden">Todas las clases (CSV)</button></div></div>
        <div id="cmmsg" class="msg"></div>
        <div id="cmview" style="margin-top:10px"></div>
      </div>
      <div id="t-estm" class="hidden">
        <p class="hint" style="margin-top:0">Pega códigos de escuela (pueden venir repetidos): cuenta los estudiantes inscritos en las clases de Lenguaje, Matemática y Ciencias de cada escuela, los invitados sin activar y las clases vacías. Abre cada clase, así que tarda más que «Clases por materia». Solo lectura.</p>
        <label class="l">Códigos CE</label><textarea id="emcodes" placeholder="10001&#10;10002"></textarea>
        <div class="row" style="margin-top:8px;align-items:center"><div class="s"><label style="font-size:13px"><input type="checkbox" id="emreg" checked> Contar por materia solo las clases regulares (sin Refuerzo ni Remediación)</label></div>
          <div class="s"><button id="emgo" class="p">Ver estudiantes</button></div><div class="s"><button id="emretry" class="hidden" title="Repite la búsqueda: lo que ya se leyó bien no se vuelve a pedir a Kira">Reintentar las que fallaron</button></div><div class="s"><button id="emdl1" class="hidden">Por escuela (CSV)</button></div><div class="s"><button id="emdl2" class="hidden">Por clase (CSV)</button></div><div class="s"><button id="emdl3" class="hidden">Lista de estudiantes (CSV)</button></div></div>
        <div id="emmsg" class="msg"></div>
        <div id="emview" style="margin-top:10px"></div>
      </div>
      <div id="t-vt" class="hidden">
        <p class="hint" style="margin-top:0">Compara el TURNO de tu carga con el turno del <b>nombre</b> de la clase y su <b>Bloque de programación</b> en Kira (clases «Regular» y «Clase»). Usa «Grado 2027» si el archivo lo trae. Revisar es solo lectura; «Aplicar cambios en Kira» modifica el nombre y el bloque y pide confirmación.</p>
        <div class="row" style="align-items:flex-start;gap:18px">
          <div style="flex:1;min-width:260px"><label class="l"><b>Forma 1:</b> archivo de la carga (CSV con CODIGO_CE, grado, SECCION, TURNO y ASIGNATURA)</label><input id="vtfile" type="file" accept=".csv,text/csv"><p class="hint">Compara con el turno de tu carga.</p></div>
          <div style="flex:1;min-width:260px"><label class="l"><b>Forma 2:</b> códigos de escuela (solos o junto con el archivo)</label><textarea id="vtcodes" placeholder="10021&#10;10013"></textarea><p class="hint"><b>Con archivo:</b> si además subes la carga (Forma 1), solo se revisan estos códigos y se comparan con el turno de la carga (recomendado). <b>Sin archivo:</b> revisa que el nombre coincida con el bloque y que todas las materias de una sección tengan el mismo turno.</p></div></div>
        <div class="row" style="margin-top:8px;align-items:center"><div class="s"><label style="font-size:13px;margin-right:14px"><input type="checkbox" id="vtsci" checked> Incluir <b>Ciencias</b> (con archivo: usa el turno de Lenguaje y Matemática de la misma sección)</label><label style="font-size:13px"><input type="checkbox" id="vtall"> Revisar también, en todas las clases de esas escuelas, que el nombre coincida con el bloque</label></div>
          <div class="s"><button id="vtgo" class="p">Validar turnos</button></div><div class="s"><button id="vtdl" class="hidden">Descargar (CSV)</button></div></div>
        <div id="vtmsg" class="msg"></div>
        <div id="vtview" style="margin-top:10px"></div>
      </div>
      <div id="t-bc" class="hidden">
        <p class="hint" style="margin-top:0">Busca clases como en la página «Clases» de Kira (de la organización que tienes abierta). La búsqueda la hace Kira (ej. «regular», «11 GENERAL», un código o nombre); puedes limitar por estado y por códigos de escuela. Los «Filtrar…» de cada columna buscan en <b>todo</b> el resultado (la primera vez cargan todas sus clases por lotes) y también se aplican al CSV. Solo lectura.</p>
        <div class="row" style="align-items:flex-end;gap:10px">
          <div class="s" style="flex:2;min-width:260px"><label class="l">Buscar</label><input id="bcq" placeholder="ej. regular · 11 GENERAL · Ciencias" style="width:100%;box-sizing:border-box;padding:8px 12px;border:1px solid var(--line);border-radius:20px;font:inherit;background:var(--panel);color:inherit"></div>
          <div class="s"><label class="l">Estado</label><select id="bcst" style="padding:6px 10px;border:1px solid var(--line);border-radius:8px;background:var(--panel);color:inherit"><option value="ACTIVE">Activo</option><option value="ARCHIVED">Archivado</option><option value="ALL">Todos</option></select></div>
          <div class="s" style="flex:1;min-width:200px"><label class="l">Códigos de escuela (opcional)</label><input id="bccodes" placeholder="12524, 10096" style="width:100%;box-sizing:border-box;padding:8px 12px;border:1px solid var(--line);border-radius:20px;font:inherit;background:var(--panel);color:inherit"></div>
          <div class="s"><button id="bcgo" class="p">Buscar</button></div><div class="s"><button id="bcall" class="bcall"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-3px;margin-right:6px"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>Cargar todas las clases</button></div></div>
        <div style="margin-top:8px"><label style="font-size:13px;display:inline-flex;gap:6px;align-items:center"><input type="checkbox" id="bcasg"> <b>Incluir contenido asignado</b> <span class="hint" style="margin:0">(más lento: consulta en Kira los cursos de cada clase)</span></label>
          <label style="font-size:13px;display:inline-flex;gap:6px;align-items:center;margin-left:18px"><input type="checkbox" id="bccompl"> <b>Completar faltantes</b> <span class="hint" style="margin:0">(muy lento: si faltan clases respecto al total de Kira, recorre todas para buscarlas)</span></label></div>
        <div id="bcmsg" class="msg"></div>
        <div id="bcprog" class="bcprog hidden"></div>
        <div id="bcview" class="hidden" style="margin-top:8px">
          <div class="row" style="align-items:center;justify-content:space-between"><div class="s"><span id="bcpag" class="hint"></span></div>
            <div class="s"><button id="bcprev">‹</button> <button id="bcnext">›</button> <button id="bcdl" class="p">Exportar CSV</button> <button id="bcstop" class="hidden">Detener</button></div></div>
          <div class="aywrap"><table id="bctable" data-nocf="1"><thead><tr><th>Clase</th><th>Estado</th><th>Escuela</th><th>Organización</th><th>Código de escuela</th><th>Nivel de grado</th><th>Track</th><th>Subtrack</th><th>Asignatura</th><th>Sección</th><th>Turno (bloque)</th><th>Maestros</th><th class="n">Estudiantes</th><th style="min-width:220px">Contenido asignado</th><th class="n">Cursos</th><th>Tipo de clase</th><th class="n">Año escolar</th><th>Fases</th></tr><tr class="bcf"><th><input placeholder="Filtrar…"></th><th><input placeholder="Filtrar…"></th><th><input placeholder="Filtrar…"></th><th><input placeholder="Filtrar…"></th><th><input placeholder="Filtrar…"></th><th><input placeholder="Filtrar…"></th><th><input placeholder="Filtrar…"></th><th><input placeholder="Filtrar…"></th><th><input placeholder="Filtrar…"></th><th><input placeholder="Filtrar…"></th><th><input placeholder="Filtrar…"></th><th><input placeholder="Filtrar…"></th><th><input placeholder="Filtrar…"></th><th><input placeholder="Filtrar…"></th><th><input placeholder="Filtrar…"></th><th><input placeholder="Filtrar…"></th><th><input placeholder="Filtrar…"></th><th><input placeholder="Filtrar…"></th></tr></thead><tbody id="bcbody"></tbody></table></div>
        </div>
      </div>
      <div id="t-rf" class="hidden">
        <p class="hint" style="margin-top:0">Trae todas las sedes de la organización que tienes abierta en Kira (ej. <b>El Salvador Demo</b>) y sus aulas <b>«0-----AULA…»</b>. Eliges el <b>grado</b> del contenido y si es Refuerzo Lenguaje, Matemáticas o ambos; marcas las aulas y se asigna con confirmación. Si un aula ya tiene un Refuerzo de Lenguaje o de Matemáticas (de cualquier grado), no se le asigna otro de esa materia.</p>
        <div class="row"><div class="s"><button id="rfgo" class="p">Cargar sedes y aulas</button></div></div>
        <div id="rfmsg" class="msg"></div>
        <div id="rfview" style="margin-top:10px"></div>
      </div>
      <div id="t-ay" class="hidden">
        <p class="hint" style="margin-top:0">Cuenta las clases de cada CE por <b>año escolar</b> (el dato «año escolar» que guarda Kira en cada clase, el mismo que usa Pregunta Kira), activas y archivadas. Si un código está en varias organizaciones sale una fila por cada una. Solo lectura.</p>
        <div class="row" style="align-items:flex-start;gap:18px"><div style="flex:1;min-width:260px"><label class="l">Documento (CSV con CODIGO_CE)</label><input id="ayfile" type="file" accept=".csv,text/csv"></div>
          <div style="flex:1;min-width:260px"><label class="l">o códigos de escuela</label><textarea id="aycodes" placeholder="11543&#10;10052"></textarea></div></div>
        <div class="row" style="margin-top:8px"><div class="s"><button id="aygo" class="p">Contar clases</button></div><div class="s"><button id="aydl" class="hidden">Descargar (CSV)</button></div></div>
        <div id="aymsg" class="msg"></div>
        <div id="ayview" style="margin-top:10px"></div>
      </div>
      <div id="t-gce" class="hidden">
        <p class="hint" style="margin-top:0">Sube un documento con la columna CODIGO_CE (o pega códigos) y te muestra los grados que tiene cada CE en Kira (clases activas «Regular» y «Clase», como el filtro «Nivel de grado»), desde qué grado inicia y hasta cuál termina. Si un código está en varias organizaciones se revisan todas. Solo lectura.</p>
        <div class="row" style="align-items:flex-start;gap:18px"><div style="flex:1;min-width:260px"><label class="l">Documento (CSV)</label><input id="gcfile" type="file" accept=".csv,text/csv"></div>
          <div style="flex:1;min-width:260px"><label class="l">o códigos de escuela</label><textarea id="gccodes" placeholder="10096&#10;12942"></textarea></div></div>
        <div class="row" style="margin-top:8px"><div class="s"><button id="gcgo" class="p">Ver grados</button></div><div class="s"><button id="gcdl" class="hidden">Descargar (CSV)</button></div></div>
        <div id="gcmsg" class="msg"></div>
        <div id="gcview" style="margin-top:10px"></div>
      </div>
      <div id="t-arc" class="hidden">
        <p class="hint" style="margin-top:0">Sube el archivo de secciones (CODIGO_CE, GRADO_2027, TRACK, SUBTRACK, SECCION, TURNO, TIPO), marca los <b>grados</b> y busca en Kira todas las materias de esas secciones, activas y archivadas. Sugerencia: si la escuela solo tiene clases «Clase» hasta <b>6°</b> (ej. «6 - - A Matutino Clase Lenguaje»), sus clases <b>«Regular» de 7°</b> se archivan; si tiene «Clase» de 7° o más y la «Regular» de 7° está archivada, se desarchiva. Tú decides qué marcar. Buscar es solo lectura; «Archivar» y «Desarchivar» modifican Kira y piden confirmación.</p>
        <label class="l">Archivo de secciones (CSV)</label><input id="arfile" type="file" accept=".csv,text/csv">
        <label class="l" style="margin-top:10px">Documento de escuelas (CSV con «Código de Escuela», Bloque y Fase, ej. «Copia escuelas 2,066»). Solo, busca esas escuelas en Kira; junto con el archivo de secciones, limita la búsqueda a esas escuelas.</label><div class="row" style="align-items:center;gap:8px"><input id="arfile2" type="file" accept=".csv,text/csv"><button id="ardoc2x" class="hidden" style="flex:0 0 auto;width:auto" title="Quitar el documento de escuelas">Quitar</button></div><p id="ardoc2i" class="hint" style="margin:4px 0 0"></p>
        <label style="font-size:13px;display:inline-flex;gap:6px;align-items:center;margin-top:6px"><input type="checkbox" id="arsci"> <b>Solo Ciencias</b> — con el documento de escuelas, trae todas las clases de Ciencias («Regular» y «Clase») para archivarlas</label>
        <div id="argrades" style="margin-top:8px;display:flex;flex-wrap:wrap;align-items:center;gap:4px"></div>
        <div style="margin-top:8px;display:flex;flex-wrap:wrap;align-items:center;gap:14px;font-size:13px"><b>Solo Ciencias en las secciones de (TIPO del archivo):</b>
          <label style="display:inline-flex;gap:6px;align-items:center"><input type="checkbox" id="arrrRef"> Refuerzo</label>
          <label style="display:inline-flex;gap:6px;align-items:center"><input type="checkbox" id="arrrRem"> Remediación</label></div>
        <div class="row" style="margin-top:8px"><div class="s"><button id="argo" class="p">Buscar en Kira</button></div><div class="s"><button id="ardl" class="hidden">Descargar (CSV)</button></div></div>
        <div id="armsg" class="msg"></div>
        <div id="arview" style="margin-top:10px"></div>
      </div>
      <div id="t-gen" class="hidden">
        <p class="hint" style="margin-top:0">Saca de Kira la lista de estudiantes de cada escuela con su grado y sección, en el formato: grupo_bloque, code, school_name, grade, section, email, nombre_estudiante, Tipo. Solo lectura.</p>
        <label class="l">Códigos CE (uno por línea). Si quieres el bloque, ponlo al lado del código: <span class="mono">10005 B9</span></label>
        <textarea id="gencodes" placeholder="10005 B9&#10;10013 B9&#10;13002 B7"></textarea>
        <div class="row" style="margin-top:8px;align-items:center">
          <div class="s"><label style="display:flex;gap:6px;align-items:center;font-size:13px"><input type="checkbox" id="genteach"> Incluir docentes (Tipo: Docente)</label></div>
          <div class="s"><button id="gengo" class="p">Extraer datos generales</button></div>
          <div class="s"><button id="gendl" class="hidden">Descargar datos generales (CSV)</button></div>
          <div id="genmsg" class="msg" style="flex:1"></div>
        </div>
        <div id="genview" style="margin-top:10px"></div>
      </div>
      <div id="t-rol" class="hidden">
        <p class="hint" style="margin-top:0">Busca cada correo en Kira y muestra los roles que tiene asignados (Docente, Staff, Administrador, Estudiante) y en qué escuelas. Si hay un segundo correo, revisa los dos. Solo lectura: no cambia ningún rol.</p>
        <div class="row" style="align-items:flex-end">
          <div class="s"><label class="l">Archivo CSV (columnas: code, school_name, access_teacher_emails y, si lo tiene, correo 2)</label><input id="rolfile" type="file" accept=".csv,text/csv"></div>
          <div class="s"><button id="rolgo" class="p">Buscar roles en Kira</button></div><div class="s"><button id="rolfast" title="Lee primero las personas de la escuela de cada docente y solo busca en toda la organización a quienes tienen dos correos o no aparecen en su escuela">Modo rápido</button></div>
          <div class="s"><button id="roldl" class="hidden">Descargar roles (CSV)</button></div>
        </div>
        <label class="l" style="margin-top:8px">O pega correos (uno por línea; para dos correos del mismo docente, sepáralos con coma)</label><textarea id="rolpaste" placeholder="docente1@clases.edu.sv&#10;docente2@clases.edu.sv, docente2@edu.gob.sv"></textarea>
        <div id="rolmsg" class="msg"></div>
        <div id="rolview" style="margin-top:10px"></div>
      </div>
      <div id="t-dup" class="hidden">
        <p class="hint" style="margin-top:0">Busca en Kira las escuelas <b>sin código de infraestructura</b>, encuentra por nombre su escuela con código y compara estudiantes, docentes, acceso y cuentas que no son @clases. Solo lectura.</p>
        <div class="row" style="align-items:flex-end">
          <div class="s"><label class="l">Archivo de secciones (opcional, para % de tareas)</label><input id="dupfile" type="file" accept=".csv,text/csv"></div>
          <div class="s"><label style="display:flex;gap:6px;align-items:center;font-size:13px"><input type="checkbox" id="dupall"> Solo las que tienen clases o personas</label></div>
          <div class="s"><button id="dupgo" class="p">Buscar escuelas duplicadas</button></div>
          <div class="s"><button id="dupdl" class="hidden">Reporte (CSV)</button></div>
          <div class="s"><button id="dupdl2" class="hidden">Cuentas no @clases (CSV)</button></div>
        </div>
        <div id="dupmsg" class="msg"></div>
        <div id="dupview" style="margin-top:10px"></div>
      </div>
      <div id="t-acc" class="hidden">
        <label class="l">Códigos CE (separados por espacio, coma o salto de línea)</label><textarea id="acodes" placeholder="13002, 13005, 13006"></textarea>
        <div class="row" style="margin-top:8px;align-items:flex-end">
          <div class="s"><label class="l">Tipo</label><select id="accmode"><option value="daily" selected>Diario (entraron ese día, según Kira)</option></select></div>
          <div class="s" id="accdaybox"><label class="l">Día</label><input id="accday" type="date"></div>
          <div class="s hidden" id="accfrombox"><label class="l">Accedieron desde</label><input id="accfrom" type="date"></div>
          <div class="s hidden" id="acctobox"><label class="l">Hasta</label><input id="accto" type="date"></div>
          <div class="s"><button id="accgo" class="p">Ver acceso</button> <button id="accdl" class="hidden">Estudiantes (CSV)</button> <button id="accdlt" class="hidden">Docentes (CSV)</button></div>
          <div id="accmsg" class="msg" style="flex:1"></div>
        </div>
        <div id="accview" style="margin-top:10px"></div>
        <p class="hint"><b>Diario:</b> por cada escuela, cuántos estudiantes entraron ese día según Analítica de Kira, entre los estudiantes que han entrado a Kira. Columnas: Código, Escuela, Estudiantes, Estudiantes con Acceso y Porcentaje de Acceso (y lo mismo para docentes). El día de Kira va en hora UTC. Solo lectura.</p>
      </div>
      <div class="row" id="runrow" style="margin-top:12px"><div class="s"><button id="run" class="p">Revisar en Kira</button></div><div id="rmsg" class="msg" style="flex:1"></div></div>
      <div class="bar hidden" id="bar"><i></i></div>
    </div>
    <div class="card hidden" id="simres">
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px"><h2 style="flex:1;margin:0">Asignar por clase <span class="pill p-warn" style="font-size:11px">Asignar pide confirmación</span></h2><button id="simf1arch" class="hidden" style="color:#b3261e;border-color:#b3261e">Archivar Ciencias de Fase 1</button><button id="simgo" class="p">Asignar en Kira…</button><button id="simun" style="color:#b3261e;border-color:#b3261e" title="Quitar cursos ya asignados a estas clases (pide confirmación)">Desasignar en Kira…</button><button id="simlog" class="hidden">Registro (CSV)</button><button id="simcsv">Resultado (CSV)</button></div>
      <div class="stats" id="simstats"></div>
      <p id="simf1info" class="hint" style="margin:0 0 8px"></p>
      <div id="simofi" class="hint" style="margin:0 0 8px"></div>
      <div class="row" style="justify-content:space-between;align-items:center;margin:0 0 6px"><span id="simpag" class="hint" style="margin:0"></span><span id="simnav" class="hidden"><button id="simprev">‹</button> <button id="simnext">›</button></span></div>
      <div style="overflow:auto;max-height:65vh"><table data-nocf="1"><thead><tr><th>Código</th><th>Escuela</th><th>Organización</th><th>ClassName pegado</th><th>Tipo</th><th>Fase</th><th>Clase en Kira</th><th>Cursos que ya tiene</th><th>Curso que le toca</th><th>Resultado</th></tr></thead><tbody id="simtb"></tbody></table></div>
      
      <div class="simback hidden" id="simdlg"><div class="simbox"><h3 style="margin:0;padding:14px 16px;border-bottom:1px solid var(--line);font-size:16px">Confirmar asignación</h3><div id="simdlgC" style="padding:14px 16px;overflow:auto"></div><div style="padding:12px 16px;border-top:1px solid var(--line);display:flex;gap:8px;justify-content:flex-end"><button id="simdlgCsv">Plan (CSV)</button><button id="simdlgX">Cancelar</button><button id="simdo" class="p" style="background:#b3261e;border-color:#b3261e">Asignar</button></div></div></div>
      <div class="simback hidden" id="simudlg"><div class="simbox"><h3 style="margin:0;padding:14px 16px;border-bottom:1px solid var(--line);font-size:16px">Desasignar contenido</h3><div id="simudlgC" style="padding:14px 16px;overflow:auto"></div><div style="padding:12px 16px;border-top:1px solid var(--line);display:flex;gap:8px;justify-content:flex-end"><button id="simudlgX">Cancelar</button><button id="simundo" class="p" style="background:#b3261e;border-color:#b3261e" disabled>Desasignar seleccionados</button></div></div></div>
    </div>
    <div class="card hidden" id="res">
      <div style="display:flex;align-items:center;margin-bottom:10px"><h2 style="flex:1;margin:0">Resultados</h2><button id="assign" class="p hidden" style="margin-right:8px">Asignar lo pendiente…</button><button id="protobtn" class="hidden" style="margin-right:8px;background:#f4e4f7;color:#7b2d8b;border-color:#7b2d8b55;font-weight:600" title="Centros escolares con clases de Dominio (prototipo)">Ver escuelas con prototipo</button><button id="csvest" style="margin-right:8px" title="Código, centro escolar, organización, estado y clases">Estado de CE (CSV)</button><button id="csvreg" style="margin-right:8px" title="Descarga la tabla de centros escolares tal como se ve">Registro (CSV)</button><button id="csvacc" style="margin-right:8px" title="Docentes, estudiantes, invitados y acceso por CE, en un rango de fechas">Acceso por fechas (CSV)</button><button id="csv2" style="margin-right:8px">Resumen por escuela (CSV)</button><button id="csv">CSV por clase</button></div>
      <div id="amsg" class="msg"></div>
      <div class="stats" id="stats"></div>
      <div id="people"></div>
      <div id="archbar"></div><div id="dupsec"></div><div id="protosec" class="hidden"></div><div id="plan"></div><div id="domsec"></div>
      <div id="mainwrap" style="overflow:auto;max-height:75vh"><table><thead><tr><th>Código</th><th>Centro escolar</th><th>Organización</th><th>Estado</th><th>Clases</th><th>Pendientes</th><th>Duplicadas</th><th>Refuerzo</th><th title="Tareas archivadas en Kira, sumando todas las clases del CE">Archivadas</th><th>Grados</th><th style="text-align:right" title="Docentes únicos del CE">Docentes</th><th style="text-align:right" title="Estudiantes únicos del CE: activos + inactivos + invitados">Estudiantes</th><th></th></tr></thead><tbody id="tb"></tbody></table></div>
      <p class="hint">Haz clic en una escuela para ver sus clases. "Pendiente" = a la clase le falta su curso (aunque tenga otras tareas). "Duplicada" = tiene su curso 2 o más veces.</p>
    </div>
  </div>
</div>`;

  const $ = s => root.querySelector(s), $$ = s => [...root.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const msg = (el, t, c) => { el.textContent = t; el.className = 'msg ' + (c || ''); };
  let sheetRows = [], results = [];

  $('#close').onclick = () => { try { ctl.abort(); } catch (e) {} host.remove(); };
  // Indicador de velocidad y aviso de lentitud
  speed.onChange = () => {
    const s = Math.round((speed.avg || 0) / 100) / 10;
    $('#kstat').textContent = speed.slow ? `Kira: lento (${s} s)` : `Kira: normal (${s} s)`;
    $('#kstat').className = 'pill ' + (speed.slow ? 'p-warn' : 'p-ok');
    $('#slowbar').classList.toggle('hidden', !speed.slow);
    $('#slowinfo').textContent = speed.slow ? `Respuesta promedio: ${s} segundos. Si sigue así, usa "Refrescar" o espera unos minutos.` : '';
  };
  // Medición inicial (consulta muy liviana)
  (async () => { try { await apiGet(`/org/${ORG}/schools`, [['pageSize', '1'], ['page', '0']]); } catch (e) { if (!e.cancelled) { $('#kstat').textContent = 'Kira: sin respuesta'; $('#kstat').className = 'pill p-bad'; $('#slowbar').classList.remove('hidden'); } } })();
  // Limpiar: solo borra el texto de los campos de entrada
  orgUI = () => { const sel = $('#orgsel'); if (sel) { const cur = sel.value; const have = new Set([...sel.options].map(o => o.value)); [...ORGS].sort().forEach(o => { if (!have.has(o)) { const op = document.createElement('option'); op.value = op.textContent = o; sel.appendChild(op); } }); sel.value = cur; }
    const b = $('#orgbtn'); if (b) { b.textContent = `CE en varias organizaciones (${MULTI.size})`; b.classList.toggle('hidden', !MULTI.size); } };
  try { const sv = JSON.parse(localStorage.getItem('kiraRevisorOrg') || '{}'); ORGPREF.org = sv.org || ''; ORGPREF.soloCodigo = !!sv.soloCodigo; if (ORGPREF.org) ORGS.add(ORGPREF.org); } catch (e) {}
  orgUI(); $('#orgsel').value = ORGPREF.org; $('#orgcode').checked = ORGPREF.soloCodigo;
  const orgSave = () => { try { localStorage.setItem('kiraRevisorOrg', JSON.stringify(ORGPREF)); } catch (e) {} };
  $('#orgsel').onchange = e => { ORGPREF.org = e.target.value; orgSave(); if (typeof simPrefChanged === 'function') simPrefChanged(); };
  $('#orgcode').onchange = e => { ORGPREF.soloCodigo = e.target.checked; orgSave(); if (typeof simPrefChanged === 'function') simPrefChanged(); };
  $('#orgdlgX').onclick = () => $('#orgdlg').classList.add('hidden');
  $('#orgbtn').onclick = () => {
    const rows = [...MULTI.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    $('#orgdlgC').innerHTML = `<p class="hint" style="margin-top:0">Así aparecen en Kira → Escuelas al buscar el código. La marcada con ✔ es la que usa el revisor con la organización elegida arriba${ORGPREF.org ? ` («${esc(ORGPREF.org)}»)` : ' (Todas: se usan todas)'}${ORGPREF.soloCodigo ? ' y «Solo con código»' : ''}.</p>
      <table><thead><tr><th>Código buscado</th><th>Escuela</th><th>Código de escuela</th><th>Organización</th><th style="text-align:right">Total de alumnos</th><th style="text-align:right">Maestros</th><th style="text-align:right">Total de clases</th><th>Creada</th><th>Usada</th><th></th></tr></thead><tbody>
      ${rows.map(([code, L]) => { const used = new Set(pickSchools(code, L).map(s => s.schoolId)); return L.map((s, i) => `<tr><td class="mono">${i ? '' : esc(code)}</td><td>${esc(s.name || '')}</td><td class="mono">${realCode(s) ? esc(s.code) : '—'}</td><td>${esc(s.parentOrgName || '')}</td><td style="text-align:right">${s.studentsCount ?? ''}</td><td style="text-align:right">${s.teachersCount ?? ''}</td><td style="text-align:right">${s.classesCount ?? ''}</td><td>${s.createdAt ? esc(new Date(s.createdAt).toLocaleDateString('es-SV')) : ''}</td><td>${used.has(s.schoolId) ? '✔' : ''}</td><td>${s.parentOrgName ? `<button class="orguse" data-o="${esc(s.parentOrgName)}" style="font-size:11px;padding:2px 8px">Usar esta organización</button>` : ''}</td></tr>`).join(''); }).join('')}</tbody></table>`;
    $$('.orguse').forEach(b => b.onclick = () => { ORGPREF.org = b.dataset.o; ORGS.add(ORGPREF.org); orgUI(); $('#orgsel').value = ORGPREF.org; orgSave(); $('#orgbtn').click(); });
    $('#orgdlg').classList.remove('hidden'); };
  $('#clear').onclick = () => {
    $('#codes').value = ''; $('#nq').value = '';
    $('#nlist').innerHTML = ''; $('#nlist').classList.add('hidden'); $('#nadd').classList.add('hidden');
    $('#nmsg').textContent = ''; $('#rmsg').textContent = '';
    $('#codes').focus();
  };
  // Refrescar: cancela consultas, vuelve a abrir el revisor y repite la última revisión con datos nuevos
  $('#refresh').onclick = () => {
    try { ctl.abort(); } catch (e) {}
    const tab = ($$('.tabs button').find(x => x.classList.contains('on')) || {}).dataset?.tab || 'paste';
    const state = { codes: $('#codes').value, nq: $('#nq').value, tab, last: (results || []).map(r => r.code).filter(Boolean) };
    host.remove();
    if (SELF_SRC) {
      window.__kiraRevisorPrev = state;
      const s = document.createElement('script'); s.charset = 'utf-8';
      s.src = SELF_SRC.replace(/([?&])v=\d+/, '$1v=' + Date.now()) + (/[?&]v=/.test(SELF_SRC) ? '' : (SELF_SRC.includes('?') ? '&' : '?') + 'v=' + Date.now());
      s.onerror = () => window.__kiraRevisorMain(state); // si GitHub no responde, se reabre esta misma versión
      document.head.appendChild(s);
    } else window.__kiraRevisorMain(state);
  };
  // Clic en el fondo: cierra igual que "Cerrar" (y detiene las consultas), salvo si se está asignando
  $('.back').onclick = () => { if (busy) return; try { ctl.abort(); } catch (e) {} host.remove(); };
  $$('.tabs button').forEach(b => b.onclick = () => {
    $$('.tabs button').forEach(x => x.classList.toggle('on', x === b));
    $('#t-paste').classList.toggle('hidden', b.dataset.tab !== 'paste');
    $('#t-sheet').classList.toggle('hidden', b.dataset.tab !== 'sheet');
    $('#t-name').classList.toggle('hidden', b.dataset.tab !== 'name');
    $('#t-acc').classList.toggle('hidden', b.dataset.tab !== 'acc');
    $('#t-dup').classList.toggle('hidden', b.dataset.tab !== 'dup');
    $('#t-rol').classList.toggle('hidden', b.dataset.tab !== 'rol');
    $('#t-gen').classList.toggle('hidden', b.dataset.tab !== 'gen');
    $('#t-grp').classList.toggle('hidden', b.dataset.tab !== 'grp');
    $('#t-avc').classList.toggle('hidden', b.dataset.tab !== 'avc');
    $('#t-carga').classList.toggle('hidden', b.dataset.tab !== 'carga');
    $('#t-ves').classList.toggle('hidden', b.dataset.tab !== 'ves');
    $('#t-vca').classList.toggle('hidden', b.dataset.tab !== 'vca');
    $('#t-cmat').classList.toggle('hidden', b.dataset.tab !== 'cmat');
    $('#t-estm').classList.toggle('hidden', b.dataset.tab !== 'estm');
    $('#t-vt').classList.toggle('hidden', b.dataset.tab !== 'vt');
    $('#t-arc').classList.toggle('hidden', b.dataset.tab !== 'arc');
    $('#t-gce').classList.toggle('hidden', b.dataset.tab !== 'gce');
    $('#t-ay').classList.toggle('hidden', b.dataset.tab !== 'ay');
    $('#t-rf').classList.toggle('hidden', b.dataset.tab !== 'rf');
    $('#t-bc').classList.toggle('hidden', b.dataset.tab !== 'bc');
    $('#runrow').classList.toggle('hidden', ['acc', 'dup', 'rol', 'gen', 'grp', 'avc', 'carga', 'ves', 'vca', 'cmat', 'estm', 'vt', 'arc', 'gce', 'ay', 'rf', 'bc'].includes(b.dataset.tab));
  });
  const showTab = name => $$('.tabs button').find(x => x.dataset.tab === name).click();
  // ---------- Menú por grupos (desplegables). Las pestañas originales siguen funcionando por debajo ----------
  const GROUPS = [['🔎', 'Buscar escuelas', ['paste', 'name', 'sheet', 'dup', 'ves']], ['📚', 'Clases', ['bc', 'grp', 'cmat', 'ay', 'gce']], ['👥', 'Personas', ['rol', 'estm', 'acc', 'gen']], ['✅', 'Carga y validación', ['vca', 'carga', 'vt', 'avc']], ['⚠', 'Acciones en Kira', ['rf', 'arc'], true]];
  const tabLbl = t => { const b = $$('.tabs button').find(x => x.dataset.tab === t); return b ? b.textContent : t; };
  $('#gnav').innerHTML = GROUPS.map(([ic, name, tabs, act], gi) => `<div class="gwrap"><button class="ggrp${act ? ' act' : ''}" data-g="${gi}">${ic} ${esc(name)} ▾</button><div class="gdd hidden" data-g="${gi}">${tabs.map(t => `<button data-t="${t}">${esc(tabLbl(t))}</button>`).join('')}</div></div>`).join('');
  const gClose = () => $$('.gdd').forEach(d => d.classList.add('hidden'));
  const gSync = save => { const cur = ($$('.tabs button').find(x => x.classList.contains('on')) || {}).dataset?.tab || 'paste'; const gi = GROUPS.findIndex(g => g[2].includes(cur));
    $$('.ggrp').forEach(b => b.classList.toggle('on', +b.dataset.g === gi)); $$('.gdd button').forEach(b => b.classList.toggle('on', b.dataset.t === cur));
    $('#gcrumb').innerHTML = gi >= 0 ? `${esc(GROUPS[gi][1])} › <b>${esc(tabLbl(cur))}</b>` : ''; if (save === true) try { localStorage.setItem('kiraRevisorTab', cur); } catch (e) {} };
  $$('.ggrp').forEach(b => b.onclick = e => { e.stopPropagation(); const d = $(`.gdd[data-g="${b.dataset.g}"]`), was = !d.classList.contains('hidden'); gClose(); if (!was) d.classList.remove('hidden'); });
  $$('.gdd button').forEach(b => b.onclick = e => { e.stopPropagation(); gClose(); showTab(b.dataset.t); });
  $$('.tabs button').forEach(b => b.addEventListener('click', () => gSync(true)));
  root.addEventListener('mousedown', e => { if (!e.composedPath().some(n => n.classList && (n.classList.contains('gwrap')))) gClose(); });
  root.addEventListener('keydown', e => { if (e.key === 'Escape') gClose(); });
  gSync();

  // ---------- Buscar escuela por nombre ----------
  const STOP = new Set(['centro', 'escolar', 'complejo', 'educativo', 'instituto', 'nacional', 'caserio', 'canton', 'colonia', 'comunidad', 'de', 'del', 'la', 'las', 'el', 'los', 'y', 'ce', 'c', 'e', 'san', 'santa']);
  const normName = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9ñ]+/g, ' ').trim();
  let nameHits = [];
  async function searchSchoolsByName(q) {
    const words = normName(q).split(' ').filter(Boolean);
    if (!words.length) return [];
    const key = words.filter(w => !STOP.has(w)); const must = key.length ? key : words;
    const term = [...must].sort((a, b) => b.length - a.length)[0];
    const seen = new Map();
    for (const t of [term, q.trim()]) {
      for (let page = 0; page < 6; page++) {
        const d = await apiGet(`/org/${ORG}/schools`, [['pageSize', '50'], ['page', String(page)], ['searchTerm', t]]);
        const list = (d && d.schools) || [];
        for (const s of list) { const n = normName(s.name); if (must.every(w => n.includes(w))) { const c = codeOf(s); const k = c || String(s.schoolId); const prev = seen.get(k); const real = !!String(s.code ?? '').trim(); const cur = { ...s, code: c, real };
          seen.set(k, prev ? { ...(prev.real || !real ? prev : cur), dupes: prev.dupes + 1 } : { ...cur, dupes: 1 }); } }
        if (list.length < 50) break;
      }
      if (seen.size) break;
    }
    return [...seen.values()].sort((a, b) => String(a.name).localeCompare(String(b.name), 'es') || String(a.code).localeCompare(String(b.code)));
  }
  // Búsqueda masiva: un nombre por línea
  let nameGroups = [];
  $('#nsearch').onclick = async () => {
    const lines = [...new Set($('#nq').value.split(/\r?\n/).map(s => s.trim()).filter(s => normName(s)))];
    if (!lines.length) return msg($('#nmsg'), 'Escribe al menos un nombre (uno por línea).', 'bad');
    $('#nsearch').disabled = true; $('#nlist').classList.add('hidden'); $('#nadd').classList.add('hidden');
    nameGroups = new Array(lines.length); nameHits = [];
    let next = 0, done = 0;
    async function worker() {
      while (next < lines.length) {
        const i = next++, q = lines[i];
        try {
          const hits = await searchSchoolsByName(q);
          const strip = x => normName(x).replace(/\b\d{5}\b/g, '').replace(/\s+/g, ' ').trim();
          const exact = hits.filter(h => strip(h.name) === strip(q));
          // se marca sola si hay una única coincidencia, o una única coincidencia exacta
          const auto = hits.length === 1 ? [hits[0]] : exact.length === 1 ? [exact[0]] : [];
          nameGroups[i] = { q, hits, auto };
        } catch (e) { nameGroups[i] = { q, hits: [], auto: [], error: e.message }; }
        done++; msg($('#nmsg'), `Buscando… ${done}/${lines.length}`);
      }
    }
    try { await headers(true); await Promise.all([worker(), worker(), worker()]); }
    catch (e) { $('#nsearch').disabled = false; return msg($('#nmsg'), e.message, 'bad'); }
    $('#nsearch').disabled = false;
    let html = '';
    nameGroups.forEach((g, gi) => {
      const st = g.error ? `<span class="pill p-bad">Error: ${esc(g.error)}</span>` : !g.hits.length ? '<span class="pill p-bad">No encontrada</span>' : g.auto.length ? '<span class="pill p-ok">Encontrada</span>' : `<span class="pill p-warn">${g.hits.length} opciones · elige</span>`;
      html += `<div style="padding:6px 9px;background:var(--gray-bg);font-size:12.5px;display:flex;gap:8px;align-items:center"><b>${esc(g.q)}</b><span style="flex:1"></span>${st}</div>`;
      g.hits.forEach(s => {
        const k = nameHits.push(s) - 1;
        html += `<label><input type="checkbox" data-i="${k}" ${g.auto.includes(s) ? 'checked' : ''}><span class="mono">${esc(s.code || 'sin código')}</span>${esc(s.name)}${s.dupes > 1 ? ` <span class="pill p-info">×${s.dupes} en Kira</span>` : ''}<span style="flex:1"></span><span class="pill p-gray">${esc(s.parentOrgName || '')}${s.classesCount != null ? ` · ${s.classesCount} clases` : ''}${s.studentsCount != null ? ` · ${s.studentsCount} est.` : ''}</span></label>`;
      });
      if (!g.hits.length && !g.error) html += '<div class="hint" style="padding:4px 9px 8px">Prueba con una palabra distintiva del nombre o revisa la ortografía.</div>';
    });
    $('#nlist').innerHTML = html; $('#nlist').style.maxHeight = '420px';
    $('#nlist').classList.remove('hidden'); $('#nadd').classList.toggle('hidden', !nameHits.length);
    const found = nameGroups.filter(g => g.auto.length).length, choose = nameGroups.filter(g => g.hits.length && !g.auto.length).length, none = nameGroups.filter(g => !g.hits.length).length;
    msg($('#nmsg'), `${lines.length} nombre(s): ${found} encontrada(s)${choose ? `, ${choose} con varias opciones (elige la correcta)` : ''}${none ? `, ${none} sin resultado` : ''}.`, none || choose ? '' : 'ok');
  };
  $('#naddbtn').onclick = () => {
    const codes = $$('#nlist input:checked').map(x => nameHits[+x.dataset.i].code).filter(Boolean);
    if (!codes.length) return msg($('#nmsg'), 'Marca al menos una escuela.', 'bad');
    const cur = $('#codes').value.split(/[\s,;]+/).map(s => s.trim()).filter(Boolean);
    $('#codes').value = [...new Set([...cur, ...codes])].join('\n');
    showTab('paste');
    const pending = nameGroups.filter(g => g.hits.length && !g.hits.some((s) => $$('#nlist input:checked').some(x => nameHits[+x.dataset.i] === s))).length;
    msg($('#rmsg'), `Se agregaron ${new Set(codes).size} código(s) a la lista.${pending ? ` Ojo: ${pending} nombre(s) quedaron sin escuela elegida.` : ''} Presiona "Revisar en Kira".`, pending ? '' : 'ok');
  };

  $('#load').onclick = async () => {
    const tabs = $('#stab').value === '*' ? ['DIA 1', 'DIA 2'] : [$('#stab').value];
    const who = $('#who').value.trim().toLowerCase();
    msg($('#smsg'), 'Leyendo hoja…');
    try {
      sheetRows = [];
      for (const t of tabs) {
        const rows = await loadSheet($('#sid').value.trim(), t);
        const Hh = rows[0].map(h => h.trim().toUpperCase());
        const iN = Hh.indexOf('Nº'), iC = Hh.indexOf('COD CE'), iName = Hh.indexOf('NOMBRE CE'), iE = Hh.indexOf('ESTADO'), iK = Hh.indexOf('ENCARGADO');
        for (const r of rows.slice(1)) {
          const code = (r[iC] || '').trim(); if (!code) continue;
          if ((r[iK] || '').trim().toLowerCase() !== who) continue;
          const estado = (r[iE] || '').trim();
          if (estado.toLowerCase() === 'asignado' && !$('#incl').checked) continue;
          sheetRows.push({ tab: t, n: r[iN], code, name: r[iName], estado: estado || '(vacío)' });
        }
      }
      $('#slist').innerHTML = sheetRows.map((r, i) => `<label><input type="checkbox" data-i="${i}" checked><span class="mono">${esc(r.code)}</span>${esc(r.name)}<span style="flex:1"></span><span class="pill p-gray">${esc(r.tab)} · Nº ${esc(r.n)} · ${esc(r.estado)}</span></label>`).join('');
      $('#slist').classList.toggle('hidden', !sheetRows.length);
      msg($('#smsg'), sheetRows.length ? `${sheetRows.length} centros cargados.` : 'No hay filas pendientes para ese encargado.', sheetRows.length ? 'ok' : '');
    } catch (e) { msg($('#smsg'), 'Error: ' + e.message, 'bad'); }
  };

  function codesToRun() {
    const sheet = !$('#t-sheet').classList.contains('hidden');
    const list = sheet ? $$('#slist input:checked').map(x => sheetRows[+x.dataset.i].code)
                       : $('#codes').value.split(/[\s,;]+/).map(s => s.trim()).filter(Boolean);
    // Solo códigos de CE (4 a 6 dígitos): las palabras sueltas (ej. «TÉCNICO», «A») no son códigos
    codesToRun.ign = sheet ? [] : list.filter(c => !/^\d{4,6}$/.test(c));
    return [...new Set(sheet ? list : list.filter(c => /^\d{4,6}$/.test(c)))];
  }

  let forced = null;
  $('#run').onclick = async () => {
    // Líneas «código-ClassName-sufijo» → simulación de asignación (no asigna nada)
    if (!forced && simIsSimInput()) return simRun();
    $('#simres').classList.add('hidden');
    const codes = forced || codesToRun(); forced = null;
    const ign = codesToRun.ign || []; codesToRun.ign = [];
    if (ign.length && !codes.length) return msg($('#rmsg'), `No se reconoció ninguna línea de clase. Cada línea debe empezar con el código del CE y traer el turno, ej. «10050-11 TÉCNICO VOCACIONAL CONTADOR A Matutino Regular Ciencias-F2». Palabras que no son códigos: ${[...new Set(ign)].slice(0, 8).join(', ')}${ign.length > 8 ? '…' : ''}`, 'bad');
    if (!codes.length) return msg($('#rmsg'), 'No hay códigos para revisar.', 'bad');
    $('#run').disabled = true; results = new Array(codes.length);
    const bar = $('#bar'), fill = bar.querySelector('i'); bar.classList.remove('hidden'); fill.style.width = '0';
    let done = 0, next = 0, fatal = null; const working = new Set();
    autoSectionInv = codes.length <= 40; const MT = meter();
    const SCHOOL_LIMIT = 4 * 60 * 1000; // si un CE tarda más de 4 minutos, se marca con error y se sigue
    const showProgress = () => { const left = [...working]; msg($('#rmsg'), `Revisando… ${done}/${codes.length}` + (left.length && codes.length - done <= 4 ? ` · en proceso: ${left.join(', ')}` : '')); };
    try { await headers(true); } catch (e) { $('#run').disabled = false; return msg($('#rmsg'), e.message, 'bad'); }
    CLS.clear(); await prep(codes, $('#rmsg'));
    async function worker() {
      while (next < codes.length && !fatal) {
        const i = next++, code = codes[i];
        working.add(code); showProgress();
        try {
          results[i] = await withTimeout((async () => reviewSchool(code, await findSchools(code)))(), SCHOOL_LIMIT, 'Tardó más de 4 minutos; vuelve a revisar este CE solo.');
        } catch (e) {
          if (e.fatal) fatal = e;
          if (e.cancelled) return;
          results[i] = { code, name: '', estado: 'Error', error: e.message, rows: [], pend: [], dup: [], ref: [], nocurso: [], otherCourse: [], grades: [], nSchools: 0, schoolIds: [] };
        }
        working.delete(code); done++; fill.style.width = (100 * done / codes.length) + '%';
        showProgress();
      }
    }
    await Promise.all([worker(), worker(), worker(), worker()]);
    results = results.filter(Boolean);
    $('#run').disabled = false;
    msg($('#rmsg'), fatal ? fatal.message : `Listo: ${results.length} centros revisados` + MT(), fatal ? 'bad' : 'ok');
    render();
  };

  const pillE = e => ({ 'Completa': 'p-ok', 'Pendiente': 'p-warn', 'Sin clases': 'p-gray', 'No encontrada': 'p-bad', 'Error': 'p-bad' }[e] || 'p-gray');
  // Estado de la clase mostrado como antes: el número de tareas en una etiqueta de color
  const pillS = r => ({
    ok: `<span class="pill p-ok">${r.tareas}</span>`,
    dup: notDup(r) ? `<span class="pill p-ok">${r.tareas} · revisado: 1 sola copia</span>` : `<span class="pill p-bad">${r.tareas} · duplicada</span>`,
    pend: `<span class="pill p-warn">${r.tareas}${r.tareas ? ' · falta su curso' : ''}</span>`,
    nocurso: `<span class="pill p-gray">${r.tareas} · sin curso en catálogo</span>`,
    refuerzo: r.refDup && !notDup(r) ? `<span class="pill p-bad">${r.tareas} · Refuerzo · duplicado ×${r.times}</span>` : `<span class="pill p-info">${r.tareas} · Refuerzo</span>`,
    otra: `<span class="pill p-gray">${r.tareas}</span>`,
    dominio: (() => { const d = domState(r); return `<span class="pill ${domPill(d.st)}">Dominio ${r.dom} · ${d.st === 'Duplicado' ? 'duplicado ×' + d.act.length : d.st.toLowerCase()}</span>${d.arcN ? ` <span class="pill p-gray">${d.arcN} archivada${d.arcN > 1 ? 's' : ''}</span>` : ''}`; })()
  }[r.st] || String(r.tareas));
  const pct = (a, b) => b ? Math.round(100 * a / b) + '%' : '—';
  const peopleCell = (r, k) => {
    if (!r.people) return r.peopleError ? `<span class="pill p-bad">No se pudo leer: ${esc(r.peopleError)}</span>` : '<span class="hint" style="margin:0">sin datos</span>';
    const U = r.people[k + 'U'], A = r.people[k + 'A'], I = r.people[k + 'I'];
    const cls = !U ? 'p-gray' : A / U >= 0.8 ? 'p-ok' : A / U >= 0.5 ? 'p-warn' : 'p-bad';
    return `<span class="pill ${cls}" title="accedieron / únicos por email">${A} / ${U} · ${pct(A, U)}</span>${I ? `<span class="hint" style="margin:0">(${I} invitado${I > 1 ? 's' : ''})</span>` : ''}`;
  };
  const domTxt = t => `${esc(t.title)}${t.archived ? ' <span class="pill p-gray">archivada</span>' : ''}<div class="hint" style="margin:1px 0 4px">${t.avail ? 'Desbloqueo: ' + esc(fmtDate(t.avail)) + ' · ' : ''}${t.due ? `<b style="color:${new Date(t.due) < new Date() ? '#b3261e' : 'var(--ink)'}">Vence: ${esc(fmtDate(t.due))}</b>` : 'Sin fecha de vencimiento'}</div>`;
  const wrongTxt = r => (r.wrong || []).length ? '<br>' + r.wrong.map(w => `<span class="pill p-bad">${esc(w.title)}: no corresponde (${esc(w.why)})</span>`).join('<br>') : '';
  const itemsTxt = r => { if (r.st === 'dominio' && r.domTasks && r.domTasks.length) return r.domTasks.map(domTxt).join('');
    if ((r.st === 'dup' || r.refDup) && r.dupCopies && r.dupCopies.length) return dupTxt(r) + wrongTxt(r);
    const n = (r.items || []).length, extra = Math.max(0, (r.tareas || 0) - n);
    const wt = new Map((r.wrong || []).map(w => [w.title, w.why]));
    const list = n ? r.items.map(it => esc(it.title) + (wt.has(it.title) ? ` <span class="pill p-bad" title="Este curso no corresponde a la clase">no corresponde: ${esc(wt.get(it.title))}</span>` : '')).join('<br>') : '';
    const more = extra ? `<div class="hint" style="margin-top:${n ? 2 : 0}px" title="Kira cuenta estas tareas, pero no aparecen como curso asignado (por ejemplo, tareas creadas por el docente)">+ ${extra} tarea${extra > 1 ? 's' : ''} que no es curso del catálogo</div>` : '';
    return list || more ? list + more : '<span class="hint">—</span>'; };

  function render() {
    $('#res').classList.remove('hidden');
    $('#assign').classList.toggle('hidden', !results.some(r => r.pend.length));
    const c = k => results.filter(r => r.estado === k).length;
    const sum = k => results.reduce((a, r) => a + (r[k] || []).length, 0);
    $('#stats').innerHTML = [['Completas', c('Completa')], ['Pendientes', c('Pendiente')], ['Clases pendientes', sum('pend')], ['Duplicadas', sum('dup')],
      ['Con otro curso además', sum('otherCourse')], ...(sum('refDup') ? [['Refuerzo / Remediación duplicadas', sum('refDup')]] : []), ...(sum('wrong') ? [['Clases con cursos que no corresponden', sum('wrong')]] : []), ...(results.some(r => r.archDone) ? [['Clases con tareas archivadas', results.reduce((a, r) => a + (r.rows || []).filter(x => x.archN > 0).length, 0)]] : []), ['Sin clases / no encontradas / error', c('Sin clases') + c('No encontrada') + c('Error')]]
      .map(([l, v]) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`).join('');
    const orgCount = {};
    for (const r of results) for (const o of (r.org ? r.org.split(' / ') : ['Sin organización'])) orgCount[o] = (orgCount[o] || 0) + 1;
    const orgKeys = Object.keys(orgCount).sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
    $('#stats').innerHTML += orgKeys.map(o => `<div class="stat" data-org="${esc(o)}"><b>${orgCount[o]}</b><span>CE en <b style="display:inline;font-size:12px;color:var(--ink)">${esc(o)}</b>${orgKeys.length > 1 ? ' · ' + Math.round(100 * orgCount[o] / results.length) + '%' : ''}</span></div>`).join('');
    const P = results.filter(r => r.people).reduce((a, r) => { for (const k in r.people) if (typeof r.people[k] === 'number') a[k] = (a[k] || 0) + r.people[k]; return a; }, {});
    $('#stats').innerHTML += [['Docentes que accedieron', `${P.tA || 0} / ${P.tU || 0} · ${pct(P.tA || 0, P.tU || 0)}`], ['Estudiantes que accedieron', `${P.sA || 0} / ${P.sU || 0} · ${pct(P.sA || 0, P.sU || 0)}`], ['Estudiantes invitados sin acceder', P.sI || 0]]
      .map(([l, v]) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`).join('');
    // Porcentaje de estudiantes invitados (sin acceder) sobre el total de estudiantes
    const pInv = P.sU ? (100 * (P.sI || 0) / P.sU) : null;
    $('#stats').innerHTML += `<div class="stat" style="background:#fdf0d9;border-color:#9a5b0055"><b style="color:#9a5b00">${pInv == null ? '—' : (pInv < 10 ? pInv.toFixed(1) : Math.round(pInv)) + '%'}</b><span>Estudiantes invitados<br>${P.sI || 0} de ${P.sU || 0} estudiantes</span></div>`;
    // Colores por organización (igual en tarjetas y tablas)
    const ORG_COLORS = [['#e3ecf8', '#315f9e'], ['#e3f4ea', '#1f7a4d'], ['#fdf0d9', '#9a5b00'], ['#f4e4f7', '#7b2d8b'], ['#fbe4e2', '#b3261e'], ['#e0f4f4', '#11706f']];
    const orgColor = o => { const i = orgKeys.indexOf(o); const c = ORG_COLORS[(i < 0 ? 0 : i) % ORG_COLORS.length]; return `background:${c[0]};color:${c[1]}`; };
    const orgPill = o => (o ? o.split(' / ') : ['Sin organización']).map(x => `<span class="pill" style="${orgColor(x)}">${esc(x)}</span>`).join(' ');
    const firstOrg = r => (r.org ? r.org.split(' / ')[0] : 'Sin organización');
    const withP = results.filter(r => r.people || r.peopleError)
      .sort((x, y) => firstOrg(x).localeCompare(firstOrg(y), 'es', { numeric: true }));
    const multiOrg = new Set(withP.map(firstOrg)).size > 1;
    const sumP = list => list.filter(r => r.people).reduce((a, r) => { for (const k in r.people) if (typeof r.people[k] === 'number') a[k] = (a[k] || 0) + r.people[k]; return a; }, {});
    const td = v => `<td style="text-align:right">${v}</td>`;
    let rowsHtml = '', lastOrg = null;
    const groupTotal = o => { const list = withP.filter(r => firstOrg(r) === o), g = sumP(list); return `<tr style="background:var(--gray-bg);font-weight:600"><td></td><td>Subtotal ${esc(o)} · <span style="font-size:14px">${list.length}</span> centro${list.length === 1 ? '' : 's'} educativo${list.length === 1 ? '' : 's'}</td><td>${orgPill(o)}</td>${td(g.tU || 0)}${td(g.sU || 0)}${td(g.sI || '')}</tr>`; };
    for (const r of withP) {
      const o = firstOrg(r);
      if (multiOrg && lastOrg !== null && o !== lastOrg) rowsHtml += groupTotal(lastOrg);
      lastOrg = o;
      const p = r.people;
      rowsHtml += !p
        ? `<tr><td class="mono">${esc(r.code)}</td><td>${esc(r.name)}</td><td>${orgPill(r.org)}</td><td colspan="3"><span class="pill p-bad">No se pudo leer: ${esc(r.peopleError)}</span></td></tr>`
        : `<tr><td class="mono">${esc(r.code)}</td><td>${esc(r.name)}</td><td style="white-space:nowrap">${orgPill(r.org)}</td>${td('<b>' + p.tU + '</b>')}${td('<b>' + p.sU + '</b>')}${td(p.sI || '')}</tr>`;
    }
    if (multiOrg && lastOrg !== null) rowsHtml += groupTotal(lastOrg);
    $('#people').innerHTML = withP.length ? `<h2 style="margin-top:6px">Docentes y estudiantes por centro educativo</h2>
      <p class="hint" style="margin-top:-6px">Personas únicas por email. No incluye cuentas genéricas (Co-docente). Invitados = aún no activan su cuenta.${multiOrg ? ' Agrupado por organización.' : ''}</p>
      <div style="overflow-x:auto;margin-bottom:14px"><table><thead><tr><th>Código</th><th>Centro educativo</th><th>Organización</th>
        <th style="text-align:right">Docentes</th><th style="text-align:right">Estudiantes</th><th style="text-align:right">Estudiantes invitados</th></tr></thead><tbody>
      ${rowsHtml}
      ${withP.filter(r => r.people).length > 1 ? `<tr style="font-weight:700"><td></td><td>Total · ${withP.length} centro${withP.length === 1 ? '' : 's'} educativo${withP.length === 1 ? '' : 's'}</td><td></td>${td(P.tU || 0)}${td(P.sU || 0)}${td(P.sI || '')}</tr>` : ''}
      </tbody></table></div>${invBySection(withP)}` : '';
    // Aplicar los mismos colores a las tarjetas de organización
    $$('#stats .stat[data-org]').forEach(el => { const c = ORG_COLORS[(orgKeys.indexOf(el.dataset.org) % ORG_COLORS.length + ORG_COLORS.length) % ORG_COLORS.length]; el.style.background = c[0]; el.style.borderColor = c[1] + '55'; el.querySelector('b').style.color = c[1]; });
    const plan = {};
    for (const r of results) for (const z of r.pend) {
      const k = `${z.subject} Grado ${z.grade ?? '?'}`;
      (plan[k] ||= { codes: new Set(), n: 0, g: z.grade ?? 99, s: z.subject }); plan[k].codes.add(r.code); plan[k].n++;
    }
    const ks = Object.keys(plan).sort((a, b) => plan[a].s.localeCompare(plan[b].s) || plan[a].g - plan[b].g);
    $('#plan').innerHTML = ks.length ? '<h2>Cursos que faltan por asignar</h2><ul>' + ks.map(k => `<li><b>${esc(k)}</b>: ${plan[k].n} clase(s) en ${plan[k].codes.size} CE: <span class="mono">${[...plan[k].codes].join(', ')}</span></li>`).join('') + '</ul>' : '';
    paintDominio(); paintProto(orgPill); paintDup();
    { const left = results.filter(r => !r.archDone && (r.rows || []).some(x => x.tareas > 0));
      $('#archbar').innerHTML = left.length ? `<div style="margin:4px 0 10px;display:flex;gap:8px;align-items:center"><button id="archload">Contar tareas archivadas (${left.length} CE)</button><span class="hint" id="archmsg" style="margin:0">En revisiones grandes no se cuentan solas para no hacer lenta la revisión.</span></div>` : '';
      const b = $('#archload'); if (b) b.onclick = async () => { b.disabled = true; let k = 0, d = 0;
        const w = async () => { while (k < left.length) { const r = left[k++]; try { await loadArchived(r); } catch (e) {} d++; $('#archmsg').textContent = `Contando… ${d}/${left.length} CE`; } };
        await Promise.all([w(), w()]); render(); }; }
    $('#tb').innerHTML = results.map((r, i) => `
      <tr class="sch" data-i="${i}"><td class="mono">${esc(r.code)}</td>
        <td>${esc(r.name || '—')}${r.nSchools > 1 ? ` <span class="pill p-info">duplicada en Kira ×${r.nSchools}</span>` : ''}${r.error ? `<div class="hint bad">${esc(r.error)}</div>` : ''}<div style="margin-top:4px;display:flex;gap:6px;flex-wrap:wrap;align-items:center;font-size:12px">Docentes ${peopleCell(r, 't')} Estudiantes ${peopleCell(r, 's')}</div></td>
        <td style="white-space:nowrap">${orgPill(r.org)}</td><td><span class="pill ${pillE(r.estado)}">${esc(r.estado)}</span></td><td>${r.rows.length}</td><td>${r.pend.length || ''}</td><td>${r.dup.length || ''}</td><td>${r.ref.length || ''}</td><td>${!r.rows || !r.rows.length ? '' : r.archDone ? (archOf(r) ? `<span class="pill p-gray">${archOf(r)}</span>` : '') : r.rows.some(x => x.tareas > 0) ? '<span class="hint" title="Se cuentan al abrir el CE o con el botón Contar tareas archivadas">…</span>' : ''}</td><td>${r.grades.join(', ')}</td><td style="text-align:right"><b>${r.people ? r.people.tU : '—'}</b></td><td style="text-align:right"><b>${r.people ? r.people.sU : '—'}</b></td>
        <td>${r.pend.length ? `<button class="p a-sch" data-code="${esc(r.code)}">Asignar esta escuela</button>` : ''}</td></tr>
      <tr class="det${openDet.has(r.code) ? '' : ' hidden'}" id="d${i}"><td colspan="13">${openDet.has(r.code) ? detInner(r, i) : ''}</td></tr>`).join('');
    $$('tr.sch').forEach(tr => tr.onclick = () => { const mw = $('#mainwrap'), mh = mw && mw.querySelector('thead th'); if (mh) mw.style.setProperty('--hh', mh.offsetHeight + 'px'); const d = $('#d' + tr.dataset.i); d.classList.toggle('hidden'); if (!d.classList.contains('hidden') && !d.firstElementChild.innerHTML.trim()) { d.firstElementChild.innerHTML = detInner(results[+tr.dataset.i], +tr.dataset.i); bindDet(d); } const code = results[+tr.dataset.i].code; d.classList.contains('hidden') ? openDet.delete(code) : (openDet.add(code), loadClassInvites(results[+tr.dataset.i], +tr.dataset.i), (() => { const r = results[+tr.dataset.i], i = +tr.dataset.i; if (r.archDone && (r.dupDone || ![...(r.dup || []), ...(r.refDup || [])].length)) return; Promise.all([loadArchived(r), loadDupProgress(r)]).then(() => { const dd = $('#d' + i); if (dd && !dd.classList.contains('hidden')) { dd.firstElementChild.innerHTML = detInner(r, i); bindDet(dd); } const row = $$('tr.sch').find(t => +t.dataset.i === i); if (row) row.children[8].innerHTML = archOf(r) ? `<span class="pill p-gray">${archOf(r)}</span>` : ''; }); })()); });
    results.forEach((r, i) => { if (openDet.has(r.code)) loadClassInvites(r, i); });
    const li = $('#loadinv'); if (li) li.onclick = async () => {
      const todo = results.filter(r => r.people && r.people.sI && !r.invDone); let k = 0, d = 0; li.disabled = true;
      const w = async () => { while (k < todo.length) { const r = todo[k++]; try { await withTimeout(loadClassInvites(r, -1), 4 * 60 * 1000, 'tiempo'); } catch (e) { r.invDone = true; } d++; $('#loadinvmsg').textContent = `Cargando… ${d}/${todo.length} CE`; } };
      await Promise.all([w(), w()]); render();
    };
    $$('button.mat').forEach(b => b.onclick = ev => { ev.stopPropagation(); const r = results.find(z => z.code === b.dataset.code); if (r) matricula(r, b.dataset.role); });
    $$('button.a-sch').forEach(b => b.onclick = ev => { ev.stopPropagation(); prepareAssign({ codes: [b.dataset.code] }); });
    $$('button.a-cls').forEach(b => b.onclick = ev => { ev.stopPropagation(); prepareAssign({ codes: [b.dataset.code], classId: b.dataset.cls }); });
  }
  const openDet = new Set();
  // Apartado "Clases duplicadas": qué copia tiene más avance
  function paintDup() {
    const all = results.flatMap(r => [...(r.dup || []), ...(r.refDup || [])].map(x => ({ r, x })));
    const wr = results.flatMap(r => (r.wrong || []).flatMap(x => x.wrong.map(w => ({ r, x, w }))));
    if (!all.length && !wr.length) { $('#dupsec').innerHTML = ''; return; }
    const left = results.filter(r => [...(r.dup || []), ...(r.refDup || [])].length && !r.dupDone);
    const rows = all.map(({ r, x }) => `<tr><td class="mono">${esc(r.code)}</td><td>${esc(r.name)}</td><td>${esc(x.name)}${x.refDup ? ' <span class="pill p-info">Refuerzo</span>' : ''}</td><td>${esc(x.dupTitle || x.target || '')}</td><td style="text-align:center">${x.times || (x.dupCopies || []).length || ''}</td><td>${x.dupLoaded ? (x.dupCopies && x.dupCopies.length ? dupTxt(x) : '<span class="hint">No se encontraron las copias en la lista de la clase</span>') : '<span class="hint">sin cargar</span>'}</td></tr>`).join('');
    const wrongHtml = wr.length ? `<h2 style="margin-top:6px">Cursos que no corresponden a la clase</h2><p class="hint" style="margin-top:-6px">Cursos de otra materia u otro grado dentro de una clase (también en Refuerzo y Remediación). Solo se informa; no se cambia nada en Kira.</p>
      <div style="margin-bottom:8px"><button id="wrongcsv">Cursos que no corresponden (CSV)</button></div>
      <div style="overflow-x:auto;max-height:320px;overflow-y:auto;margin-bottom:14px"><table><thead><tr><th>Código</th><th>Centro escolar</th><th>Clase</th><th>Curso asignado</th><th>Motivo</th></tr></thead><tbody>${wr.map(({ r, x, w }) => `<tr><td class="mono">${esc(r.code)}</td><td>${esc(r.name)}</td><td>${esc(x.name)}</td><td>${esc(w.title)}</td><td><span class="pill p-bad">${esc(w.why)}</span></td></tr>`).join('')}</tbody></table></div>` : '';
    $('#dupsec').innerHTML = (all.length ? `<h2 style="margin-top:6px">Clases duplicadas</h2><p class="hint" style="margin-top:-6px">La copia con más avance de los estudiantes se marca "conservar". Si Kira no da el avance, se marca la que se asignó primero (por eso dice la fecha). Si al revisar en Kira solo hay una tarea con ese curso, se marca "no es duplicado" (las otras tareas de la clase son distintas). Anular la otra copia se hace directamente en Kira.</p>
      <div style="margin-bottom:8px;display:flex;gap:8px;align-items:center;flex-wrap:wrap">${left.length ? `<button id="duplload">Ver avance de duplicadas (${left.length} CE)</button><span id="duplmsg" class="hint" style="margin:0"></span>` : ''}<button id="dupcsv">Duplicadas (CSV)</button></div>
      <div style="overflow-x:auto;max-height:380px;overflow-y:auto;margin-bottom:14px"><table><thead><tr><th>Código</th><th>Centro escolar</th><th>Clase</th><th>Curso</th><th style="text-align:center">Veces</th><th>Copias (avance)</th></tr></thead><tbody>${rows}</tbody></table></div>` : '') + wrongHtml;
    const wc = $('#wrongcsv'); if (wc) wc.onclick = () => downloadCSV([['Código', 'Centro escolar', 'Organización', 'Clase', 'Curso asignado', 'Motivo'], ...wr.map(({ r, x, w }) => [r.code, r.name, r.org || '', x.name, w.title, w.why])], 'cursos_que_no_corresponden_kira');
    const b = $('#duplload'); if (b) b.onclick = async () => { b.disabled = true; let k = 0, d = 0;
      const w = async () => { while (k < left.length) { const r = left[k++]; try { await loadDupProgress(r); } catch (e) {} d++; $('#duplmsg').textContent = `Cargando… ${d}/${left.length} CE`; } };
      await Promise.all([w(), w()]); render(); };
    const dc = $('#dupcsv'); if (dc) dc.onclick = () => {
      const L = [['Código', 'Centro escolar', 'Organización', 'Clase', 'Curso', 'Copia', 'Asignada', 'Avance (%)', 'Sugerencia']];
      for (const { r, x } of all) { const c = x.dupCopies || []; if (!c.length) L.push([r.code, r.name, r.org || '', x.name, x.dupTitle || x.target || '', '', '', '', x.dupLoaded ? 'Copias no encontradas' : 'Sin cargar']);
        c.forEach((z, i) => L.push([r.code, r.name, r.org || '', x.name, x.dupTitle || x.target || '', i + 1, fmtDate(z.created), z.progress ?? '', notDup(x) ? 'Sin acción: ' + notDupWhy(x) : i === keepIdx(x) ? 'Conservar: ' + keepWhy(x, z) : 'Copia: ' + copyWhy(x, z) + ' - revisar para anular en Kira'])); }
      downloadCSV(L, 'duplicadas_avance_kira');
    };
  }
  // Botón "Ver escuelas con prototipo": aparece solo si algún CE tiene clases de Dominio
  let protoOpen = false, protoPill = o => esc(o || '');
  function paintProto(op) {
    if (op) protoPill = op;
    const list = results.filter(r => (r.dom || []).length);
    const btn = $('#protobtn'), sec = $('#protosec');
    btn.classList.toggle('hidden', !list.length);
    if (!list.length) { sec.classList.add('hidden'); sec.innerHTML = ''; $('#domsec').classList.add('hidden'); return; }
    btn.textContent = (protoOpen ? 'Ocultar' : 'Ver') + ` escuelas con prototipo (${list.length})`;
    btn.onclick = () => { protoOpen = !protoOpen; paintProto(); if (protoOpen) paintDominio(); if (protoOpen) sec.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
    sec.classList.toggle('hidden', !protoOpen);
    $('#domsec').classList.toggle('hidden', !protoOpen); // el detalle de Dominio solo se ve con el botón
    if (!protoOpen) return;
    const rows = list.map(r => {
      const ds = r.dom.map(domState), n = k => ds.filter(d => d.st === k).length;
      const dues = r.dom.flatMap(x => domState(x).act.map(t => t.due)).filter(Boolean).map(v => new Date(v)).filter(d => !isNaN(d)).sort((a, b) => a - b);
      const next = dues.find(d => d >= new Date()) || dues[dues.length - 1];
      const late = next && next < new Date();
      return `<tr><td class="mono">${esc(r.code)}</td><td>${esc(r.name)}</td><td style="white-space:nowrap">${protoPill(r.org)}</td><td style="text-align:center">${r.dom.length}</td>
        <td style="text-align:center">${n('Asignado') + n('Duplicado') ? `<span class="pill p-ok">${n('Asignado') + n('Duplicado')}</span>` : ''}</td><td style="text-align:center">${n('Duplicado') ? `<span class="pill p-bad">${n('Duplicado')}</span>` : ''}</td>
        <td style="text-align:center">${n('Sin asignar') + n('Solo archivado') ? `<span class="pill p-warn">${n('Sin asignar') + n('Solo archivado')}</span>` : ''}</td><td style="text-align:center">${ds.reduce((a, d) => a + d.arcN, 0) || ''}</td>
        <td style="white-space:nowrap">${next ? `<b style="color:${late ? '#b3261e' : 'var(--ink)'}">${esc(fmtDate(next))}</b>` : '—'}</td></tr>`;
    }).join('');
    sec.innerHTML = `<h2 style="margin-top:6px">Escuelas con prototipo (clases de Dominio)</h2><p class="hint" style="margin-top:-6px">${list.length} de ${results.length} centros escolares tienen clases de Dominio. Debajo está el detalle de cada clase.</p>
      ${(() => { const all = list.flatMap(r => r.dom).map(domState); const n = k => all.filter(d => d.st === k).length;
        return `<div class="stats" style="margin-bottom:10px">${[['Clases de Dominio asignadas', (n('Asignado') + n('Duplicado')) + ' / ' + all.length], ['Dominio duplicadas', n('Duplicado')], ['Dominio sin asignar', n('Sin asignar') + n('Solo archivado')], ['Dominio con archivadas', all.filter(d => d.arcN).length]].map(([l, v]) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`).join('')}</div>`; })()}
      <div style="margin-bottom:8px"><button id="protocsv">Escuelas con prototipo (CSV)</button></div>
      <div style="overflow-x:auto;max-height:420px;overflow-y:auto;margin-bottom:14px"><table><thead><tr><th>Código</th><th>Centro escolar</th><th>Organización</th><th style="text-align:center">Clases Dominio</th><th style="text-align:center">Asignadas</th><th style="text-align:center">Duplicadas</th><th style="text-align:center">Sin asignar</th><th style="text-align:center">Archivadas</th><th>Próximo vencimiento</th></tr></thead><tbody>${rows}</tbody></table></div>`;
    $('#protocsv').onclick = () => {
      const L = [['Código', 'Centro escolar', 'Organización', 'Clases Dominio', 'Asignadas', 'Duplicadas', 'Sin asignar', 'Archivadas']];
      for (const r of list) { const ds = r.dom.map(domState), n = k => ds.filter(d => d.st === k).length; L.push([r.code, r.name, r.org || '', r.dom.length, n('Asignado') + n('Duplicado'), n('Duplicado'), n('Sin asignar') + n('Solo archivado'), ds.reduce((a, d) => a + d.arcN, 0)]); }
      downloadCSV(L, 'escuelas_con_prototipo_kira');
    };
  }
  // Apartado "Clases de Dominio": asignación y fechas (desbloqueo / vencimiento)
  function paintDominio() {
    const all = results.flatMap(r => (r.dom || []).map(x => ({ r, x })));
    if (!all.length) { $('#domsec').innerHTML = ''; return; }
    const pendLoad = results.filter(r => (r.dom || []).some(x => !x.domLoaded));
    const rows = all.map(({ r, x }) => {
      const tasks = x.domTasks || [], d = domState(x);
      const st = `<span class="pill ${domPill(d.st)}">${d.st}${d.st === 'Duplicado' ? ' ×' + d.act.length : ''}</span>`;
      const t = d.act[0] || tasks[0] || {};
      const late = t.due && new Date(t.due) < new Date();
      return `<tr><td class="mono">${esc(r.code)}</td><td>${esc(r.name)}</td><td>${esc(x.name)}</td><td>${esc(x.subject)}</td><td>${st}</td><td style="text-align:center">${d.arcN || ''}</td><td>${tasks.map(z => esc(z.title) + (z.archived ? ' <span class="pill p-gray">archivada</span>' : '')).join('<br>') || '—'}</td><td>${esc(fmtDate(t.avail)) || '—'}</td><td style="white-space:nowrap"><b style="color:${late ? '#b3261e' : 'var(--ink)'}">${esc(fmtDate(t.due)) || '—'}</b>${late ? ' <span class="pill p-bad">vencida</span>' : ''}</td></tr>`;
    }).join('');
    $('#domsec').innerHTML = `<h2 style="margin-top:6px">Clases de Dominio</h2><p class="hint" style="margin-top:-6px">Dominio 1 = Lenguaje · Dominio 19 = Matemáticas. Duplicado = la clase tiene 2 o más tareas de Dominio activas. Archivadas = tareas de Dominio que están en el filtro "Archivado" de Kira. Las fechas son de la tarea activa.</p>
      <div style="margin-bottom:8px;display:flex;gap:8px;align-items:center;flex-wrap:wrap">${pendLoad.length ? `<button id="domload">Cargar fechas de Dominio (${pendLoad.length} CE)</button><span id="domlmsg" class="hint" style="margin:0"></span>` : ''}<button id="domcsv">Dominio (CSV)</button>${all.some(({ x }) => (x.domTasks || []).some(t => t.raw)) ? `<button id="domdiag" class="hidden" title="Copia solo los nombres de los campos y fechas de las tareas de una clase de Dominio (sin datos de personas)">Copiar datos de Dominio para Claude</button>` : ''}</div>
      <div style="overflow-x:auto;max-height:420px;overflow-y:auto;margin-bottom:14px"><table><thead><tr><th>Código</th><th>Centro escolar</th><th>Clase</th><th>Materia</th><th>Estado</th><th>Archivadas</th><th>Tarea</th><th>Desbloqueo</th><th>Vencimiento</th></tr></thead><tbody>${rows}</tbody></table></div>`;
    const b = $('#domload'); if (b) b.onclick = async () => { b.disabled = true; let d = 0, k = 0;
      const w = async () => { while (k < pendLoad.length) { const r = pendLoad[k++]; try { await loadDominio(r); } catch (e) {} d++; $('#domlmsg').textContent = `Cargando… ${d}/${pendLoad.length} CE`; } };
      await Promise.all([w(), w()]); render(); };
    const dg = $('#domdiag'); if (dg) dg.onclick = async () => {
      const forma = (o, d = 0) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k, Array.isArray(v) ? (v.length && v[0] && typeof v[0] === 'object' && d < 3 ? ['lista de ' + v.length, forma(v[0], d + 1)] : '[lista ' + v.length + ']') : v && typeof v === 'object' ? (d < 3 ? forma(v, d + 1) : 'objeto') : (/date|at$|time|due|avail|start|end|lock|status|state|archiv|open|close|publish|visib|hidden|active|deleted/i.test(k) ? v : typeof v)]));
      const pick = all.find(({ x }) => domState(x).st === 'Duplicado') || all.find(({ x }) => x.archCount && (x.domTasks || []).some(t => t.raw)) || all.find(({ x }) => (x.domTasks || []).some(t => t.raw));
      const x = pick && pick.x;
      const txt = JSON.stringify({ clase: x && x.name, nivel_superior: x && x.domTop, tareas: x ? (x.domTasks || []).filter(t => t.raw).map(t => ({ ruta: t.path, campos: forma(t.raw), entrada_de_esta_clase: t.classEntry ? forma(t.classEntry) : null })) : [], cursos_asignados: x ? (x.items || []).filter(it => it.rawItem).map(it => forma(it.rawItem)) : [], tareas_en_kira: x && x.tareas, detalle_tarea: x && x.detailRaw ? forma(x.detailRaw) : null }, null, 1);
      try { await navigator.clipboard.writeText(txt); dg.textContent = 'Copiado: pégalo en el chat con Claude'; } catch (e) { prompt('Copia este texto y pégalo en el chat con Claude:', txt); }
    };
    $('#domcsv').onclick = () => {
      const L = [['Código', 'Centro escolar', 'Organización', 'Clase', 'Dominio', 'Materia', 'Estado', 'Tareas activas', 'Tareas archivadas', 'Tarea', 'Desbloqueo', 'Vencimiento']];
      for (const { r, x } of all) { const d = domState(x), t = d.act[0] || (x.domTasks || [])[0] || {}; L.push([r.code, r.name, r.org || '', x.name, x.dom, x.subject, d.st, d.act.length, d.arcN, (x.domTasks || []).map(z => z.title + (z.archived ? ' (archivada)' : '')).join(' | '), fmtDate(t.avail), fmtDate(t.due)]); }
      downloadCSV(L, 'dominio_kira');
    };
  }
  // Detalle de clases de un CE (se arma solo al abrirlo, para que la página no se ponga pesada con cientos de CE)
  const detInner = (r, i) => `${r.rows.length ? `<div><table class="dt"><colgroup><col style="width:190px"><col style="width:60px"><col style="width:105px"><col style="width:100px"><col style="width:50px"><col style="width:82px"><col><col style="width:175px"><col style="width:95px"><col style="width:95px"></colgroup><thead><tr><th>Clase</th><th>Grado</th><th>Materia</th><th>Sección</th><th>Est.</th><th title="Estudiantes invitados que aún no acceden">Invitados</th><th>Cursos que ya tiene</th><th>Tareas</th><th title="Tareas archivadas en Kira (filtro Archivado)">Archivadas</th><th></th></tr></thead><tbody>
        ${r.rows.map(x => `<tr><td>${esc(x.name)}</td><td>${x.grade ?? '?'}</td><td>${esc(x.subject)}</td><td>${esc(x.section)} ${esc(x.block || '')}</td><td>${x.students ?? ''}</td><td id="inv-${esc(x.classId)}">${invCell(x)}</td><td>${itemsTxt(x)}</td><td>${pillS(x)}${x.st === 'pend' || x.st === 'nocurso' ? `<div class="hint">Le falta: ${esc(x.target || 'grado desconocido')}</div>` : ''}</td><td style="text-align:center">${archCell(x)}</td>
          <td>${x.st === 'pend' ? `<button class="a-cls" data-code="${esc(r.code)}" data-cls="${esc(x.classId)}">Asignar</button>` : ''}</td></tr>`).join('')}
        </tbody></table></div><div id="invsum${i}" style="margin-top:6px">${invSummary(r)}</div>
        <div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap;align-items:center"><b style="font-size:13px">Descargar matrícula:</b><button class="mat" data-code="${esc(r.code)}" data-role="student">Matrícula estudiantes (CSV)</button><button class="mat" data-code="${esc(r.code)}" data-role="teacher">Matrícula docentes (CSV)</button><span class="hint" id="matmsg-${esc(r.code)}" style="margin:0"></span></div>` : '<span class="hint">Sin clases activas.</span>'}`;
  function bindDet(box) {
    box.querySelectorAll('button.a-cls').forEach(b => b.onclick = ev => { ev.stopPropagation(); prepareAssign({ codes: [b.dataset.code], classId: b.dataset.cls }); });
    box.querySelectorAll('button.mat').forEach(b => b.onclick = ev => { ev.stopPropagation(); const r = results.find(z => z.code === b.dataset.code); if (r) matricula(r, b.dataset.role); });
  }
  // Tabla: estudiantes invitados (sin acceder) separados por sección
  function invBySection(list) {
    const rows = [], notes = [];
    const notLoaded = list.filter(r => r.people && r.people.sI && !r.invDone);
    if (notLoaded.length) return `<h2 style="margin-top:6px">Estudiantes invitados por sección</h2><p class="hint" style="margin-top:-6px">No se cargan solas para que la revisión sea más rápida. También se cargan al abrir un CE.</p>
      <div style="margin-bottom:14px;display:flex;gap:10px;align-items:center"><button id="loadinv">Cargar invitados por sección (${notLoaded.length} CE con invitados)</button><span id="loadinvmsg" class="hint" style="margin:0"></span></div>`;
    for (const r of list) {
      if (!r.people || !r.people.sI) continue;
      const cls = r.rows.filter(x => x.inv && !x.inv.err && x.inv.inv > 0);
      const known = r.rows.filter(x => x.inv && !x.inv.err && x.inv.tot != null);
      if (!known.length) { notes.push(`<li><span class="mono">${esc(r.code)}</span> ${esc(r.name)}: ${r.people.sI} invitado(s) en el CE, pero Kira no devolvió las listas por sección.</li>`); continue; }
      const inCls = new Set(); cls.forEach(x => x.inv.names.forEach(n => inCls.add(n)));
      if (inCls.size < r.people.sI) notes.push(`<li><span class="mono">${esc(r.code)}</span> ${esc(r.name)}: ${r.people.sI - inCls.size} estudiante(s) invitado(s) no están inscritos en ninguna sección.</li>`);
      cls.sort((a, b) => (a.grade ?? 99) - (b.grade ?? 99) || String(a.name).localeCompare(String(b.name), 'es'));
      cls.forEach((x, k) => rows.push(`<tr><td class="mono">${k ? '' : esc(r.code)}</td><td>${k ? '' : esc(r.name)}</td><td>${esc(x.name)}</td><td style="text-align:right"><b style="color:#9a5b00">${x.inv.inv}</b></td><td style="text-align:right;white-space:nowrap">${x.inv.tot != null ? `<b style="color:#9a5b00">${x.inv.inv}</b> de ${x.inv.tot}` : '—'}</td><td style="text-align:right"><b style="color:#1f7a4d">${x.inv.tot != null ? x.inv.tot - x.inv.inv : '—'}</b></td>
        <td><details><summary style="cursor:pointer;color:var(--accent)">Ver quiénes</summary><ol style="margin:6px 0 0 18px;padding:0">${x.inv.names.map(n => `<li>${esc(n)}</li>`).join('')}</ol></details></td></tr>`));
    }
    const head = `<h2 style="margin-top:6px">Estudiantes invitados por sección</h2><p class="hint" style="margin-top:-6px">Solo se muestran las secciones que tienen estudiantes invitados que aún no acceden.</p>`;
    if (!rows.length && !notes.length) return head + '<p class="hint" style="margin-bottom:14px">No hay estudiantes invitados sin acceder en ninguna sección.</p>';
    return head + (rows.length ? `<div style="overflow-x:auto;margin-bottom:10px"><table><thead><tr><th>Código</th><th>Centro educativo</th><th>Sección (clase)</th><th style="text-align:right">Invitados</th><th style="text-align:right" title="Invitados de la sección sobre el total de estudiantes de la sección">Invitados / total</th><th style="text-align:right" title="Estudiantes de la sección que ya accedieron (total − invitados)">Ya accedieron</th><th>Estudiantes invitados</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>` : '') + (notes.length ? `<ul class="hint" style="margin:0 0 14px 18px">${notes.join('')}</ul>` : '');
  }

  // ---------- Flujo de asignación ----------
  const dlg = { el: $('#dlg'), t: $('#dlgT'), c: $('#dlgC'), f: $('#dlgF') };
  const closeDlg = () => dlg.el.classList.add('hidden');
  function openDlg(title, html, buttons) {
    dlg.t.textContent = title; dlg.c.innerHTML = html; dlg.f.innerHTML = '';
    for (const b of buttons) { const e = document.createElement(b.tag || 'button'); if (b.html) e.innerHTML = b.html; else e.textContent = b.text; if (b.cls) e.className = b.cls; if (b.id) e.id = b.id; if (b.onclick) e.onclick = b.onclick; if (b.disabled) e.disabled = true; if (b.style) e.style.cssText = b.style; dlg.f.appendChild(e); }
    dlg.el.classList.remove('hidden');
  }
  const courseTitle = z => `${z.subject} Grado ${z.grade}`;

  const reReview = async r => {
    for (const x of r.rows || []) taskCache.delete(x.classId); // tareas nuevas de Kira, no las de la revisión anterior
    const x = await reviewSchool(r.code, r.schoolIds.map((id, k) => ({ schoolId: id, name: r.name, orgId: (r.orgIds || [])[k] }))); if (!x.org) x.org = r.org; return x;
  };
  // Reemplaza el CE en la lista por su nueva revisión (mezclarlos dejaba marcas viejas como "archivadas ya contadas")
  const refreshResult = async r => { const x = await reReview(r); const i = results.indexOf(r); if (i >= 0) results[i] = x; return x; };
  let busy = false;
  $('#assign').onclick = () => prepareAssign({});

  // scope: {} = todo · {codes:[x]} = una escuela · {codes:[x], classId} = una clase
  async function prepareAssign(scope) {
    if (busy) return; busy = true;
    const btn = $('#assign'); btn.disabled = true;
    const inScope = r => !scope.codes || scope.codes.includes(r.code);
    const label = scope.classId ? 'esta clase' : scope.codes ? 'esta escuela' : 'todo lo pendiente';
    msg($('#amsg'), `Preparando (${label}): volviendo a revisar en Kira qué cursos tiene cada clase…`);
    const done = () => { busy = false; btn.disabled = false; };
    try {
      // 1) Volver a revisar justo antes de asignar (evita duplicados)
      const targets = results.filter(r => inScope(r) && r.pend.length && r.schoolIds && r.schoolIds.length);
      for (const r of targets) await refreshResult(r);
      render();
      // 2) Armar el plan por curso (solo clases a las que les falta su curso)
      const groups = {}, missing = [];
      let skipped = 0;
      for (const r of results.filter(inScope)) {
        for (const z of r.rows) {
          if (scope.classId && z.classId !== scope.classId) continue;
          if (z.st === 'ok' || z.st === 'dup') { if (scope.classId) skipped++; continue; }
          if (z.st === 'nocurso') { missing.push(`${r.code}: ${z.name} → no existe el curso "${z.target || 'grado desconocido'}"`); continue; }
          if (z.st !== 'pend') continue;
          const course = z.course;
          (groups[course.id] ||= { course, classIds: [], codes: new Set(), classes: [] });
          groups[course.id].classIds.push(z.classId); groups[course.id].codes.add(r.code); groups[course.id].classes.push(`${r.code} · ${z.name}`);
        }
      }
      const plan = Object.values(groups).sort((a, b) => a.course.title.localeCompare(b.course.title, 'es', { numeric: true }));
      const nClasses = plan.reduce((a, g) => a + g.classIds.length, 0);
      // 3) Trabajos recientes míos (posible trabajo en paralelo)
      let recent = [];
      try { const me = window.__kiraRevisorUser; const since = Date.now() - 60 * 60 * 1000;
        recent = (await listJobs()).filter(j => (!me || j.createdByName === me) && Date.parse(j.createdAt) > since); } catch (e) {}
      let q = null; try { q = await queueStatus(); } catch (e) {}
      const titles = new Set(plan.map(g => g.course.title));
      const samePend = q ? q.pend.filter(j => titles.has(j.title)) : [];
      msg($('#amsg'), '');
      if (!plan.length) { done(); return openDlg('Nada que asignar', `<p>${skipped ? 'Esta clase ya tiene su curso (Kira diría "Este recurso ya está asignado"), así que no se asigna de nuevo.' : 'Después de volver a revisar, no hay clases a las que les falte su curso.'}</p>${missing.length ? '<div class="alert">' + missing.map(esc).join('<br>') + '</div>' : ''}`, [{ text: 'Cerrar', onclick: closeDlg }]); }
      const oneClass = scope.classId && plan.length === 1 && plan[0].classIds.length === 1;
      const html = `
        <div class="alert"><b>Esto asigna cursos reales en Kira.</b> Los maestros los verán como tareas. Revisa la lista antes de confirmar.</div>
        <p>${oneClass ? `Clase: <b>${esc(plan[0].classes[0])}</b><br>Curso: <b>${esc(plan[0].course.title)}</b>` : `<b>${plan.length}</b> curso(s) → <b>${nClasses}</b> clase(s) en <b>${new Set(plan.flatMap(g => [...g.codes])).size}</b> CE.`}</p>
        <p class="hint">Solo se incluyen clases a las que les falta su curso. Las que ya lo tienen se omiten (equivale a "Cancelar" en el aviso de Kira), y nunca se usa "Asignar de todos modos".</p>
        ${oneClass ? '' : `<table><thead><tr><th>Curso</th><th>Clases</th><th>CE</th></tr></thead><tbody>
        ${plan.map(g => `<tr><td>${esc(g.course.title)}</td><td>${g.classes.map(esc).join('<br>')}</td><td class="mono">${[...g.codes].join(', ')}</td></tr>`).join('')}
        </tbody></table>`}
        ${missing.length ? `<div class="alert" style="margin-top:10px"><b>No se asignarán:</b><br>${missing.map(esc).join('<br>')}</div>` : ''}
        ${queueAlert(q)}${samePend.length ? `<div class="alert" style="margin-top:10px"><b>Ya hay ${samePend.length} trabajo(s) pendiente(s) en Kira con estos mismos cursos</b> (${[...new Set(samePend.map(j => j.title))].slice(0, 6).map(esc).join(', ')}). Si son de estas clases, al asignar de nuevo podrían quedar duplicados: mejor espera a que Kira los procese y vuelve a revisar.</div>` : ''}
        ${recent.length ? `<div class="alert" style="margin-top:10px"><b>Tienes ${recent.length} trabajo(s) de asignación en la última hora.</b> Si estás asignando lo mismo en otra ventana, cancela.<br>${recent.slice(0, 8).map(j => esc(`${j.title} · ${j.status} · ${j.processedClasses}/${j.totalClasses} · ${new Date(j.createdAt).toLocaleTimeString()}`)).join('<br>')}</div>` : ''}
        <label style="display:flex;gap:8px;align-items:center;margin-top:12px;font-weight:600"><input type="checkbox" id="ok"> Revisé la lista y quiero asignar estos cursos</label>`;
      openDlg(oneClass ? 'Confirmar asignación de una clase' : 'Confirmar asignación', html, [
        { text: 'Cancelar', onclick: () => { closeDlg(); done(); } },
        { text: oneClass ? 'Asignar a esta clase' : `Asignar ${plan.length} curso(s) a ${nClasses} clase(s)`, cls: 'warn', id: 'go', disabled: true, onclick: () => runAssign(plan).finally(done) }
      ]);
      root.querySelector('#ok').onchange = e => { root.querySelector('#go').disabled = !e.target.checked; };
    } catch (e) { msg($('#amsg'), 'Error preparando la asignación: ' + e.message, 'bad'); done(); }
  }

  async function runAssign(plan) {
    const rowsHtml = () => plan.map(g => `<tr><td>${esc(g.course.title)}</td><td>${g.classIds.length}</td><td>${g.state || 'En cola'}</td></tr>`).join('');
    const paint = (extra = '') => { dlg.c.innerHTML = `<table><thead><tr><th>Curso</th><th>Clases</th><th>Estado</th></tr></thead><tbody>${rowsHtml()}</tbody></table>${extra}`; };
    dlg.t.textContent = 'Asignando…'; dlg.f.innerHTML = ''; paint();
    for (const g of plan) {
      g.state = '<span class="pill p-gray">Enviando…</span>'; paint();
      try {
        const d = await apiSend('POST', '/kira-assignment/v2/bulk-assign', assignBody(g.course, g.classIds));
        g.jobId = d && d.jobId;
        g.state = d && d.status === 'FAILED' ? `<span class="pill p-bad">Falló: ${esc(d.errorMessage || '')}</span>` : '<span class="pill p-info">Procesando…</span>';
        if (d && d.status === 'FAILED') g.done = true;
      } catch (e) { const x = errExplain(e); g.err = x.kind; g.state = `<span class="pill p-bad" title="${esc(e.message)}">${x.kind === 'kira' ? 'Error de Kira (servidor)' : x.kind === 'perm' ? 'Sin permiso' : x.kind === 'slow' ? 'Kira lento / sin respuesta' : x.kind === 'data' ? 'Datos rechazados' : 'Error: ' + esc(e.message)}</span>`; g.errText = x.text; g.done = true; }
      paint();
    }
    // Seguir los trabajos hasta que terminen (máx. ~2 min)
    for (let i = 0; i < 40 && plan.some(g => g.jobId && !g.done); i++) {
      await new Promise(r => setTimeout(r, 3000));
      try {
        const jobs = await listJobs();
        for (const g of plan) if (g.jobId && !g.done) {
          const j = jobs.find(x => x.jobId === g.jobId); if (!j) continue;
          if (j.status === 'DONE') { g.done = true; g.state = `<span class="pill ${j.failedClasses ? 'p-warn' : 'p-ok'}">Hecho ${j.processedClasses}/${j.totalClasses}${j.failedClasses ? ' · ' + j.failedClasses + ' fallidas' : ''}</span>`; }
          else if (j.status === 'FAILED') { g.done = true; g.state = '<span class="pill p-bad">Falló</span>'; }
          else g.state = `<span class="pill p-info">${esc(j.status)} ${j.processedClasses}/${j.totalClasses}</span>`;
        }
      } catch (e) {}
      paint();
    }
    // Verificación final
    paint('<p class="hint">Verificando en Kira…</p>');
    const codes = [...new Set(plan.flatMap(g => [...g.codes]))];
    for (const r of results.filter(x => codes.includes(x.code))) {
      try { await refreshResult(r); } catch (e) {}
    }
    render();
    const sentIds = new Set(plan.flatMap(g => g.classIds));
    const after = results.filter(x => codes.includes(x.code)).flatMap(r => r.rows).filter(x => sentIds.has(x.classId));
    const still = after.filter(x => x.st === 'pend').length, dups = after.filter(x => x.st === 'dup').length;
    dlg.t.textContent = 'Asignación terminada';
    let q2 = null; try { q2 = await queueStatus(); } catch (e) {}
    const kinds = k => plan.filter(g => g.err === k).length, stillPend = plan.filter(g => g.jobId && !g.done).length;
    const diag = [
      kinds('kira') ? `<div class="alert" style="margin-top:10px;background:#fbe4e2;border-color:#b3261e55;color:#7a1c16"><b>${kinds('kira')} curso(s) con error de la plataforma Kira.</b> Kira respondió "error del servidor" (500). No es un error del revisor ni de tus datos: es una falla de Kira. No reintentes de inmediato; espera unos minutos y vuelve a revisar.</div>` : '',
      kinds('perm') ? `<div class="alert" style="margin-top:10px"><b>${kinds('perm')} curso(s) sin permiso.</b> Tu cuenta de Kira no puede asignar en esas clases.</div>` : '',
      kinds('slow') ? `<div class="alert" style="margin-top:10px"><b>${kinds('slow')} curso(s) sin respuesta.</b> Kira está lento o sin conexión.</div>` : '',
      kinds('data') ? `<div class="alert" style="margin-top:10px"><b>${kinds('data')} curso(s) rechazados por Kira.</b> ${esc((plan.find(g => g.err === 'data') || {}).errText || '')}</div>` : '',
      stillPend ? `<div class="alert" style="margin-top:10px"><b>${stillPend} curso(s) aceptados por Kira pero todavía en cola.</b> La plataforma está lenta: se asignarán cuando Kira los procese. No los vuelvas a asignar; revisa en unos minutos.</div>` : '',
      queueAlert(q2)
    ].join('');
    paint(diag + `<p style="margin-top:10px">${still === 0 ? `<span class="pill p-ok">Verificado</span> Las ${after.length} clase(s) enviadas ya tienen su curso.` : `<span class="pill p-warn">Atención</span> ${still} clase(s) aún no muestran su curso. Puede que Kira tarde un poco; vuelve a revisar en un minuto.`}${dups ? ` <span class="pill p-bad">${dups} duplicada(s)</span>` : ''}</p>`);
    dlg.f.innerHTML = ''; const b = document.createElement('button'); b.textContent = 'Cerrar'; b.className = 'p'; b.onclick = () => closeDlg(); dlg.f.appendChild(b);
  }

  function downloadCSV(L, name) {
    const csv = '\ufeff' + L.map(l => l.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = name + '_' + new Date().toISOString().slice(0, 10) + '.csv';
    root.appendChild(a); a.click(); a.remove();
  }
  // Registro: la tabla de centros escolares tal como se ve, con fecha de la revisión
  // Estado de los CE: solo código, centro escolar, organización, estado y clases
  $('#csvest').onclick = () => {
    const L = [['Código', 'Centro escolar', 'Organización', 'Estado', 'Clases']];
    for (const r of results) L.push([r.code, r.name, r.org || '', r.estado, r.rows.length]);
    const csv = '\ufeff' + L.map(l => l.map(v => { v = String(v ?? ''); return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = 'estado_centros_kira_' + new Date().toISOString().slice(0, 10) + '.csv';
    root.appendChild(a); a.click(); a.remove();
  };
  // Acceso de estudiantes por CE (códigos + rango de fechas del último acceso). Solo lectura.
  { const d = new Date(), t = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; $('#accto').value = t; $('#accday').value = t; }
  $('#accmode').onchange = () => { const day = $('#accmode').value !== 'range'; $('#accdaybox').classList.toggle('hidden', !day); $('#accfrombox').classList.toggle('hidden', day); $('#acctobox').classList.toggle('hidden', day); };
  $('#csvacc').onclick = () => {
    const done = (results || []).filter(r => r && r.code).map(r => r.code);
    if (done.length && !$('#acodes').value.trim()) $('#acodes').value = done.join(', ');
    showTab('acc'); $('#t-acc').scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  // Nombre comparable: sin tildes, comillas ni signos (Analítica solo trae el nombre de la escuela, sin código)
  const nameKey = n => String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
  // Analítica de Kira (fotos diarias): adopción por escuela acumulada hasta un día. Solo lectura.
  const adoptionCache = new Map();
  function parseAdoption(it) {
    const flat = {}; const walk = (o, pre, d) => { if (!o || typeof o !== 'object' || d > 2) return; for (const [k, v] of Object.entries(o)) { if (v && typeof v === 'object' && !Array.isArray(v)) walk(v, pre + k + '.', d + 1); else flat[pre + k] = v; } }; walk(it, '', 0);
    const ids = new Set(Object.entries(flat).filter(([k, v]) => typeof v === 'string' && /(^|\.)(id|schoolId|orgId|organizationId|schoolOrgId)$/i.test(k)).map(([, v]) => v));
    const nameV = Object.entries(flat).find(([k, v]) => typeof v === 'string' && /name/i.test(k));
    const codeV = Object.entries(flat).find(([k, v]) => /code/i.test(k) && v != null && v !== '');
    const code = codeV ? String(codeV[1]).trim() : codeOf({ name: nameV ? nameV[1] : '' });
    const num = re => { const e = Object.entries(flat).find(([k, v]) => typeof v === 'number' && re(k)); return e ? e[1] : null; };
    const stu = k => /student/i.test(k);
    const acc = num(k => stu(k) && /(adopt|active|access|login|logged|engaged|onboard)/i.test(k) && !/(pct|percent|rate|ratio)/i.test(k));
    const reg = num(k => stu(k) && /(total|count|enrol|regist|roster|users?$|students$)/i.test(k) && !/(adopt|active|access|login|logged|engaged|onboard|pct|percent|rate|ratio|inactive)/i.test(k));
    let pct = num(k => stu(k) && /(pct|percent|rate|ratio)/i.test(k)); if (pct != null && pct > 1) pct = pct / 100;
    const stf = k => /(staff|teacher)/i.test(k);
    const tAcc = num(k => stf(k) && /(adopt|active|access|login|logged)/i.test(k) && !/(pct|percent|rate|ratio)/i.test(k));
    const tReg = num(k => stf(k) && /(total|count)/i.test(k) && !/(adopt|active|access|login|logged|pct|percent|rate|ratio)/i.test(k));
    return { ids, code, name: nameV ? nameV[1] : '', reg, acc, pct, tReg, tAcc, keys: Object.keys(flat) };
  }
  const ymdOf = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const daysBefore = (day, n) => ymdOf(new Date(new Date(day + 'T12:00:00').getTime() - n * 864e5));
  // Kira acepta como máximo 365 días por consulta: el acumulado es del último año hasta ese día
  async function adoptionAt(day, onPage, start) {
    start = start || daysBefore(day, 364); const ck = start + '|' + day;
    if (adoptionCache.has(ck)) return adoptionCache.get(ck);
    const items = []; const size = 500; let first = 0, total = null, raw0 = null;
    for (let page = 0; page < 300; page++) {
      const d = await apiGet(`/analytics/orgs/${ORG}/adoption-by-school`, [['timeRangeStart', start], ['timeRangeEnd', day], ['page', String(page)], ['pageSize', String(size)], ['sortBy', 'STUDENT_ADOPTION_PCT'], ['sortDir', 'DESC']]);
      if (page === 0) raw0 = d;
      const list = Array.isArray(d) ? d : (d && (d.rows || d.items || d.schools || d.content || d.data || d.results)) || (d && Object.values(d).find(v => Array.isArray(v))) || [];
      if (d && !Array.isArray(d)) { const t = d.total ?? d.totalCount ?? d.totalItems ?? d.totalElements ?? d.totalSchools ?? (d.pagination && (d.pagination.total ?? d.pagination.totalItems)); if (typeof t === 'number') total = t; }
      if (!list.length) break;
      if (!first) first = list.length;
      items.push(...list); if (onPage) onPage(items.length, total);
      if ((total != null && items.length >= total) || (d && d.hasMore === false) || list.length < first) break;
    }
    const parsed = items.map(parseAdoption);
    const res = { parsed, byId: new Map(), byCode: new Map(), byName: new Map(), sample: parsed[0] ? parsed[0].keys : [], total, first, raw: items.slice(0, 2), top: raw0 && !Array.isArray(raw0) ? Object.keys(raw0) : [], start, day };
    for (const p of parsed) { p.ids.forEach(id => res.byId.set(id, p)); if (p.code) res.byCode.set(p.code, p); const nk = nameKey(p.name); if (nk) { if (!res.byName.has(nk)) res.byName.set(nk, []); res.byName.get(nk).push(p); } }
    adoptionCache.set(ck, res); return res;
  }
  // Escoge en Analítica la fila de cada escuela (Analítica no trae código: se busca por nombre; si hay nombres repetidos, la de total más parecido)
  const closest = (list, target) => list.length <= 1 || target == null ? list[0] : list.slice().sort((a, b) => Math.abs((a.reg || 0) - target) - Math.abs((b.reg || 0) - target))[0];
  $('#accgo').onclick = async () => {
    const codes = [...new Set(($('#acodes').value.match(/\d{3,6}/g) || []))];
    if (!codes.length) return msg($('#accmsg'), 'Escribe al menos un código.', 'bad');
    const mode = $('#accmode').value, daily = mode === 'daily', dayMode = mode !== 'range', dv = $('#accday').value;
    if (dayMode && !dv) return msg($('#accmsg'), 'Escoge el día.', 'bad');
    const fv = daily ? dv : dayMode ? '' : $('#accfrom').value, tv = dayMode ? dv : $('#accto').value;
    const lo = fv ? new Date(fv + 'T00:00:00').getTime() : -Infinity, hi = tv ? new Date(tv + 'T23:59:59.999').getTime() : Infinity;
    if (lo > hi) return msg($('#accmsg'), 'La fecha "desde" es mayor que "hasta".', 'bad');
    let approx = false;
    const btn = $('#accgo'); btn.disabled = true;
    const cache = new Map((results || []).filter(r => r && r.people && Array.isArray(r.people.sLast)).map(r => [r.code, r]));
    // Días: Analítica de Kira. Acumulado = último año hasta ese día; Diario = solo ese día
    let anaCum = null, anaDay = null, anaErr = '';
    if (dayMode) {
      try {
        const cb = lbl => (c, t) => msg($('#accmsg'), `Leyendo Analítica de Kira (${lbl})… ${c}${t ? ' de ' + t : ''} escuelas`);
        anaCum = await adoptionAt(dv, cb('estudiantes que han entrado'));
        if (daily) anaDay = await adoptionAt(dv, cb('estudiantes que entraron el ' + dv), dv);
        if (!anaCum.parsed.length) { anaErr = 'Analítica no devolvió escuelas'; anaCum = anaDay = null; }
      } catch (e) { anaErr = e.message; anaCum = anaDay = null; }
    }
    const pickCum = (sc, target) => { const out = new Set(); for (const x of sc || []) { const byId = anaCum.byId.get(x.schoolId) || anaCum.byId.get(x.orgId); if (byId) { out.add(byId); continue; } const c = anaCum.byName.get(nameKey(x.name)) || []; const one = closest(c, target); if (one) out.add(one); } return [...out].filter(p => p.acc != null); };
    await prep(codes, $('#accmsg'));
    const out = new Map(), notFound = [], failed = []; let k = 0, n = 0;
    const work = async () => { while (k < codes.length) { const code = codes[k++];
      try {
        let r = cache.get(code); const sc = await findSchools(code);
        if (!sc.length && !r) { notFound.push(code); continue; }
        let rowsA = [];
        if (anaCum) {
          const names = (sc || []).map(x => anaCum.byName.get(nameKey(x.name)) || []);
          const ambiguous = names.some(l => l.length > 1);
          // Solo si hay nombres repetidos se lee la lista de la escuela para saber cuál es
          if (ambiguous && !r) { const people = []; for (const o of [...new Set(sc.map(x => x.orgId).filter(Boolean))]) people.push(...await getPeople(o)); r = { code, name: sc[0].name || '', people: countPeople(people, code) }; }
          rowsA = pickCum(sc, r && r.people ? r.people.sU / Math.max(1, sc.length) : null);
        }
        if (!rowsA.length && !r) { const people = []; for (const o of [...new Set(sc.map(x => x.orgId).filter(Boolean))]) people.push(...await getPeople(o)); r = { code, name: sc[0].name || '', people: countPeople(people, code) }; }
        let a = null;
        if (rowsA.length) {
          const S = (L, f) => L.reduce((t, p) => t + (p[f] || 0), 0);
          a = { reg: S(rowsA, 'reg'), cum: S(rowsA, 'acc'), tReg: S(rowsA, 'tReg'), tCum: S(rowsA, 'tAcc'), hasT: rowsA.some(p => p.tAcc != null) };
          if (anaDay) { const dRows = rowsA.map(p => closest(anaDay.byName.get(nameKey(p.name)) || [], p.reg)).filter(Boolean); a.day = S(dRows, 'acc'); a.tDay = S(dRows, 'tAcc'); }
        }
        out.set(code, { code, name: (r && r.name) || (sc[0] && sc[0].name) || '', people: r ? r.people : null, ana: a });
      } catch (e) { failed.push(code); }
      finally { n++; msg($('#accmsg'), `Leyendo escuelas… ${n}/${codes.length} CE`); } } };
    await Promise.all([work(), work(), work(), work()]);
    btn.disabled = false;
    const rows = codes.filter(c => out.has(c)).sort((a, b) => (parseInt(a, 10) || 0) - (parseInt(b, 10) || 0)).map(c => out.get(c));
    if (!rows.length) return msg($('#accmsg'), 'No se obtuvieron datos' + (notFound.length ? ` · no encontrados: ${notFound.join(', ')}` : '') + (failed.length ? ` · con error: ${failed.join(', ')}` : ''), 'bad');
    const L = [['Código', 'Escuela', 'Base', 'Accedieron', 'Porcentaje', 'Extra', 'DocBase', 'DocAcc', 'DocPct']];
    const inR = a => (a || []).filter(t => t >= lo && t <= hi).length, frac = (a, b) => b ? Math.round(10000 * a / b) / 10000 : 0;
    const cum = (first, last, A) => { const f = first || []; if (!f.length) return A || 0; return f.filter(t => { if (t) return t <= hi; approx = true; return true; }).length; };
    
    let fromAna = 0;
    for (const r of rows) { const P = r.people || {}, A = r.ana;
      if (dayMode && A && (!daily || A.day != null)) {
        fromAna++;
        // Diario: entraron ese día ÷ los que ya han entrado (como el reporte de Analítica). Acumulado: han entrado ÷ registrados
        if (!A.hasT) { A.tReg = P.tU || 0; A.tCum = P.tA || 0; A.tDay = inR(P.tLast); }
        if (daily) L.push([r.code, r.name, A.cum, A.day, frac(A.day, A.cum), A.reg, A.tCum, A.tDay, frac(A.tDay, A.tCum)]);
        else L.push([r.code, r.name, A.reg, A.cum, frac(A.cum, A.reg), P.sI ?? '', A.tReg, A.tCum, frac(A.tCum, A.tReg)]);
        continue;
      }
      const u = P.sU || 0, tu = P.tU || 0;
      if (daily) { const base = P.sA || 0, tb = P.tA || 0, ac = inR(P.sLast), ta = inR(P.tLast); L.push([r.code, r.name, base, ac, frac(ac, base), u, tb, ta, frac(ta, tb)]); }
      else { const ac = dayMode ? cum(P.sFirst, P.sLast, P.sA) : inR(P.sLast), ta = dayMode ? cum(P.tFirst, P.tLast, P.tA) : inR(P.tLast); L.push([r.code, r.name, u, ac, frac(ac, u), P.sI ?? '', tu, ta, frac(ta, tu)]); }
    }
    const toCsv = T => '﻿' + T.map(l => l.map(v => { v = String(v ?? ''); return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }).join(',')).join('\r\n');
    const suf = daily ? `diario_${dv}` : dayMode ? `acumulado_al_${dv}` : `por_fechas_${fv || 'inicio'}_a_${tv || 'hoy'}`;
    // Dos documentos separados: estudiantes y docentes
    const hS = daily ? ['Código', 'Escuela', 'Estudiantes', 'Estudiantes con Acceso', 'Porcentaje de Acceso', 'Estudiantes registrados'] : ['Código', 'Escuela', 'Registrados', 'Accedieron', 'Porcentaje de Acceso', 'Estudiantes invitados'];
    const hT = daily ? ['Código', 'Escuela', 'Docentes', 'Docentes con Acceso', 'Porcentaje de Acceso'] : ['Código', 'Escuela', 'Docentes registrados', 'Docentes que accedieron', 'Porcentaje de Acceso'];
    const LS = [hS].concat(L.slice(1).map(l => [l[0], l[1], l[2], l[3], l[4], l[5]]));
    const LT = [hT].concat(L.slice(1).map(l => [l[0], l[1], l[6], l[7], l[8]]));
    const dl = (T, name) => { const el = document.createElement('a'); el.href = URL.createObjectURL(new Blob([toCsv(T)], { type: 'text/csv;charset=utf-8' })); el.download = name; root.appendChild(el); el.click(); el.remove(); };
    $('#accdl').classList.remove('hidden'); $('#accdlt').classList.remove('hidden');
    $('#accdl').onclick = () => dl(LS, `acceso_estudiantes_${suf}.csv`);
    $('#accdlt').onclick = () => dl(LT, `acceso_docentes_${suf}.csv`);
    // Vista en pantalla, como el reporte de adopción de Kira
    const body = L.slice(1), sum = i => body.reduce((a, l) => a + (+l[i] || 0), 0);
    const bar = f => { const p = Math.round(1000 * f) / 10, c = p >= 90 ? '#1f8a4c' : p >= 60 ? '#b7791f' : '#c0392b'; return `<div style="display:flex;align-items:center;gap:8px"><div style="flex:1;min-width:70px;height:8px;background:var(--gray-bg);border-radius:4px;overflow:hidden"><div style="width:${Math.min(100, p)}%;height:100%;background:${c}"></div></div><b style="min-width:52px;text-align:right">${p}%</b></div>`; };
    const sU = sum(2), sA = sum(3), tU = sum(6), tA = sum(7);
    $('#accview').innerHTML = `<div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:8px">
        <div class="card" style="margin:0;padding:10px 14px"><div style="font-size:20px;font-weight:700">${sA.toLocaleString()} / ${sU.toLocaleString()}</div><div class="hint" style="margin:0">${daily ? 'Entraron ese día / han entrado' : 'Estudiantes que accedieron'} · ${sU ? Math.round(1000 * sA / sU) / 10 : 0}%</div></div>
        <div class="card" style="margin:0;padding:10px 14px"><div style="font-size:20px;font-weight:700">${sum(5).toLocaleString()}</div><div class="hint" style="margin:0">${daily ? 'Estudiantes registrados' : 'Estudiantes invitados (hoy)'}</div></div>
        <div class="card" style="margin:0;padding:10px 14px"><div style="font-size:20px;font-weight:700">${tA.toLocaleString()} / ${tU.toLocaleString()}</div><div class="hint" style="margin:0">Docentes que accedieron · ${tU ? Math.round(1000 * tA / tU) / 10 : 0}%</div></div>
        <div class="card" style="margin:0;padding:10px 14px"><div style="font-size:20px;font-weight:700">${body.length}</div><div class="hint" style="margin:0">CE · ${daily ? 'entraron el ' + esc(dv) : dayMode ? 'acumulado al ' + esc(dv) : 'último acceso ' + esc(fv || 'inicio') + ' a ' + esc(tv || 'hoy')}</div></div></div>
      <div style="overflow:auto;max-height:60vh"><table><thead><tr><th>Código</th><th>Escuela</th><th style="text-align:right">${daily ? 'Estudiantes (han entrado)' : 'Registrados'}</th><th style="text-align:right">${daily ? 'Con acceso ese día' : 'Accedieron'}</th><th style="min-width:180px">Acceso estudiantes</th><th style="text-align:right">${daily ? 'Registrados' : 'Invitados'}</th><th style="text-align:right">Docentes</th><th style="min-width:160px">Acceso docentes</th></tr></thead><tbody>
      ${body.map(l => `<tr><td class="mono">${esc(l[0])}</td><td>${esc(l[1])}</td><td style="text-align:right">${l[2]}</td><td style="text-align:right">${l[3]}</td><td>${bar(l[4])}</td><td style="text-align:right">${l[5] || ''}</td><td style="text-align:right">${l[7]} / ${l[6]}</td><td>${bar(l[8])}</td></tr>`).join('')}
      <tr><td></td><td><b>Total</b></td><td style="text-align:right"><b>${sU}</b></td><td style="text-align:right"><b>${sA}</b></td><td>${bar(sU ? sA / sU : 0)}</td><td style="text-align:right"><b>${sum(5)}</b></td><td style="text-align:right"><b>${tA} / ${tU}</b></td><td>${bar(tU ? tA / tU : 0)}</td></tr></tbody></table></div>`;
    const todayStr = (d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`)(new Date());
    const anaNote = !dayMode ? '' : fromAna === rows.length ? ` · todo según Analítica de Kira ${daily ? 'del' : 'al'} ${dv}` : fromAna ? ` · ${fromAna} CE según Analítica ${daily ? 'del' : 'al'} ${dv}; ${rows.length - fromAna} no aparecen en Analítica (se usó la lista de personas)` : ` · Analítica no dio datos (${anaErr || 'formato no reconocido: ' + ((anaCum && anaCum.sample) || []).slice(0, 12).join(', ')}); se usó la lista de personas`;
    msg($('#accmsg'), `Listo: ${rows.length} CE${anaNote}` + (notFound.length ? ` · no encontrados: ${notFound.join(', ')}` : '') + (failed.length ? ` · con error (intenta de nuevo): ${failed.join(', ')}` : ''), notFound.length || failed.length ? 'warn' : 'ok');
  };
  // ---------- Escuelas duplicadas: escuelas sin código y su escuela con código (solo lectura) ----------
  const DUP_STOP = new Set('CENTRO ESCOLAR COMPLEJO EDUCATIVO SCHOOL ESCUELA INSTITUTO NACIONAL EDUCATIONAL COMPLEX DE DEL LA EL LOS LAS Y C E CE ING INGENIERO PROFESOR PROFESORA PBRO PRESBITERO DOCTOR DR GENERAL N OF'.split(' '));
  const DUP_EN = { REPUBLIC: 'REPUBLICA' };
  const dupCore = n => nameKey(String(n || '').replace(/\(.*?\)/g, ' ')).split(' ').filter(t => t && !DUP_STOP.has(t) && !/^\d+$/.test(t)).map(t => DUP_EN[t] || t);
  const lev1 = (a, b) => { if (a === b) return true; if (Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 5) return false; let i = 0, j = 0, d = 0; while (i < a.length && j < b.length) { if (a[i] === b[j]) { i++; j++; continue; } if (++d > 1) return false; if (a.length > b.length) i++; else if (b.length > a.length) j++; else { i++; j++; } } return d + (a.length - i) + (b.length - j) <= 1; };
  const dupSim = (A, B) => { if (!A.length || !B.length) return 0; let m = 0; const used = new Set(); for (const a of A) { const k = B.findIndex((b, i) => !used.has(i) && lev1(a, b)); if (k >= 0) { used.add(k); m++; } } return m / (A.length + B.length - m); };
  async function allSchools(onProg) {
    const first = await apiGet(`/org/${ORG}/schools`, [['pageSize', '100'], ['page', '0']]);
    const total = +first.totalSchools || 0, pages = Math.max(1, Math.ceil(total / 100)), out = [...(first.schools || [])]; let next = 1, done = 1;
    const w = async () => { while (next < pages) { const p = next++; const d = await apiGet(`/org/${ORG}/schools`, [['pageSize', '100'], ['page', String(p)]]); out.push(...(d.schools || [])); done++; if (onProg) onProg(done, pages); } };
    await Promise.all(Array.from({ length: 12 }, w));
    const seen = new Set(); return out.filter(s => !seen.has(s.schoolId) && seen.add(s.schoolId));
  }
  const dupPeople = list => { const by = new Map(); for (const p of list) { const e = String(p.email || '').trim().toLowerCase(); if (!e) continue; const roles = (p.roleMemberships || []).map(r => r.role && r.role.baseRole).filter(Boolean); const o = by.get(e) || { roles: new Set(), acc: false, status: '' }; roles.forEach(x => o.roles.add(x)); o.acc = o.acc || !!p.lastActiveAt; o.status = p.status || o.status; by.set(e, o); } return [...by.entries()].filter(([e]) => !e.endsWith('@clases.edu.sv')).map(([e, o]) => ({ email: e, role: o.roles.has('teacher') ? 'Docente' : o.roles.has('student') ? 'Estudiante' : [...o.roles].join('/'), acc: o.acc, status: o.status })); };
  $('#dupgo').onclick = async () => {
    const btn = $('#dupgo'); btn.disabled = true; $('#dupview').innerHTML = ''; $('#dupdl').classList.add('hidden'); $('#dupdl2').classList.add('hidden');
    try {
      // 1) Archivo de secciones (opcional): % acceso y % tareas por escuela
      let sec = null; const f = $('#dupfile').files && $('#dupfile').files[0];
      if (f) { const rows = parseCSV((await f.text()).replace(/^﻿/, '')); const h = rows[0].map(x => String(x).trim()); const ic = h.indexOf('code'), iN = h.indexOf('school_name'), iA = h.indexOf('student_access_percentage'), iT = h.indexOf('percentage_tasks_completed');
        if (iN >= 0) { sec = new Map(); for (const r of rows.slice(1)) { const k = String(r[ic] || '').trim() || 'N:' + nameKey(r[iN]); const o = sec.get(k) || { cl: 0, a: [], t: [] }; o.cl++; if (iA >= 0 && String(r[iA]).trim() !== '') o.a.push(+r[iA]); if (iT >= 0 && String(r[iT]).trim() !== '') o.t.push(+r[iT]); sec.set(k, o); } } }
      // 2) Todas las escuelas de la organización
      msg($('#dupmsg'), 'Leyendo la lista de escuelas de Kira…');
      const all = await allSchools((d, t) => msg($('#dupmsg'), `Leyendo la lista de escuelas de Kira… ${d}/${t}`));
      const coded = all.filter(s => String(s.code || '').trim()), noCode = all.filter(s => !String(s.code || '').trim() && (!$('#dupall').checked || (s.classesCount || 0) + (s.teachersCount || 0) + (s.studentsCount || 0) > 0));
      const cIdx = coded.map(s => ({ s, core: dupCore(s.name) }));
      // 3) Analítica: estudiantes que han entrado en el último año (acceso de cada escuela)
      let ana = null; try { msg($('#dupmsg'), 'Leyendo Analítica de Kira…'); ana = await adoptionAt(ymdOf(new Date())); } catch (e) {}
      const anaOf = s => { if (!ana) return null; const l = ana.byName.get(nameKey(s.name)) || []; const one = closest(l, s.studentsCount); return one && one.reg ? one : null; };
      // 4) Pareja por nombre y cuentas no @clases
      const out = []; let k = 0, n = 0;
      const work = async () => { while (k < noCode.length) { const d = noCode[k++];
        const m = String(d.name).match(/(?:^|\D)(\d{5})(?!\d)/); const byCode = m ? coded.filter(s => String(s.code).trim() === m[1]) : [];
        const dc = dupCore(d.name); let cands = byCode.map(s => ({ s, sc: 2 }));
        if (!cands.length) cands = cIdx.map(x => ({ s: x.s, sc: dupSim(dc, x.core) })).filter(x => x.sc >= 0.75).sort((a, b) => b.sc - a.sc).slice(0, 4);
        const top = cands.filter(x => x.sc >= (cands[0] ? cands[0].sc : 0) - 1e-9);
        const how = !cands.length ? 'Sin escuela equivalente' : cands[0].sc >= 2 ? 'Código en el nombre' : top.length > 1 ? 'Varias posibles' : cands[0].sc >= 1 ? 'Exacta por nombre' : 'Probable por nombre';
        let non = []; if ((d.teachersCount || 0) + (d.studentsCount || 0) > 0 && d.orgId) { try { non = dupPeople(await getPeople(d.orgId)); } catch (e) { non = null; } }
        out.push({ d, cands, how, non });
        n++; msg($('#dupmsg'), `Revisando escuelas sin código… ${n}/${noCode.length}`); } };
      await Promise.all([work(), work(), work(), work()]);
      out.sort((a, b) => (a.how === 'Sin escuela equivalente') - (b.how === 'Sin escuela equivalente') || String(a.cands[0] ? a.cands[0].s.code : '').localeCompare(String(b.cands[0] ? b.cands[0].s.code : '')));
      // 5) Tabla y reportes
      const pct = v => v == null ? '' : (Math.round(1000 * v) / 10) + '%';
      const mean = a => a && a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
      const anaPct = s => { const a = anaOf(s); return a ? a.acc / a.reg : null; };
      const secOf = s => sec ? (String(s.code || '').trim() ? sec.get(String(s.code).trim()) : sec.get('N:' + nameKey(s.name))) : null;
      const dom = e => e.split('@')[1] || '';
      const flag = e => /yopmail|mailinator|applaudo|test|prueba/i.test(e) ? 'prueba' : /@clas[a-z]*\.|@clases\.edu\.gob/i.test(e) ? 'correo mal escrito' : 'personal';
      const rows = out.map(({ d, cands, how, non }) => {
        const c = cands[0] ? cands[0].s : null, sd = secOf(d), sc = c ? secOf(c) : null;
        const notes = [];
        if (non && non.some(x => flag(x.email) === 'prueba')) notes.push('Cuentas de prueba (' + [...new Set(non.filter(x => flag(x.email) === 'prueba').map(x => dom(x.email)))].join(', ') + ').');
        if (non && non.some(x => flag(x.email) === 'correo mal escrito')) notes.push('Correos @clases mal escritos.');
        if (non && non.some(x => flag(x.email) === 'personal' && x.role === 'Docente')) notes.push('Docente con correo personal.');
        if (non === null) notes.push('No se pudo leer la lista de personas.');
        if (how === 'Varias posibles') notes.push('Confirmar cuál es la escuela correcta.');
        if (!((d.teachersCount || 0) + (d.studentsCount || 0))) notes.push('Sin personas registradas.');
        if (d.googlePlaceId) notes.push('Creada desde Google Maps.');
        return { code: c ? c.code : '', cname: c ? c.name : '', corg: c ? c.parentOrgName : '', dname: d.name, dorg: d.parentOrgName, how, others: cands.slice(1).map(x => `${x.s.code} ${x.s.name}`).join('; '),
          cS: c ? c.studentsCount || 0 : '', cT: c ? c.teachersCount || 0 : '', dS: d.studentsCount || 0, dT: d.teachersCount || 0, cC: c ? c.classesCount || 0 : '', dC: d.classesCount || 0,
          cA: c ? anaPct(c) : null, dA: anaPct(d), cTask: sc ? mean(sc.t) : null, dTask: sd ? mean(sd.t) : null, cSec: sc ? mean(sc.a) : null, dSec: sd ? mean(sd.a) : null,
          non: non || [], notes: notes.join(' '), gmap: !!d.googlePlaceId, created: String(d.createdAt || '').slice(0, 10) };
      });
      const sum = (f) => rows.reduce((a, r) => a + (+r[f] || 0), 0);
      const cnt = {}; rows.forEach(r => cnt[r.how] = (cnt[r.how] || 0) + 1);
      const nonAll = rows.flatMap(r => r.non.map(x => ({ ...x, code: r.code, dname: r.dname, tipo: flag(x.email) })));
      $('#dupview').innerHTML = `<div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:8px">
        <div class="card" style="margin:0;padding:10px 14px"><div style="font-size:20px;font-weight:700">${rows.length}</div><div class="hint" style="margin:0">Escuelas sin código</div></div>
        ${['Exacta por nombre', 'Código en el nombre', 'Probable por nombre', 'Varias posibles', 'Sin escuela equivalente'].filter(k => cnt[k]).map(k => `<div class="card" style="margin:0;padding:10px 14px"><div style="font-size:20px;font-weight:700">${cnt[k]}</div><div class="hint" style="margin:0">${k}</div></div>`).join('')}
        <div class="card" style="margin:0;padding:10px 14px"><div style="font-size:20px;font-weight:700">${sum('dS')} / ${sum('dT')}</div><div class="hint" style="margin:0">Estudiantes / docentes en las sin código</div></div>
        <div class="card" style="margin:0;padding:10px 14px"><div style="font-size:20px;font-weight:700">${nonAll.length}</div><div class="hint" style="margin:0">Cuentas no @clases</div></div></div>
        <div style="overflow:auto;max-height:65vh"><table><thead><tr><th>Código</th><th>Escuela con código</th><th>Escuela sin código</th><th>Coincidencia</th><th style="text-align:right">Est. / doc. (con código)</th><th style="text-align:right">Est. / doc. (sin código)</th><th style="text-align:right">Acceso con código</th><th style="text-align:right">Acceso sin código</th><th>Cuentas no @clases</th><th>Hallazgos</th></tr></thead><tbody>
        ${rows.map(r => `<tr><td class="mono">${esc(r.code)}</td><td>${esc(r.cname)}${r.others ? `<div class="hint">Otras: ${esc(r.others)}</div>` : ''}</td><td>${esc(r.dname)}<div class="hint">${esc(r.dorg || '')}</div></td><td><span class="pill ${({ 'Exacta por nombre': 'p-ok', 'Código en el nombre': 'p-ok', 'Probable por nombre': 'p-info', 'Varias posibles': 'p-warn', 'Sin escuela equivalente': 'p-bad' })[r.how]}">${esc(r.how)}</span></td><td style="text-align:right">${r.cS === '' ? '' : r.cS + ' / ' + r.cT}</td><td style="text-align:right">${r.dS} / ${r.dT}</td><td style="text-align:right">${pct(r.cA)}</td><td style="text-align:right">${pct(r.dA)}</td><td>${r.non.length ? r.non.map(x => `${esc(dom(x.email))} <span class="hint">(${esc(x.role)})</span>`).join('<br>') : ''}</td><td class="hint" style="margin:0">${esc(r.notes)}</td></tr>`).join('')}</tbody></table></div>`;
      const toCsv = T => '﻿' + T.map(l => l.map(v => { v = String(v ?? ''); return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }).join(',')).join('\r\n');
      const dl = (T, name) => { const el = document.createElement('a'); el.href = URL.createObjectURL(new Blob([toCsv(T)], { type: 'text/csv;charset=utf-8' })); el.download = name; root.appendChild(el); el.click(); el.remove(); };
      const L = [['Código', 'Escuela (con código)', 'Organización', 'Escuela duplicada (sin código)', 'Organización duplicada', 'Coincidencia', 'Otras escuelas posibles', 'Estudiantes escuela', 'Docentes escuela', 'Estudiantes duplicada', 'Docentes duplicada', 'Estudiantes ambas', 'Docentes ambas', 'Clases escuela', 'Clases duplicada', '% acceso estudiantes escuela (Analítica, último año)', '% acceso estudiantes duplicada (Analítica, último año)', '% acceso por clase escuela (archivo)', '% acceso por clase duplicada (archivo)', '% tareas completadas escuela (archivo)', '% tareas completadas duplicada (archivo)', 'Cuentas no @clases (duplicada)', 'Dominios no @clases', 'Creada desde Google Maps', 'Fecha de creación duplicada', 'Hallazgos']]
        .concat(rows.map(r => [r.code, r.cname, r.corg, r.dname, r.dorg, r.how, r.others, r.cS, r.cT, r.dS, r.dT, (+r.cS || 0) + r.dS, (+r.cT || 0) + r.dT, r.cC, r.dC, pct(r.cA), pct(r.dA), pct(r.cSec), pct(r.dSec), pct(r.cTask), pct(r.dTask), r.non.length, [...new Set(r.non.map(x => dom(x.email)))].join('; '), r.gmap ? 'Sí' : 'No', r.created, r.notes]));
      const L2 = [['Código', 'Escuela duplicada', 'Correo', 'Rol', 'Ya entró', 'Estado', 'Dominio', 'Tipo']].concat(nonAll.map(x => [x.code, x.dname, x.email, x.role, x.acc ? 'Sí' : 'No', x.status, dom(x.email), x.tipo]));
      $('#dupdl').classList.remove('hidden'); $('#dupdl2').classList.remove('hidden');
      $('#dupdl').onclick = () => dl(L, 'escuelas_duplicadas_kira_' + ymdOf(new Date()) + '.csv');
      $('#dupdl2').onclick = () => dl(L2, 'cuentas_no_clases_duplicadas_' + ymdOf(new Date()) + '.csv');
      msg($('#dupmsg'), `Listo: ${rows.length} escuelas sin código`, 'ok');
    } catch (e) { msg($('#dupmsg'), 'No se pudo completar: ' + e.message, 'bad'); }
    btn.disabled = false;
  };
  // ---------- Roles de docentes (solo lectura) ----------
  const ROL_ES = { 'Teacher': 'Docente', 'Staff': 'Staff', 'Org Admin': 'Administrador', 'Student': 'Estudiante' };
  const ROL_ORDER = ['Docente', 'Staff', 'Administrador', 'Estudiante'];
  const rolName = m => { const n = (m.role && m.role.name) || ''; if (ROL_ES[n]) return ROL_ES[n]; const b = m.role && m.role.baseRole; return b === 'teacher' ? 'Docente' : b === 'student' ? 'Estudiante' : b === 'org_admin' ? 'Administrador' : n || b || ''; };
  const rolSort = a => [...new Set(a)].sort((x, y) => ((ROL_ORDER.indexOf(x) + 1) || 99) - ((ROL_ORDER.indexOf(y) + 1) || 99));
  const rolInfo = (hits, src) => {
    const ms = hits.flatMap(p => p.roleMemberships || []);
    const byRole = {}; for (const m of ms) { const r = rolName(m); (byRole[r] ||= new Set()).add(m.orgName || ''); }
    return { found: true, src, roles: rolSort(Object.keys(byRole)), byRole, orgs: [...new Set(ms.map(m => m.orgName || ''))].filter(Boolean), status: hits.map(p => p.status).filter(Boolean)[0] || '', last: hits.map(p => p.lastActiveAt).filter(Boolean).sort().pop() || '' };
  };
  async function lookupEmail(email) {
    const d = await apiGet(`/org/${ORG}/people`, [['pageSize', '20'], ['page', '0'], ['searchTerm', email]]);
    const hits = ((d && d.people) || []).filter(p => String(p.email || '').trim().toLowerCase() === email);
    if (!hits.length) return { found: false };
    return rolInfo(hits, 'Toda la organización');
  }
  const runRoles = async fast => {
    const btn = $('#rolgo'); $('#rolview').innerHTML = ''; $('#roldl').classList.add('hidden');
    const isMail = e => /^[^@\s,;]+@[^@\s,;]+\.[^@\s,;]+$/.test(e);
    let head = null, rows = [];
    const f = $('#rolfile').files && $('#rolfile').files[0];
    if (f) {
      const T = parseCSV((await f.text()).replace(/^﻿/, '')).filter(r => r.some(x => String(x).trim()));
      head = T[0].map(h => String(h).trim()); const low = head.map(h => h.toLowerCase());
      const iE = low.findIndex(h => h === 'access_teacher_emails' || h === 'email' || h === 'correo' || h === 'correo 1');
      const iE2 = low.findIndex(h => h === 'correo 2' || h === 'email 2' || h === 'correo2');
      if (iE < 0) return msg($('#rolmsg'), 'El archivo necesita una columna de correo (access_teacher_emails, email o correo).', 'bad');
      const iC = low.indexOf('code'), iS = low.indexOf('school_name');
      rows = T.slice(1).map(r => ({ code: iC >= 0 ? String(r[iC] || '').trim() : '', school: iS >= 0 ? r[iS] || '' : '', e1: String(r[iE] || '').split(/[;,]/).map(x => x.trim().toLowerCase()).filter(Boolean), e2: iE2 >= 0 ? String(r[iE2] || '').split(/[;,]/).map(x => x.trim().toLowerCase()).filter(Boolean) : [], raw: r }));
    } else {
      rows = $('#rolpaste').value.split(/\n/).map(l => l.split(/[,;\t ]+/).map(x => x.trim().toLowerCase()).filter(isMail)).filter(l => l.length).map(l => ({ code: '', school: '', e1: [l[0]], e2: l.slice(1), raw: null }));
    }
    if (!rows.length) return msg($('#rolmsg'), 'Carga el CSV o pega al menos un correo.', 'bad');
    const emails = [...new Set(rows.flatMap(r => r.e1.concat(r.e2)).filter(isMail))];
    btn.disabled = true; $('#rolfast').disabled = true; const info = new Map(), bad = []; let toSearch = emails;
    if (fast) {
      // Modo rápido: personas de la escuela de cada docente (roles en esa escuela)
      const codes = [...new Set(rows.map(r => r.code).filter(Boolean))]; let kc = 0, nc = 0; const local = new Map();
      const wc = async () => { while (kc < codes.length) { const c = codes[kc++];
        try { const sc = await findSchools(c); for (const o of [...new Set(sc.map(x => x.orgId).filter(Boolean))]) for (const p of await getPeople(o)) { const e = String(p.email || '').trim().toLowerCase(); if (!e) continue; const fix = { ...p, roleMemberships: (p.roleMemberships || []).map(m => ({ ...m, orgName: m.orgName || (sc[0] && sc[0].name) || '' })) }; (local.get(e) || local.set(e, []).get(e)).push(fix); } } catch (er) {}
        nc++; if (nc % 5 === 0 || nc === codes.length) msg($('#rolmsg'), `Modo rápido: leyendo personas de cada escuela… ${nc}/${codes.length}`); } };
      await Promise.all(Array.from({ length: 6 }, wc));
      const two = new Set(rows.filter(r => r.e2.length).flatMap(r => r.e1.concat(r.e2)));
      for (const e of emails) if (local.has(e) && !two.has(e)) info.set(e, rolInfo(local.get(e), 'Su escuela'));
      toSearch = emails.filter(e => !info.has(e));
    }
    let k = 0, n = 0;
    const work = async () => { while (k < toSearch.length) { const e = toSearch[k++];
      try { info.set(e, await lookupEmail(e)); } catch (er) { bad.push(e); info.set(e, { error: true }); }
      n++; if (n % 5 === 0 || n === toSearch.length) msg($('#rolmsg'), `Buscando correos en toda la organización… ${n}/${toSearch.length}` + (fast ? ` (los demás ya salieron de su escuela)` : '')); } };
    // 8 búsquedas a la vez (Kira tarda ~3 s en cada búsqueda por correo)
    await Promise.all(Array.from({ length: 8 }, work));
    btn.disabled = false; $('#rolfast').disabled = false;
    const desc = list => { const I = list.map(e => [e, info.get(e)]); return {
      roles: rolSort(I.flatMap(([, x]) => x && x.roles || [])).join(', '),
      status: [...new Set(I.map(([, x]) => !x ? '' : x.error ? 'Error al consultar' : !x.found ? 'No existe en Kira' : x.status === 'INVITED' ? 'Invitado' : x.status === 'ACTIVE' ? 'Activo' : x.status))].filter(Boolean).join(' / '),
      orgs: I.flatMap(([, x]) => x && x.byRole ? Object.entries(x.byRole).map(([r, o]) => r + ': ' + [...o].filter(Boolean).join(' | ')) : []).join(' ; '),
      src: [...new Set(I.map(([, x]) => x && x.src).filter(Boolean))].join(' / '),
      found: I.some(([, x]) => x && x.found), missing: I.filter(([, x]) => x && !x.found && !x.error).map(([e]) => e), orgList: I.flatMap(([, x]) => x && x.orgs || []) }; };
    const out = rows.map(r => { const a = desc(r.e1), b = desc(r.e2), obs = [];
      if (r.e1.length && !a.found) obs.push('El correo no existe en Kira');
      if (r.e2.length && !b.found) obs.push('El correo 2 no existe en Kira');
      if (r.e1.length && r.e2.length && a.found && b.found && a.roles !== b.roles) obs.push('Los dos correos tienen roles distintos');
      if (r.e1.length && r.e2.length && a.found && b.found && a.roles === b.roles) obs.push('Los dos correos tienen los mismos roles');
      if (r.school || r.code) { const all = a.orgList.concat(b.orgList); const ok = all.some(o => nameKey(o) === nameKey(r.school) || (r.code && String(o).includes(r.code))); if ((a.found || b.found) && !ok) obs.push('No tiene rol en su escuela (' + (r.code || r.school) + ')'); }
      return { r, a, b, obs: obs.join('. ') }; });
    const C = { emails: emails.length, found: emails.filter(e => info.get(e) && info.get(e).found).length, two: rows.filter(r => r.e2.length).length, diff: out.filter(o => /distintos/.test(o.obs)).length, noSchool: out.filter(o => /su escuela/.test(o.obs)).length };
    const MAX = 1500;
    $('#rolview').innerHTML = `<div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:8px">
      <div class="card" style="margin:0;padding:10px 14px"><div style="font-size:20px;font-weight:700">${C.found} / ${C.emails}</div><div class="hint" style="margin:0">Correos encontrados en Kira</div></div>
      <div class="card" style="margin:0;padding:10px 14px"><div style="font-size:20px;font-weight:700">${C.emails - C.found}</div><div class="hint" style="margin:0">No existen en Kira</div></div>
      <div class="card" style="margin:0;padding:10px 14px"><div style="font-size:20px;font-weight:700">${C.two}</div><div class="hint" style="margin:0">Docentes con dos correos</div></div>
      <div class="card" style="margin:0;padding:10px 14px"><div style="font-size:20px;font-weight:700">${C.diff}</div><div class="hint" style="margin:0">Con roles distintos entre correos</div></div>
      <div class="card" style="margin:0;padding:10px 14px"><div style="font-size:20px;font-weight:700">${C.noSchool}</div><div class="hint" style="margin:0">Sin rol en su escuela</div></div></div>
      <div style="overflow:auto;max-height:65vh"><table><thead><tr><th>Código</th><th>Escuela</th><th>Correo</th><th>Roles</th><th>Estado</th><th>Correo 2</th><th>Roles 2</th><th>Estado 2</th><th>Observaciones</th></tr></thead><tbody>
      ${out.slice(0, MAX).map(o => `<tr><td class="mono">${esc(o.r.code)}</td><td>${esc(o.r.school)}</td><td>${esc(o.r.e1.join(', '))}</td><td title="${esc(o.a.orgs)}"><b>${esc(o.a.roles)}</b></td><td>${esc(o.a.status)}</td><td>${esc(o.r.e2.join(', '))}</td><td title="${esc(o.b.orgs)}"><b>${esc(o.b.roles)}</b></td><td>${esc(o.b.status)}</td><td class="hint" style="margin:0">${esc(o.obs)}</td></tr>`).join('')}</tbody></table></div>${out.length > MAX ? `<p class="hint">En pantalla se muestran ${MAX} de ${out.length}; el CSV trae todos.</p>` : ''}`;
    const L = [['code', 'school_name', 'access_teacher_emails', 'Roles', 'Estado', 'Escuelas con rol', 'correo 2', 'Roles', 'Estado 2', 'Escuelas con rol 2', 'Observaciones', 'Roles leídos de']]
      .concat(out.map(o => [o.r.code, o.r.school, o.r.e1.join('; '), o.a.roles, o.a.status, o.a.orgs, o.r.e2.join('; '), o.b.roles, o.b.status, o.b.orgs, o.obs, [o.a.src, o.b.src].filter(Boolean).join(' / ')]));
    const csv = '﻿' + L.map(l => l.map(v => { v = String(v ?? ''); return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }).join(',')).join('\r\n');
    $('#roldl').classList.remove('hidden');
    $('#roldl').onclick = () => { const el = document.createElement('a'); el.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); el.download = 'roles_docentes_kira_' + ymdOf(new Date()) + '.csv'; root.appendChild(el); el.click(); el.remove(); };
    msg($('#rolmsg'), `Listo: ${C.emails} correos` + (fast ? ` · ${C.emails - toSearch.length} leídos de su escuela (puede faltar el Staff de la organización), ${toSearch.length} buscados en toda la organización` : '') + (bad.length ? ` · ${bad.length} con error (vuelve a intentar)` : ''), bad.length ? 'warn' : 'ok');
  };
  $('#rolgo').onclick = () => runRoles(false);
  $('#rolfast').onclick = () => runRoles(true);
  // ---------- Datos generales: estudiantes por escuela, grado y sección (solo lectura) ----------
  $('#gengo').onclick = async () => {
    const lines = $('#gencodes').value.split(/\n/).map(l => l.trim()).filter(Boolean);
    const list = []; const seenC = new Set();
    for (const l of lines) { const codes = l.match(/\b\d{4,6}\b/g) || []; const bloque = (l.match(/\bB\d{1,3}\b/i) || [''])[0].toUpperCase();
      // Una línea con varios códigos sin bloque: se toman todos
      for (const c of (bloque ? codes.slice(0, 1) : codes)) if (!seenC.has(c)) { seenC.add(c); list.push({ code: c, bloque }); } }
    if (!list.length) return msg($('#genmsg'), 'Escribe al menos un código.', 'bad');
    const withT = $('#genteach').checked, btn = $('#gengo'); btn.disabled = true; $('#gendl').classList.add('hidden'); $('#genview').innerHTML = '';
    await prep(list.map(x => x.code), $('#genmsg'), true);
    const rows = [], summary = [], bad = [], notFound = []; let k = 0, n = 0, clsDone = 0, clsTot = 0;
    const one = async it => {
      const sc = await findSchools(it.code);
      if (!sc.length) { notFound.push(it.code); return; }
      const name = sc[0].name || '';
      const people = []; for (const o of [...new Set(sc.map(x => x.orgId).filter(Boolean))]) people.push(...await getPeople(o));
      const idx = personIndex(people, it.code);
      const cls = await getClasses(sc.map(x => x.schoolId)); clsTot += cls.length;
      const seen = new Set(), out = []; let ci = 0;
      const wc = async () => { while (ci < cls.length) { const x = cls[ci++];
        const cp = partsOfClass({ name: x.name }); const g = /^\d{1,2}$/.test(cp.grado) ? cp.grado : String((String(x.gradeLevel || '').match(/\d+/) || [''])[0]);
        const sec = /^[A-Z]$/i.test(cp.seccion) ? cp.seccion.toUpperCase() : '';
        let raw = null; try { raw = await apiGet(`/class/${x.classId}`, []); /* sin guardar en memoria: pueden ser miles de clases */ } catch (e) { bad.push(it.code + ' / ' + x.name); }
        for (const role of withT ? ['student', 'teacher'] : ['student']) for (const o of raw ? peopleOfClass(raw, role) : []) {
          const u = o.user || {}; const email = String(o.email || u.email || '').trim().toLowerCase();
          const hit = [email, o.userId, o.studentId, o.teacherId, o.id, u.id].filter(Boolean).map(z => idx.get(z)).find(Boolean);
          if (hit && hit.generic) continue;
          const em = email || (hit && hit.email) || ''; const key = role + '|' + em + '|' + g + '|' + sec; if (!em || seen.has(key)) continue; seen.add(key);
          const sp = splitPerson(o); let full = sp.full || (hit && hit.full) || '';
          let nm = ''; if (full.includes(',')) nm = full; else if (full) { const z = splitFullName(full, em); nm = z.last ? `${z.last}, ${z.first}` : z.first; }
          out.push([it.bloque, it.code, name, g, sec, em, nm.toUpperCase(), role === 'teacher' ? 'Docente' : 'Estudiante']);
        }
        clsDone++; } };
      await Promise.all([wc(), wc(), wc(), wc()]);
      out.sort((a, b) => (+a[3] || 99) - (+b[3] || 99) || a[4].localeCompare(b[4]) || (a[7] > b[7] ? -1 : a[7] < b[7] ? 1 : 0) || a[6].localeCompare(b[6], 'es'));
      rows.push(...out);
      const st = out.filter(x => x[7] === 'Estudiante');
      summary.push({ code: it.code, bloque: it.bloque, name, est: new Set(st.map(x => x[5])).size, doc: new Set(out.filter(x => x[7] === 'Docente').map(x => x[5])).size, grados: [...new Set(st.map(x => x[3]).filter(Boolean))].sort((a, b) => a - b).join(', '), secciones: new Set(st.map(x => x[3] + x[4])).size, clases: cls.length });
    };
    const work = async () => { while (k < list.length) { const it = list[k++];
      try { await one(it); } catch (e) { bad.push(it.code); }
      n++; msg($('#genmsg'), `Leyendo escuelas… ${n}/${list.length} · clases ${clsDone}/${clsTot} · ${rows.length} filas`); } };
    await Promise.all([work(), work(), work()]);
    btn.disabled = false;
    const order = new Map(list.map((x, i) => [x.code, i]));
    rows.sort((a, b) => order.get(a[1]) - order.get(b[1]));
    summary.sort((a, b) => order.get(a.code) - order.get(b.code));
    const totE = summary.reduce((t, x) => t + x.est, 0);
    $('#genview').innerHTML = `<div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:8px">
      <div class="card" style="margin:0;padding:10px 14px"><div style="font-size:20px;font-weight:700">${summary.length}</div><div class="hint" style="margin:0">Escuelas</div></div>
      <div class="card" style="margin:0;padding:10px 14px"><div style="font-size:20px;font-weight:700">${totE.toLocaleString()}</div><div class="hint" style="margin:0">Estudiantes</div></div>
      <div class="card" style="margin:0;padding:10px 14px"><div style="font-size:20px;font-weight:700">${rows.length.toLocaleString()}</div><div class="hint" style="margin:0">Filas del archivo</div></div>
      ${notFound.length ? `<div class="card" style="margin:0;padding:10px 14px"><div style="font-size:20px;font-weight:700">${notFound.length}</div><div class="hint" style="margin:0">Códigos no encontrados</div></div>` : ''}</div>
      <div style="overflow:auto;max-height:55vh"><table><thead><tr><th>Bloque</th><th>Código</th><th>Escuela</th><th style="text-align:right">Estudiantes</th>${withT ? '<th style="text-align:right">Docentes</th>' : ''}<th>Grados</th><th style="text-align:right">Secciones</th><th style="text-align:right">Clases</th></tr></thead><tbody>
      ${summary.map(x => `<tr><td>${esc(x.bloque)}</td><td class="mono">${esc(x.code)}</td><td>${esc(x.name)}</td><td style="text-align:right">${x.est}</td>${withT ? `<td style="text-align:right">${x.doc}</td>` : ''}<td>${esc(x.grados)}</td><td style="text-align:right">${x.secciones}</td><td style="text-align:right">${x.clases}</td></tr>`).join('')}</tbody></table></div>`;
    const L = [['grupo_bloque', 'code', 'school_name', 'grade', 'section', 'email', 'nombre_estudiante', 'Tipo']].concat(rows);
    const csv = '﻿' + L.map(l => l.map(v => { v = String(v ?? ''); return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }).join(',')).join('\r\n');
    $('#gendl').classList.remove('hidden');
    $('#gendl').onclick = () => { const el = document.createElement('a'); el.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); el.download = 'datos_generales_kira_' + ymdOf(new Date()) + '.csv'; root.appendChild(el); el.click(); el.remove(); };
    msg($('#genmsg'), `Listo: ${summary.length} escuelas · ${rows.length.toLocaleString()} filas` + (notFound.length ? ` · no encontrados: ${notFound.join(', ')}` : '') + (bad.length ? ` · ${bad.length} con error (vuelve a intentar esas)` : ''), notFound.length || bad.length ? 'warn' : 'ok');
  };
  // ---------- Clases por grupo (solo lectura) ----------
  // Grupo, bloque y departamento de cada CE según la hoja "Datos escalada" (598 CE de G3, G4 y G5)
  const GRUPOS_CE = {"10001":["B3","G3","Ahuachapán"],"10002":["B3","G3","Ahuachapán"],"10011":["B3","G3","Ahuachapán"],"10012":["B3","G3","Ahuachapán"],"10017":["B3","G3","Ahuachapán"],"10019":["B3","G3","Ahuachapán"],"10022":["B3","G3","Ahuachapán"],"10027":["B3","G3","Ahuachapán"],"10032":["B3","G3","Ahuachapán"],"10039":["B3","G3","Ahuachapán"],"10042":["B3","G3","Ahuachapán"],"10048":["B3","G3","Ahuachapán"],"10052":["B3","G3","Ahuachapán"],"10062":["B3","G3","Ahuachapán"],"10074":["B3","G3","Ahuachapán"],"10076":["B3","G3","Ahuachapán"],"10077":["B3","G3","Ahuachapán"],"10079":["B3","G3","Ahuachapán"],"10085":["B3","G3","Ahuachapán"],"10095":["B3","G3","Ahuachapán"],"10099":["B3","G3","Ahuachapán"],"10101":["B3","G3","Ahuachapán"],"10108":["B3","G3","Ahuachapán"],"10109":["B3","G3","Ahuachapán"],"10118":["B3","G3","Ahuachapán"],"10119":["B3","G3","Ahuachapán"],"10122":["B3","G3","Ahuachapán"],"10125":["B3","G3","Ahuachapán"],"10131":["B3","G3","Ahuachapán"],"10134":["B3","G3","Ahuachapán"],"10138":["B3","G3","Ahuachapán"],"10139":["B3","G3","Ahuachapán"],"10141":["B3","G3","Ahuachapán"],"10143":["B3","G3","Ahuachapán"],"10145":["B3","G3","Ahuachapán"],"10147":["B3","G3","Ahuachapán"],"10148":["B3","G3","Ahuachapán"],"10152":["B3","G3","Ahuachapán"],"10155":["B3","G3","Ahuachapán"],"10156":["B3","G3","Ahuachapán"],"10168":["B3","G3","Ahuachapán"],"10169":["B3","G3","Ahuachapán"],"10170":["B3","G3","Ahuachapán"],"10173":["B3","G3","Ahuachapán"],"10176":["B3","G3","Ahuachapán"],"10177":["B3","G3","Ahuachapán"],"10178":["B3","G3","Ahuachapán"],"10187":["B3","G3","Santa Ana"],"10195":["B3","G3","Santa Ana"],"10198":["B3","G3","Santa Ana"],"10201":["B3","G3","Santa Ana"],"10207":["B3","G3","Santa Ana"],"10213":["B3","G3","Santa Ana"],"10220":["B3","G3","Santa Ana"],"10221":["B3","G3","Santa Ana"],"10224":["B3","G3","Santa Ana"],"10229":["B3","G3","Santa Ana"],"10230":["B3","G3","Santa Ana"],"10231":["B3","G3","Santa Ana"],"10243":["B3","G3","Santa Ana"],"10245":["B3","G3","Santa Ana"],"10249":["B3","G3","Santa Ana"],"10250":["B3","G3","Santa Ana"],"10254":["B3","G3","Santa Ana"],"10269":["B3","G3","Santa Ana"],"10270":["B3","G3","Santa Ana"],"10272":["B3","G3","Santa Ana"],"10275":["B3","G3","Santa Ana"],"10278":["B3","G3","Santa Ana"],"10284":["B3","G3","Santa Ana"],"10287":["B3","G3","Santa Ana"],"10288":["B3","G3","Santa Ana"],"10289":["B3","G3","Santa Ana"],"10293":["B3","G3","Santa Ana"],"10295":["B3","G3","Santa Ana"],"10338":["B3","G3","Santa Ana"],"10356":["B3","G3","Santa Ana"],"10358":["B3","G3","Santa Ana"],"10369":["B3","G3","Santa Ana"],"10370":["B3","G3","Santa Ana"],"10374":["B3","G3","Santa Ana"],"10375":["B3","G3","Santa Ana"],"10381":["B3","G3","Santa Ana"],"10382":["B3","G3","Santa Ana"],"10383":["B3","G3","Santa Ana"],"10407":["B3","G3","Santa Ana"],"10408":["B3","G3","Santa Ana"],"10415":["B3","G3","Santa Ana"],"10420":["B3","G3","Santa Ana"],"10428":["B3","G3","Santa Ana"],"10431":["B3","G3","Santa Ana"],"10437":["B3","G3","Santa Ana"],"10439":["B3","G3","Santa Ana"],"10441":["B3","G3","Santa Ana"],"10446":["B3","G3","Santa Ana"],"10448":["B3","G3","Santa Ana"],"10454":["B3","G3","Santa Ana"],"10459":["B3","G3","Santa Ana"],"10461":["B3","G3","Santa Ana"],"10463":["B3","G3","Santa Ana"],"10464":["B3","G3","Santa Ana"],"10466":["B3","G3","Santa Ana"],"10469":["B3","G3","Santa Ana"],"10471":["B3","G3","Santa Ana"],"10496":["B3","G3","Santa Ana"],"10498":["B3","G3","Santa Ana"],"10499":["B3","G3","Santa Ana"],"10500":["B3","G3","Santa Ana"],"10521":["B3","G3","Santa Ana"],"10522":["B3","G3","Santa Ana"],"10524":["B3","G3","Santa Ana"],"10526":["B3","G3","Santa Ana"],"10537":["B3","G3","Santa Ana"],"10541":["B3","G3","Santa Ana"],"10544":["B3","G3","Sonsonate"],"10545":["B3","G3","Sonsonate"],"10548":["B3","G3","Sonsonate"],"10556":["B3","G3","Sonsonate"],"10558":["B3","G3","Sonsonate"],"10559":["B3","G3","Sonsonate"],"10561":["B3","G3","Sonsonate"],"10562":["B3","G3","Sonsonate"],"10563":["B3","G3","Sonsonate"],"10564":["B3","G3","Sonsonate"],"10565":["B3","G3","Sonsonate"],"10566":["B3","G3","Sonsonate"],"10567":["B3","G3","Sonsonate"],"10568":["B3","G3","Sonsonate"],"10569":["B3","G3","Sonsonate"],"10576":["B3","G3","Sonsonate"],"10580":["B3","G3","Sonsonate"],"10587":["B3","G3","Sonsonate"],"10588":["B3","G3","Sonsonate"],"10590":["B3","G3","Sonsonate"],"10615":["B3","G3","Sonsonate"],"10635":["B3","G3","Sonsonate"],"10707":["B3","G3","Ahuachapán"],"11019":["B3","G3","La Libertad"],"14861":["B3","G3","Ahuachapán"],"14862":["B3","G3","Ahuachapán"],"14863":["B3","G3","Ahuachapán"],"60002":["B3","G3","Ahuachapán"],"60003":["B3","G3","Ahuachapán"],"60008":["B3","G3","Ahuachapán"],"60010":["B3","G3","Ahuachapán"],"60015":["B3","G3","Ahuachapán"],"60037":["B3","G3","Ahuachapán"],"60038":["B3","G3","Ahuachapán"],"60039":["B3","G3","Ahuachapán"],"60040":["B3","G3","Ahuachapán"],"60044":["B3","G3","Ahuachapán"],"60047":["B3","G3","Ahuachapán"],"60052":["B3","G3","Ahuachapán"],"60057":["B3","G3","Ahuachapán"],"60063":["B3","G3","Ahuachapán"],"60064":["B3","G3","Ahuachapán"],"60067":["B3","G3","Ahuachapán"],"60073":["B3","G3","Ahuachapán"],"60083":["B3","G3","Ahuachapán"],"60084":["B3","G3","Ahuachapán"],"60085":["B3","G3","Ahuachapán"],"60087":["B3","G3","Ahuachapán"],"60088":["B3","G3","Ahuachapán"],"60089":["B3","G3","Ahuachapán"],"60092":["B3","G3","Ahuachapán"],"60096":["B3","G3","Ahuachapán"],"60104":["B3","G3","Ahuachapán"],"60130":["B3","G3","Santa Ana"],"60132":["B3","G3","Ahuachapán"],"60195":["B3","G3","Santa Ana"],"62005":["B3","G3","Santa Ana"],"62012":["B3","G3","Santa Ana"],"62032":["B3","G3","Santa Ana"],"62063":["B3","G3","Santa Ana"],"62077":["B3","G3","Santa Ana"],"62097":["B3","G3","Santa Ana"],"64001":["B3","G3","Sonsonate"],"64003":["B3","G3","Sonsonate"],"64004":["B3","G3","Sonsonate"],"64007":["B3","G3","Sonsonate"],"64011":["B3","G3","Sonsonate"],"64016":["B3","G3","Sonsonate"],"64020":["B3","G3","Sonsonate"],"64021":["B3","G3","Sonsonate"],"64025":["B3","G3","Sonsonate"],"64026":["B3","G3","Sonsonate"],"64027":["B3","G3","Sonsonate"],"64028":["B3","G3","Sonsonate"],"64046":["B3","G3","Sonsonate"],"64125":["B3","G3","Sonsonate"],"86253":["B3","G3","Sonsonate"],"86258":["B3","G3","Ahuachapán"],"86287":["B3","G3","Santa Ana"],"86344":["B3","G3","Ahuachapán"],"86406":["B3","G3","Sonsonate"],"10041":["B3","G3","Sonsonate"],"14864":["B3","G3","San Salvador"],"11678":["B3","G3","San Salvador"],"10068":["B4","G4","San Salvador"],"10092":["B4","G4","Sonsonate"],"10124":["B4","G4","Sonsonate"],"10161":["B4","G4","Sonsonate"],"10602":["B4","G4","Sonsonate"],"10620":["B4","G4","Sonsonate"],"10621":["B4","G4","Sonsonate"],"10622":["B4","G4","Sonsonate"],"10623":["B4","G4","Sonsonate"],"10624":["B4","G4","Sonsonate"],"10626":["B4","G4","Sonsonate"],"10629":["B4","G4","Sonsonate"],"10632":["B4","G4","Sonsonate"],"10634":["B4","G4","Sonsonate"],"10647":["B4","G4","Sonsonate"],"10649":["B4","G4","Sonsonate"],"10650":["B4","G4","San Salvador"],"10653":["B4","G4","Sonsonate"],"10659":["B4","G4","Sonsonate"],"10663":["B4","G4","Sonsonate"],"10671":["B4","G4","Sonsonate"],"10676":["B4","G4","Sonsonate"],"10678":["B4","G4","Sonsonate"],"10683":["B4","G4","Sonsonate"],"10687":["B4","G4","Sonsonate"],"10691":["B4","G4","Sonsonate"],"10693":["B4","G4","Sonsonate"],"10699":["B4","G4","Sonsonate"],"10700":["B4","G4","Sonsonate"],"10706":["B4","G4","Sonsonate"],"10714":["B4","G4","Sonsonate"],"10720":["B4","G4","Sonsonate"],"10721":["B4","G4","Sonsonate"],"10725":["B4","G4","Sonsonate"],"10732":["B4","G4","Sonsonate"],"10733":["B4","G4","Sonsonate"],"10734":["B4","G4","Sonsonate"],"10736":["B4","G4","Sonsonate"],"10737":["B4","G4","Sonsonate"],"10738":["B4","G4","Sonsonate"],"10739":["B4","G4","Sonsonate"],"10743":["B4","G4","Sonsonate"],"10745":["B4","G4","Sonsonate"],"10746":["B4","G4","Sonsonate"],"10748":["B4","G4","Sonsonate"],"10750":["B4","G4","Sonsonate"],"10756":["B4","G4","Chalatenango"],"10757":["B4","G4","Chalatenango"],"10773":["B4","G4","Chalatenango"],"10778":["B4","G4","Chalatenango"],"10794":["B4","G4","Chalatenango"],"10795":["B4","G4","Chalatenango"],"10796":["B4","G4","Chalatenango"],"10806":["B4","G4","Chalatenango"],"10816":["B4","G4","Chalatenango"],"10818":["B4","G4","Chalatenango"],"10819":["B4","G4","Chalatenango"],"10820":["B4","G4","Chalatenango"],"10828":["B4","G4","Chalatenango"],"10834":["B4","G4","Chalatenango"],"10836":["B4","G4","Chalatenango"],"10839":["B4","G4","Chalatenango"],"10841":["B4","G4","Chalatenango"],"10844":["B4","G4","Chalatenango"],"10845":["B4","G4","Chalatenango"],"10849":["B4","G4","Chalatenango"],"10855":["B4","G4","Chalatenango"],"10864":["B4","G4","Chalatenango"],"10869":["B4","G4","Chalatenango"],"11008":["B4","G4","La Libertad"],"11009":["B4","G4","La Libertad"],"11024":["B4","G4","La Libertad"],"11029":["B4","G4","La Libertad"],"11038":["B4","G4","La Libertad"],"11045":["B4","G4","La Libertad"],"11052":["B4","G4","La Libertad"],"11062":["B4","G4","La Libertad"],"11078":["B4","G4","La Libertad"],"11082":["B4","G4","La Libertad"],"11097":["B4","G4","La Libertad"],"11121":["B4","G4","La Libertad"],"11129":["B4","G4","La Libertad"],"11132":["B4","G4","La Libertad"],"11135":["B4","G4","La Libertad"],"11138":["B4","G4","La Libertad"],"11173":["B4","G4","La Libertad"],"11174":["B4","G4","La Libertad"],"11177":["B4","G4","La Libertad"],"11228":["B4","G4","La Libertad"],"11243":["B4","G4","La Libertad"],"11260":["B4","G4","La Libertad"],"11267":["B4","G4","La Libertad"],"11284":["B4","G4","La Libertad"],"11292":["B4","G4","La Libertad"],"11313":["B4","G4","San Salvador"],"11324":["B4","G4","San Salvador"],"11345":["B4","G4","San Salvador"],"11351":["B4","G4","San Salvador"],"11369":["B4","G4","San Salvador"],"11370":["B4","G4","San Salvador"],"11372":["B4","G4","San Salvador"],"11374":["B4","G4","San Salvador"],"11379":["B4","G4","San Salvador"],"11384":["B4","G4","San Salvador"],"11388":["B4","G4","San Salvador"],"11407":["B4","G4","San Salvador"],"11441":["B4","G4","San Salvador"],"11449":["B4","G4","San Salvador"],"11469":["B4","G4","San Salvador"],"11481":["B4","G4","San Salvador"],"11492":["B4","G4","San Salvador"],"11498":["B4","G4","San Salvador"],"11543":["B4","G4","San Salvador"],"11572":["B4","G4","San Salvador"],"11585":["B4","G4","San Salvador"],"11599":["B4","G4","San Salvador"],"11630":["B4","G4","San Salvador"],"11632":["B4","G4","San Salvador"],"11642":["B4","G4","San Salvador"],"11666":["B4","G4","San Salvador"],"11672":["B4","G4","San Salvador"],"11681":["B4","G4","San Salvador"],"11683":["B4","G4","San Salvador"],"11690":["B4","G4","San Salvador"],"11691":["B4","G4","San Salvador"],"11703":["B4","G4","San Salvador"],"11705":["B4","G4","San Salvador"],"11709":["B4","G4","San Salvador"],"11713":["B4","G4","San Salvador"],"11721":["B4","G4","San Salvador"],"11744":["B4","G4","San Salvador"],"11778":["B4","G4","San Salvador"],"11781":["B4","G4","San Salvador"],"11782":["B4","G4","San Salvador"],"13597":["B4","G4","San Salvador"],"14818":["B4","G4","San Salvador"],"14840":["B4","G4","San Salvador"],"14852":["B4","G4","La Libertad"],"60121":["B4","G4","La Libertad"],"60236":["B4","G4","La Libertad"],"60281":["B4","G4","Sonsonate"],"60283":["B4","G4","Sonsonate"],"60315":["B4","G4","Sonsonate"],"62034":["B4","G4","Santa Ana"],"62049":["B4","G4","Santa Ana"],"62086":["B4","G4","Santa Ana"],"64029":["B4","G4","Sonsonate"],"64032":["B4","G4","Sonsonate"],"64037":["B4","G4","Sonsonate"],"64038":["B4","G4","Sonsonate"],"64049":["B4","G4","Sonsonate"],"64058":["B4","G4","Sonsonate"],"64060":["B4","G4","Sonsonate"],"64061":["B4","G4","Sonsonate"],"64062":["B4","G4","Sonsonate"],"64063":["B4","G4","Sonsonate"],"64064":["B4","G4","Sonsonate"],"64072":["B4","G4","Sonsonate"],"64073":["B4","G4","Sonsonate"],"64083":["B4","G4","Sonsonate"],"64084":["B4","G4","Sonsonate"],"64085":["B4","G4","Sonsonate"],"64091":["B4","G4","Sonsonate"],"64099":["B4","G4","Sonsonate"],"64100":["B4","G4","Sonsonate"],"64102":["B4","G4","Sonsonate"],"64106":["B4","G4","Sonsonate"],"64107":["B4","G4","Sonsonate"],"64119":["B4","G4","Sonsonate"],"64124":["B4","G4","Sonsonate"],"68005":["B4","G4","La Libertad"],"68006":["B4","G4","La Libertad"],"68011":["B4","G4","La Libertad"],"68030":["B4","G4","La Libertad"],"68035":["B4","G4","La Libertad"],"68077":["B4","G4","La Libertad"],"68098":["B4","G4","La Libertad"],"68107":["B4","G4","La Libertad"],"68111":["B4","G4","La Libertad"],"68122":["B4","G4","La Libertad"],"68185":["B4","G4","La Libertad"],"70010":["B4","G4","San Salvador"],"70015":["B4","G4","San Salvador"],"70016":["B4","G4","San Salvador"],"70019":["B4","G4","San Salvador"],"70020":["B4","G4","San Salvador"],"70024":["B4","G4","San Salvador"],"70025":["B4","G4","San Salvador"],"70035":["B4","G4","San Salvador"],"70050":["B4","G4","San Salvador"],"70054":["B4","G4","San Salvador"],"70077":["B4","G4","San Salvador"],"70090":["B4","G4","San Salvador"],"86252":["B4","G4","Sonsonate"],"86381":["B4","G4","San Salvador"],"86383":["B4","G4","San Salvador"],"86386":["B4","G4","San Salvador"],"90051":["B4","G4","San Salvador"],"11550":["B4","G4","San Salvador"],"11657":["B4","G4","San Salvador"],"10489":["B4","G4","Santa Ana"],"10303":["B5","G5","La Paz"],"10411":["B5","G5","San Vicente"],"10470":["B5","G5","Santa Ana"],"10718":["B5","G5","Sonsonate"],"10870":["B5","G5","Chalatenango"],"10884":["B5","G5","Chalatenango"],"10886":["B5","G5","Chalatenango"],"10887":["B5","G5","Chalatenango"],"10889":["B5","G5","Chalatenango"],"10891":["B5","G5","Chalatenango"],"10893":["B5","G5","Chalatenango"],"10900":["B5","G5","Chalatenango"],"10901":["B5","G5","Chalatenango"],"10915":["B5","G5","Chalatenango"],"10916":["B5","G5","Chalatenango"],"10917":["B5","G5","Chalatenango"],"10918":["B5","G5","Chalatenango"],"10919":["B5","G5","Chalatenango"],"10920":["B5","G5","Chalatenango"],"10924":["B5","G5","Chalatenango"],"10925":["B5","G5","Chalatenango"],"10928":["B5","G5","Chalatenango"],"10932":["B5","G5","Chalatenango"],"10934":["B5","G5","Chalatenango"],"10936":["B5","G5","Chalatenango"],"10939":["B5","G5","Chalatenango"],"10942":["B5","G5","Chalatenango"],"10949":["B5","G5","Chalatenango"],"10952":["B5","G5","Chalatenango"],"11011":["B5","G5","La Libertad"],"11032":["B5","G5","La Libertad"],"11035":["B5","G5","La Libertad"],"11061":["B5","G5","La Libertad"],"11073":["B5","G5","La Libertad"],"11081":["B5","G5","La Libertad"],"11095":["B5","G5","La Libertad"],"11101":["B5","G5","La Libertad"],"11106":["B5","G5","La Libertad"],"11111":["B5","G5","La Libertad"],"11123":["B5","G5","La Libertad"],"11140":["B5","G5","La Libertad"],"11171":["B5","G5","La Libertad"],"11188":["B5","G5","La Libertad"],"11215":["B5","G5","La Libertad"],"11216":["B5","G5","La Libertad"],"11223":["B5","G5","La Libertad"],"11241":["B5","G5","La Libertad"],"11265":["B5","G5","La Libertad"],"11341":["B5","G5","San Salvador"],"11658":["B5","G5","San Salvador"],"11807":["B5","G5","Cuscatlán"],"11809":["B5","G5","Cuscatlán"],"11810":["B5","G5","Cuscatlán"],"11813":["B5","G5","Cuscatlán"],"11817":["B5","G5","Cuscatlán"],"11824":["B5","G5","Cuscatlán"],"11827":["B5","G5","Cuscatlán"],"11829":["B5","G5","Cuscatlán"],"11833":["B5","G5","Cuscatlán"],"11858":["B5","G5","Cuscatlán"],"11868":["B5","G5","Cuscatlán"],"11873":["B5","G5","Cuscatlán"],"11876":["B5","G5","Cuscatlán"],"11877":["B5","G5","Cuscatlán"],"11878":["B5","G5","Cuscatlán"],"11884":["B5","G5","Cuscatlán"],"11890":["B5","G5","Cuscatlán"],"11908":["B5","G5","Cuscatlán"],"11914":["B5","G5","Cuscatlán"],"11917":["B5","G5","La Paz"],"11925":["B5","G5","La Paz"],"11930":["B5","G5","La Paz"],"11940":["B5","G5","La Paz"],"11947":["B5","G5","La Paz"],"11951":["B5","G5","La Paz"],"11969":["B5","G5","La Paz"],"11972":["B5","G5","La Paz"],"11980":["B5","G5","La Paz"],"11999":["B5","G5","La Paz"],"12011":["B5","G5","La Paz"],"12013":["B5","G5","La Paz"],"12016":["B5","G5","La Paz"],"12028":["B5","G5","La Paz"],"12033":["B5","G5","La Paz"],"12035":["B5","G5","La Paz"],"12039":["B5","G5","La Paz"],"12068":["B5","G5","La Paz"],"12077":["B5","G5","La Paz"],"12079":["B5","G5","La Paz"],"12095":["B5","G5","La Paz"],"12112":["B5","G5","La Paz"],"12115":["B5","G5","La Paz"],"12117":["B5","G5","La Paz"],"12128":["B5","G5","La Paz"],"12129":["B5","G5","La Paz"],"12133":["B5","G5","Cabañas"],"12139":["B5","G5","Cabañas"],"12140":["B5","G5","Cabañas"],"12143":["B5","G5","Cabañas"],"12147":["B5","G5","Cabañas"],"12149":["B5","G5","Cabañas"],"12157":["B5","G5","Cabañas"],"12160":["B5","G5","Cabañas"],"12166":["B5","G5","Cabañas"],"12167":["B5","G5","Cabañas"],"12171":["B5","G5","Cabañas"],"12181":["B5","G5","Cabañas"],"12182":["B5","G5","Cabañas"],"12184":["B5","G5","Cabañas"],"12190":["B5","G5","Cabañas"],"12193":["B5","G5","Cabañas"],"12196":["B5","G5","Cabañas"],"12199":["B5","G5","Cabañas"],"12200":["B5","G5","Cabañas"],"12207":["B5","G5","Cabañas"],"12210":["B5","G5","Cabañas"],"12266":["B5","G5","Cabañas"],"12268":["B5","G5","Cabañas"],"12294":["B5","G5","Cabañas"],"12306":["B5","G5","Cabañas"],"12318":["B5","G5","San Vicente"],"12320":["B5","G5","San Vicente"],"12321":["B5","G5","San Vicente"],"12327":["B5","G5","San Vicente"],"12330":["B5","G5","San Vicente"],"12331":["B5","G5","San Vicente"],"12340":["B5","G5","San Vicente"],"12355":["B5","G5","San Vicente"],"12367":["B5","G5","San Vicente"],"12371":["B5","G5","San Vicente"],"12392":["B5","G5","San Vicente"],"12395":["B5","G5","San Vicente"],"12407":["B5","G5","San Vicente"],"12419":["B5","G5","San Vicente"],"12428":["B5","G5","San Vicente"],"12429":["B5","G5","San Vicente"],"12441":["B5","G5","San Vicente"],"12451":["B5","G5","San Vicente"],"12454":["B5","G5","San Vicente"],"12455":["B5","G5","San Vicente"],"12459":["B5","G5","San Vicente"],"12468":["B5","G5","San Vicente"],"12471":["B5","G5","San Vicente"],"13599":["B5","G5","Cabañas"],"14640":["B5","G5","San Vicente"],"14877":["B5","G5","La Paz"],"60258":["B5","G5","Cuscatlán"],"60326":["B5","G5","Cuscatlán"],"68009":["B5","G5","La Libertad"],"68014":["B5","G5","La Libertad"],"68018":["B5","G5","La Libertad"],"68049":["B5","G5","La Libertad"],"68054":["B5","G5","La Libertad"],"68069":["B5","G5","La Libertad"],"68080":["B5","G5","La Libertad"],"68103":["B5","G5","La Libertad"],"68126":["B5","G5","La Libertad"],"68137":["B5","G5","La Libertad"],"68150":["B5","G5","La Libertad"],"68188":["B5","G5","La Libertad"],"70029":["B5","G5","San Salvador"],"72008":["B5","G5","Cuscatlán"],"72031":["B5","G5","Cuscatlán"],"72033":["B5","G5","Cuscatlán"],"72037":["B5","G5","Cuscatlán"],"72047":["B5","G5","Cuscatlán"],"72078":["B5","G5","Cuscatlán"],"74004":["B5","G5","La Paz"],"74006":["B5","G5","La Paz"],"74015":["B5","G5","La Paz"],"74029":["B5","G5","La Paz"],"74031":["B5","G5","La Paz"],"74040":["B5","G5","La Paz"],"74059":["B5","G5","La Paz"],"74062":["B5","G5","La Paz"],"74069":["B5","G5","La Paz"],"74079":["B5","G5","La Paz"],"74085":["B5","G5","La Paz"],"74086":["B5","G5","La Paz"],"76008":["B5","G5","Cabañas"],"76017":["B5","G5","Cabañas"],"76021":["B5","G5","Cabañas"],"76045":["B5","G5","Cabañas"],"76048":["B5","G5","Cabañas"],"78014":["B5","G5","San Vicente"],"78015":["B5","G5","San Vicente"],"78020":["B5","G5","San Vicente"],"78033":["B5","G5","San Vicente"],"78035":["B5","G5","San Vicente"],"78071":["B5","G5","San Vicente"],"78075":["B5","G5","San Vicente"],"78098":["B5","G5","San Vicente"],"86242":["B5","G5","La Paz"],"86243":["B5","G5","La Paz"],"86377":["B5","G5","La Paz"],"86433":["B5","G5","Cabañas"],"86534":["B5","G5","Cuscatlán"],"88125":["B5","G5","San Salvador"],"14792":["B5","G5","San Salvador"]};
  $('#grpgo').onclick = async () => {
    const map = { ...GRUPOS_CE };
    const f = $('#grpfile').files && $('#grpfile').files[0];
    if (f) { const T = parseCSV((await f.text()).replace(/^﻿/, '')); const h = T[0].map(x => nameKey(x)); const ic = h.findIndex(x => /^CODIGO( CE)?$|^CODE$/.test(x)), ig = h.indexOf('GRUPO'), ib = h.indexOf('BLOQUE'), id = h.indexOf('DEPARTAMENTO');
      if (ic < 0 || ig < 0) return msg($('#grpmsg'), 'El CSV necesita las columnas Código_CE y Grupo.', 'bad');
      for (const r of T.slice(1)) { const c = String(r[ic] || '').trim(); if (c) map[c] = [ib >= 0 ? String(r[ib] || '').trim() : '', String(r[ig] || '').trim(), id >= 0 ? String(r[id] || '').trim() : ''] ; } }
    const list = []; const seen = new Set();
    for (const l of $('#grpcodes').value.split(/\n/)) { const codes = l.match(/\b\d{4,6}\b/g) || []; const g = (l.match(/\bG\d{1,3}\b/i) || [''])[0].toUpperCase(); const bq = (l.match(/\bB\d{1,3}\b/i) || [''])[0].toUpperCase();
      for (const c of codes) if (!seen.has(c)) { seen.add(c); list.push({ code: c, g: codes.length === 1 ? g : '', b: codes.length === 1 ? bq : '' }); } }
    if (!list.length) return msg($('#grpmsg'), 'Escribe al menos un código.', 'bad');
    const btn = $('#grpgo'); btn.disabled = true; $('#grpdl').classList.add('hidden'); $('#grpdl2').classList.add('hidden'); $('#grpview').innerHTML = '';
    await prep(list.map(x => x.code), $('#grpmsg'));
    const rows = [], notFound = [], bad = []; let k = 0, n = 0;
    const work = async () => { while (k < list.length) { const it = list[k++];
      try { const sc = await findSchools(it.code); const m = map[it.code] || ['', '', ''];
        const grupo = it.g || m[1] || 'Sin grupo', bloque = it.b || m[0] || '';
        if (!sc.length) { notFound.push(it.code); rows.push({ code: it.code, name: '', grupo, bloque, dep: m[2], clases: 0, doc: 0, est: 0, found: false }); }
        else rows.push({ code: it.code, name: sc[0].name || '', org: sc[0].parentOrgName || '', grupo, bloque, dep: m[2], clases: sc.reduce((t, x) => t + (x.classesCount || 0), 0), doc: sc.reduce((t, x) => t + (x.teachersCount || 0), 0), est: sc.reduce((t, x) => t + (x.studentsCount || 0), 0), found: true });
      } catch (e) { bad.push(it.code); }
      n++; msg($('#grpmsg'), `Leyendo escuelas en Kira… ${n}/${list.length}`); } };
    await Promise.all([work(), work(), work(), work()]);
    btn.disabled = false;
    const order = new Map(list.map((x, i) => [x.code, i])); rows.sort((a, b) => order.get(a.code) - order.get(b.code));
    const gnum = g => +((String(g).match(/\d+/) || [9999])[0]);
    const groups = {}; for (const r of rows) { const G = groups[r.grupo] ||= { grupo: r.grupo, escuelas: 0, enKira: 0, clases: 0, doc: 0, est: 0, sinClases: 0 }; G.escuelas++; if (r.found) G.enKira++; G.clases += r.clases; G.doc += r.doc; G.est += r.est; if (r.found && !r.clases) G.sinClases++; }
    const GL = Object.values(groups).sort((a, b) => gnum(a.grupo) - gnum(b.grupo) || a.grupo.localeCompare(b.grupo));
    const T = GL.reduce((t, g) => ({ escuelas: t.escuelas + g.escuelas, clases: t.clases + g.clases, doc: t.doc + g.doc, est: t.est + g.est, sinClases: t.sinClases + g.sinClases, enKira: t.enKira + g.enKira }), { escuelas: 0, clases: 0, doc: 0, est: 0, sinClases: 0, enKira: 0 });
    const num = v => Number(v || 0).toLocaleString();
    $('#grpview').innerHTML = `<div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:10px">${GL.map(g => `<div class="card" style="margin:0;padding:10px 14px;min-width:150px"><div class="hint" style="margin:0;font-weight:600">${esc(g.grupo)}</div><div style="font-size:22px;font-weight:700">${num(g.clases)}</div><div class="hint" style="margin:0">clases · ${g.escuelas} escuelas</div></div>`).join('')}
        <div class="card" style="margin:0;padding:10px 14px;min-width:150px"><div class="hint" style="margin:0;font-weight:600">Total</div><div style="font-size:22px;font-weight:700">${num(T.clases)}</div><div class="hint" style="margin:0">clases · ${T.escuelas} escuelas</div></div></div>
      <h2 style="margin:4px 0 6px">Clases por grupo</h2>
      <div style="overflow:auto"><table><thead><tr><th>Grupo</th><th style="text-align:right">Escuelas</th><th style="text-align:right">En Kira</th><th style="text-align:right">Clases</th><th style="text-align:right">Promedio por escuela</th><th style="text-align:right">Escuelas sin clases</th><th style="text-align:right">Docentes</th><th style="text-align:right">Estudiantes</th></tr></thead><tbody>
        ${GL.map(g => `<tr><td><b>${esc(g.grupo)}</b></td><td style="text-align:right">${g.escuelas}</td><td style="text-align:right">${g.enKira}</td><td style="text-align:right"><b>${num(g.clases)}</b></td><td style="text-align:right">${g.enKira ? (g.clases / g.enKira).toFixed(1) : ''}</td><td style="text-align:right">${g.sinClases || ''}</td><td style="text-align:right">${num(g.doc)}</td><td style="text-align:right">${num(g.est)}</td></tr>`).join('')}
        <tr><td><b>Total</b></td><td style="text-align:right"><b>${T.escuelas}</b></td><td style="text-align:right"><b>${T.enKira}</b></td><td style="text-align:right"><b>${num(T.clases)}</b></td><td style="text-align:right">${T.enKira ? (T.clases / T.enKira).toFixed(1) : ''}</td><td style="text-align:right">${T.sinClases || ''}</td><td style="text-align:right"><b>${num(T.doc)}</b></td><td style="text-align:right"><b>${num(T.est)}</b></td></tr></tbody></table></div>
      <h2 style="margin:14px 0 6px">Escuelas</h2>
      <div style="overflow:auto;max-height:55vh"><table><thead><tr><th>Código</th><th>Escuela</th><th>Grupo</th><th>Bloque</th><th>Departamento</th><th style="text-align:right">Clases</th><th style="text-align:right">Docentes</th><th style="text-align:right">Estudiantes</th></tr></thead><tbody>
        ${rows.map(r => `<tr><td class="mono">${esc(r.code)}</td><td>${r.found ? esc(r.name) : '<span class="bad">No encontrada en Kira</span>'}</td><td>${esc(r.grupo)}</td><td>${esc(r.bloque)}</td><td>${esc(r.dep || '')}</td><td style="text-align:right">${r.clases}</td><td style="text-align:right">${r.doc}</td><td style="text-align:right">${r.est}</td></tr>`).join('')}</tbody></table></div>`;
    const toCsv = L => '﻿' + L.map(l => l.map(v => { v = String(v ?? ''); return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }).join(',')).join('\r\n');
    const dl = (L, name) => { const el = document.createElement('a'); el.href = URL.createObjectURL(new Blob([toCsv(L)], { type: 'text/csv;charset=utf-8' })); el.download = name; root.appendChild(el); el.click(); el.remove(); };
    const L1 = [['Grupo', 'Escuelas', 'En Kira', 'Clases', 'Promedio de clases por escuela', 'Escuelas sin clases', 'Docentes', 'Estudiantes']].concat(GL.map(g => [g.grupo, g.escuelas, g.enKira, g.clases, g.enKira ? (g.clases / g.enKira).toFixed(1) : '', g.sinClases, g.doc, g.est]), [['Total', T.escuelas, T.enKira, T.clases, T.enKira ? (T.clases / T.enKira).toFixed(1) : '', T.sinClases, T.doc, T.est]]);
    const L2 = [['Código_CE', 'Nombre_CE', 'Grupo', 'Bloque', 'Departamento', 'Clases', 'Docentes', 'Estudiantes', 'En Kira']].concat(rows.map(r => [r.code, r.name, r.grupo, r.bloque, r.dep || '', r.clases, r.doc, r.est, r.found ? 'Sí' : 'No']));
    $('#grpdl').classList.remove('hidden'); $('#grpdl2').classList.remove('hidden');
    $('#grpdl').onclick = () => dl(L1, 'clases_por_grupo_' + ymdOf(new Date()) + '.csv');
    $('#grpdl2').onclick = () => dl(L2, 'clases_por_escuela_' + ymdOf(new Date()) + '.csv');
    msg($('#grpmsg'), `Listo: ${rows.length} escuelas en ${GL.length} grupo(s)` + (notFound.length ? ` · no encontradas en Kira: ${notFound.join(', ')}` : '') + (bad.length ? ` · con error: ${bad.join(', ')}` : ''), notFound.length || bad.length ? 'warn' : 'ok');
  };
  // ---------- Avance de clases «Día N» (solo lectura) ----------
  const diaOf = t => { const m = String(t || '').match(/\b(?:D[ií]a|Clase|Lecci[oó]n|Sesi[oó]n)\s*(\d{1,3})\b/i); return m ? +m[1] : null; };
  const titleOf = r => r && (r.title || r.name || r.resourceTitle || r.displayName || (r.metadata && (r.metadata.title || r.metadata.name)) || (r.resource && (r.resource.title || r.resource.name)));
  let avcDiag = null;
  // Detalle de una tarea: recursos (con su número de Día) y alumnos de la sección que completaron cada uno
  function detailUnits(det, classId) {
    const D = det && det.data ? det.data : det;
    if (!D || !Array.isArray(D.resources)) return null;
    const cls = Array.isArray(D.classes) ? (D.classes.find(c => c && [c.id, c.classId, c.class && c.class.id, c.class && c.class.classId].includes(classId)) || (D.classes.length === 1 ? D.classes[0] : null)) : null;
    const st = cls && Array.isArray(cls.students) ? cls.students : [];
    const res = D.resources.map(r => ({ id: r.metadataId || r.id || r.resourceMetadataId, g: Math.max(1, +r.gradableCount || 0), n: diaOf(titleOf(r)) }));
    const did = (u, r) => (u.resourceProgress || []).some(p => p && p.resourceMetadataId === r.id && ((+p.completedGradables || 0) > 0 || p.submitted === true || p.hasSubmission === true || /submit|complet|entreg/i.test(String(p.status || ''))));
    return { students: st.length, res, doneBy: r => st.filter(u => did(u, r)).length, doneAll: () => st.filter(u => res.length && res.every(r => did(u, r))).length };
  }
  // Avance de una sección: última clase asignada y última finalizada según el criterio
  async function sectionAdvance(c, crit, metas, detCache) {
    const getDet = id => memGet(DETM, id, () => withTimeout(apiGet(`/kira-assignment/v2/${id}/detail`, []), 30000, 'Kira tardó demasiado'));
    const all = (await memGet(TSKM, c.classId, () => fetchClassTasks(c.classId))).filter(t => !t.archived);
    // El curso de la sección se llama «Lenguaje Grado N» o «Matemáticas Grado N»: solo se abre ese (como lo hace Kira)
    const wantL = subjectOf(c) === 'Lenguaje';
    const curso = all.filter(t => wantL ? /^\s*lenguaje\s+grado\s*\d+/i.test(t.title) : /^\s*matem[aá]ticas?\s+grado\s*\d+/i.test(t.title));
    if (!curso.length) return { sinCurso: true, tareas: all.length, asig: null, fin: null, students: 0, conMeta: 0, conEntregas: null, curso: '' };
    const tasks = curso;
    const vals = new Map(); const units = new Map(); let students = +(c.studentsCount ?? c.studentCount ?? 0) || 0;
    const add = (n, f) => { if (n == null) return; if (!units.has(n)) units.set(n, []); units.get(n).push(f); };
    let courses = 0;
    for (const t of tasks) {
      const id = t.raw && (t.raw.id || t.raw.assignmentId); if (!id) continue;
      const n = diaOf(t.title);
      if (n != null) add(n, async () => { const u = detailUnits(await getDet(id), c.classId); if (!u) return null; students = Math.max(students, u.students); return u.doneAll(); });
      else if (courses < (curso.length ? curso.length : 3)) { courses++;
        const det = await getDet(id); const u = detailUnits(det, c.classId);
        if (!avcDiag) avcDiag = { tarea: t.title, campos_tarea: Object.keys(t.raw || {}), detalle: det && typeof det === 'object' ? Object.keys(det.data || det) : null, recursos_ejemplo: u ? (det.data || det).resources.slice(0, 5).map(r => ({ titulo: titleOf(r), campos: Object.keys(r) })) : null, recursos: u ? u.res.length : 0 };
        if (u) { students = Math.max(students, u.students); for (const r of u.res) if (r.n != null) { const v = u.doneBy(r); add(r.n, async () => v); vals.set(r.n, Math.max(vals.get(r.n) ?? 0, v)); } } }
    }
    const ns = [...units.keys()].sort((a, b) => b - a);
    const asig = ns.length ? ns[0] : null;
    const count = async n => { let best = null; for (const f of units.get(n) || []) { const v = await f(); if (v != null) best = Math.max(best ?? 0, v); } return best; };
    const ok = v => v != null && (crit === 1 ? v >= 1 : crit === 100 ? students > 0 && v >= students : students > 0 && v > students * crit / 100);
    let fin = 0, looked = 0;
    for (const n of ns) { if (looked++ > 60) break; if (ok(await count(n))) { fin = n; break; } }
    const top = metas.length ? metas[0].n : null;
    const conEntregas = vals.size ? [...vals.values()].filter(ok).length : null;
    const conMeta = top != null && units.has(top) ? await count(top) : 0;
    return { asig, fin, students, conEntregas, conMeta: conMeta || 0, tareas: all.length, curso: curso.map(t => t.title).join(' | '), sinNumero: !ns.length };
  }
  $('#avcdiag').onclick = async () => { const txt = JSON.stringify(avcDiag, null, 1); try { await navigator.clipboard.writeText(txt); $('#avcdiag').textContent = 'Copiado: pégalo en el chat con Claude'; } catch (e) { prompt('Copia este texto y pégalo en el chat con Claude:', txt); } };
  $('#avcgo').onclick = async () => {
    const metas = $('#avcmeta').value.split(/[,;\s]+/).map(x => x.trim()).filter(Boolean).map(x => { const m = x.match(/^(>|sup)?\s*(\d{1,3})$/i); return m ? { n: +m[2] + (m[1] ? 1 : 0), label: (m[1] ? 'sup_' : '') + m[2] } : null; }).filter(Boolean);
    if (!metas.length) return msg($('#avcmsg'), 'Escribe al menos una meta, ej. 160.', 'bad');
    const crit = +$('#avccrit').value, by = $('#avcby').value;
    const rm = $('#avcrango').value.match(/(\d{1,3})\s*(?:-|a|al|hasta)\s*(\d{1,3})/i);
    const rango = rm ? { a: Math.min(+rm[1], +rm[2]), b: Math.max(+rm[1], +rm[2]) } : null;
    if ($('#avcrango').value.trim() && !rango) return msg($('#avcmsg'), 'Escribe el rango así: 56-115', 'bad');
    const list = [], seen = new Set();
    for (const l of $('#avccodes').value.split(/\n/)) { const codes = l.match(/\b\d{4,6}\b/g) || []; const g = (l.match(/\b[GB]\d{1,3}\b/i) || [''])[0].toUpperCase();
      for (const c of codes) if (!seen.has(c)) { seen.add(c); list.push({ code: c, g: codes.length === 1 ? g : '' }); } }
    if (!list.length) return msg($('#avcmsg'), 'Escribe al menos un código.', 'bad');
    const MT = meter(); $('#avcretry').classList.add('hidden'); const btn = $('#avcgo'); btn.disabled = true; ['#avcdl1', '#avcdl2', '#avcdl3', '#avcdl4', '#avcdiag'].forEach(q => $(q).classList.add('hidden')); $('#avcview').innerHTML = ''; avcDiag = null;
    await prep(list.map(x => x.code), $('#avcmsg'), true);
    const schools = [], secRows = []; let k = 0, n = 0;
    const work = async () => { while (k < list.length) { const it = list[k++]; const m = GRUPOS_CE[it.code] || ['', '', ''];
      const grupo = it.g || (by === 'b' ? m[0] : m[1]) || 'Sin grupo';
      const S = { code: it.code, name: '', grupo, found: false, err: 0, L: [], M: [] };
      try { const sc = await findSchools(it.code);
        if (sc.length) { S.found = true; S.name = sc[0].name || '';
          const cls = (await getClasses(sc.map(x => x.schoolId))).filter(c => !/refuerzo|remediaci/i.test(c.name || '') && ['Lenguaje', 'Matemáticas'].includes(subjectOf(c)));
          const detCache = new Map(); let j = 0;
          const w2 = async () => { while (j < cls.length) { const c = cls[j++]; const subj = subjectOf(c) === 'Lenguaje' ? 'L' : 'M';
            let a; try { a = await sectionAdvance(c, crit, metas, detCache); } catch (e) { try { await new Promise(ok => setTimeout(ok, 1500)); a = await sectionAdvance(c, crit, metas, detCache); } catch (e2) { a = { err: e2.message }; S.err++; } }
            if (!a.sinCurso) S[subj].push(a.err ? null : a.fin);
            secRows.push({ code: it.code, school: S.name, grupo, seccion: c.name, grado: gradeOf(c) ?? '', asignatura: subj === 'L' ? 'Lenguaje' : 'Matemática', ...a }); } };
          await Promise.all([w2(), w2(), w2(), w2(), w2(), w2()]); }
      } catch (e) { S.err++; }
      schools.push(S); n++; msg($('#avcmsg'), `Revisando secciones en Kira… ${n}/${list.length} escuelas`); } };
    await Promise.all([work(), work(), work(), work()]);
    btn.disabled = false;
    const order = new Map(list.map((x, i) => [x.code, i])); schools.sort((a, b) => order.get(a.code) - order.get(b.code));
    secRows.sort((a, b) => order.get(a.code) - order.get(b.code) || (a.grado - b.grado) || String(a.seccion).localeCompare(b.seccion));
    const minOf = arr => arr.length && arr.every(v => v != null) ? Math.min(...arr) : null;
    for (const S of schools) { S.minL = minOf(S.L); S.minM = minOf(S.M);
      S.ok = {}; for (const mt of metas) { const l = S.minL != null && S.minL >= mt.n, mm = S.minM != null && S.minM >= mt.n; S.ok[mt.label] = { L: l, M: mm, A: l && mm }; }
      // Rango: la sección más atrasada de la escuela está entre «desde» y «hasta» (en ambas: la más atrasada de las dos materias)
      if (rango) { const inR = v => v != null && v >= rango.a && v <= rango.b; S.rg = { L: inR(S.minL), M: inR(S.minM), A: S.minL != null && S.minM != null && inR(Math.min(S.minL, S.minM)) }; } }
    const gnum = g => +((String(g).match(/\d+/) || [9999])[0]);
    const groups = {}; for (const S of schools) { const G = groups[S.grupo] ||= { grupo: S.grupo, total: 0, c: {} }; G.total++;
      for (const mt of metas) { const c = G.c[mt.label] ||= { L: 0, M: 0, A: 0 }; const o = S.ok[mt.label]; c.L += o.L; c.M += o.M; c.A += o.A; } }
    const GL = Object.values(groups).sort((a, b) => gnum(a.grupo) - gnum(b.grupo) || a.grupo.localeCompare(b.grupo));
    const TOT = { grupo: 'Total', total: schools.length, c: {} }; for (const mt of metas) TOT.c[mt.label] = { L: GL.reduce((t, g) => t + g.c[mt.label].L, 0), M: GL.reduce((t, g) => t + g.c[mt.label].M, 0), A: GL.reduce((t, g) => t + g.c[mt.label].A, 0) };
    // Clase más alta finalizada en el grupo: asignatura, escuelas y secciones que la alcanzaron
    // El tope es la meta más alta que se escribió (ej. «56, >115» → 115): las secciones que pasan del tope cuentan como el tope
    const tope = Math.max(...metas.map(mt => +String(mt.label).replace(/\D/g, '')));
    const maxOf = rows => { const ok = rows.filter(r => !r.err && r.fin); const mx = ok.reduce((m, r) => Math.max(m, r.fin), 0); const top = ok.filter(r => r.fin === mx);
      return { mx: mx || '', asig: [...new Set(top.map(r => r.asignatura))].sort().join(' y '), esc: new Set(top.map(r => r.code)).size, sec: top.length }; };
    for (const g of GL) g.max = maxOf(secRows.filter(r => r.grupo === g.grupo)); TOT.max = maxOf(secRows);
    // Clases que existen por curso: el «Día N» más alto que trae cada curso (Lenguaje/Matemáticas Grado N)
    const cursos = {}; for (const r of secRows) { if (r.err || r.asig == null) continue; const k = r.curso || `${r.asignatura} (sección de ${r.grado}°)`;
      const C = cursos[k] ||= { curso: k, asignatura: r.asignatura, sec: 0, esc: new Set(), max: 0, min: Infinity, conMax: 0, conTope: 0 };
      C.sec++; C.esc.add(r.code); if (r.asig > C.max) { C.max = r.asig; C.conMax = 0; } if (r.asig === C.max) C.conMax++; C.min = Math.min(C.min, r.asig); if (r.asig >= tope) C.conTope++; }
    const CL = Object.values(cursos).sort((a, b) => a.asignatura.localeCompare(b.asignatura) || gnum(a.curso.replace(/^\D*grado\s*/i, '')) - gnum(b.curso.replace(/^\D*grado\s*/i, '')) || a.curso.localeCompare(b.curso));
    const cols = []; for (const mt of metas) cols.push([`ce_cumplen_${mt.label}_lenguaje`, mt.label, 'L'], [`ce_cumplen_${mt.label}_matematica`, mt.label, 'M'], [`ce_cumplen_${mt.label}`, mt.label, 'A']);
    if (rango) { const rk = `rango_${rango.a}_${rango.b}`;
      for (const G of GL.concat([TOT])) G.c[rk] = { L: 0, M: 0, A: 0 };
      for (const S of schools) { const G = groups[S.grupo]; for (const x of ['L', 'M', 'A']) if (S.rg[x]) { G.c[rk][x]++; TOT.c[rk][x]++; } }
      cols.push([`ce_${rk}_lenguaje`, rk, 'L'], [`ce_${rk}_matematica`, rk, 'M'], [`ce_${rk}`, rk, 'A']); }
    const td = v => `<td style="text-align:right">${v}</td>`;
    const yes = v => v ? '<span class="pill p-ok">Sí</span>' : '<span class="pill p-gray">No</span>';
    $('#avcview').innerHTML = `<h2 style="margin:4px 0 6px">Escuelas que cumplen por ${by === 'b' ? 'bloque' : 'grupo'}</h2>
      <div style="overflow:auto"><table><thead><tr><th>Grupo</th><th style="text-align:right">total_escuelas</th>${cols.map(c => `<th style="text-align:right">${c[0]}</th>`).join('')}<th style="text-align:right">clase_max</th><th>asignatura_clase_max</th><th style="text-align:right">escuelas_con_clase_max</th><th style="text-align:right">num_secciones_clase_max</th></tr></thead><tbody>
      ${GL.concat([TOT]).map(g => `<tr><td><b>${esc(g.grupo)}</b></td>${td(g.total)}${cols.map(c => td(g.c[c[1]][c[2]])).join('')}${td(g.max.mx)}<td>${esc(g.max.asig)}</td>${td(g.max.esc || '')}${td(g.max.sec || '')}</tr>`).join('')}</tbody></table></div>
      <h2 style="margin:14px 0 6px">Clases que existen por curso</h2>
      <p class="hint" style="margin:0 0 6px">Número de «Día N» más alto que trae cada curso en Kira. Si un curso no llega a ${tope}, ninguna escuela puede cumplir esa meta en ese grado y materia.</p>
      <div style="overflow:auto;max-height:45vh"><table><thead><tr><th>Curso</th><th style="text-align:right">Escuelas</th><th style="text-align:right">Secciones</th><th style="text-align:right">Clase más alta que existe</th><th style="text-align:right">Secciones con esa clase</th><th style="text-align:right">Clase más alta en la sección más corta</th><th>¿Existe la clase ${tope}?</th><th style="text-align:right">Secciones que la tienen</th></tr></thead><tbody>
      ${CL.map(C => `<tr><td><b>${esc(C.curso)}</b></td>${td(C.esc.size)}${td(C.sec)}${td('<b>' + C.max + '</b>')}${td(C.conMax)}${td(C.min === Infinity ? '' : C.min)}<td>${C.max >= tope ? '<span class="pill p-ok">Sí</span>' : '<span class="pill p-bad">No</span>'}</td>${td(C.conTope)}</tr>`).join('') || '<tr><td colspan="8" class="hint">Sin cursos leídos</td></tr>'}</tbody></table></div>
      <h2 style="margin:14px 0 6px">Escuelas</h2>
      <div style="overflow:auto;max-height:45vh"><table><thead><tr><th>Código</th><th>Escuela</th><th>Grupo</th><th style="text-align:right">Secciones L</th><th style="text-align:right">Clase más baja L</th><th style="text-align:right">Secciones M</th><th style="text-align:right">Clase más baja M</th>${metas.map(mt => `<th>Cumple ${esc(mt.label)}</th>`).join('')}${rango ? `<th>En rango ${rango.a}–${rango.b}</th>` : ''}</tr></thead><tbody>
      ${schools.map(S => `<tr><td class="mono">${esc(S.code)}</td><td>${S.found ? esc(S.name) : '<span class="bad">No encontrada en Kira</span>'}${S.err ? ' <span class="pill p-warn">' + S.err + ' con error</span>' : ''}</td><td>${esc(S.grupo)}</td>${td(S.L.length)}${td(S.minL ?? '')}${td(S.M.length)}${td(S.minM ?? '')}${metas.map(mt => `<td>${yes(S.ok[mt.label].A)}</td>`).join('')}${rango ? `<td>${yes(S.rg.A)}</td>` : ''}</tr>`).join('')}</tbody></table></div>
      <h2 style="margin:14px 0 6px">Secciones</h2>
      <div style="overflow:auto;max-height:45vh"><table><thead><tr><th>Código</th><th>Sección</th><th>Asignatura</th><th style="text-align:right">Última finalizada</th><th style="text-align:right">Última asignada</th><th style="text-align:right">Clases con entregas</th><th style="text-align:right">Alumnos con clase ${metas[0].n}</th><th style="text-align:right">Alumnos</th></tr></thead><tbody>
      ${secRows.map(r => `<tr><td class="mono">${esc(r.code)}</td><td>${esc(r.seccion)}</td><td>${r.asignatura}</td>${r.err ? `<td colspan="5"><span class="bad">${esc(r.err)}</span></td>` : r.sinCurso ? `<td colspan="5"><span class="pill p-gray">Sin curso «Grado N»: no cuenta (${r.tareas} tareas)</span></td>` : r.sinNumero ? `<td colspan="5"><span class="pill p-warn">Sin clases «Día N» (${r.tareas} tareas)</span></td>` : td('<b>' + (r.fin || 0) + '</b>') + td(r.asig ?? '') + td(r.conEntregas ?? '') + td(r.conMeta) + td(r.students)}</tr>`).join('')}</tbody></table></div>`;
    const toCsv = L => '﻿' + L.map(l => l.map(v => { v = String(v ?? ''); return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }).join(',')).join('\r\n');
    const dl = (L, name) => { const el = document.createElement('a'); el.href = URL.createObjectURL(new Blob([toCsv(L)], { type: 'text/csv;charset=utf-8' })); el.download = name; root.appendChild(el); el.click(); el.remove(); };
    const L1 = [['Grupo', 'total_escuelas', ...cols.map(c => c[0]), 'clase_max', 'asignatura_clase_max', 'escuelas_con_clase_max', 'num_secciones_clase_max']].concat(GL.concat([TOT]).map(g => [g.grupo, g.total, ...cols.map(c => g.c[c[1]][c[2]]), g.max.mx, g.max.asig, g.max.esc || '', g.max.sec || '']));
    const L2 = [['Código_CE', 'Nombre_CE', 'Grupo', 'Secciones Lenguaje', 'Clase más baja Lenguaje', 'Secciones Matemática', 'Clase más baja Matemática', ...metas.flatMap(mt => [`Cumple ${mt.label} Lenguaje`, `Cumple ${mt.label} Matemática`, `Cumple ${mt.label} ambas`]), ...(rango ? [`En rango ${rango.a}-${rango.b} Lenguaje`, `En rango ${rango.a}-${rango.b} Matemática`, `En rango ${rango.a}-${rango.b} ambas`] : []), 'Observaciones']]
      .concat(schools.map(S => [S.code, S.name, S.grupo, S.L.length, S.minL ?? '', S.M.length, S.minM ?? '', ...metas.flatMap(mt => [S.ok[mt.label].L, S.ok[mt.label].M, S.ok[mt.label].A].map(v => v ? 'Sí' : 'No')), ...(rango ? [S.rg.L, S.rg.M, S.rg.A].map(v => v ? 'Sí' : 'No') : []), !S.found ? 'No encontrada en Kira' : S.err ? S.err + ' sección(es) con error' : '']));
    const L3 = [['Código_CE', 'Nombre_CE', 'Grupo', 'Seccion', 'Asignatura', 'Ultima clase finalizada', 'Ultima clase asignada', 'Clases con entregas', `Alumnos con clase ${metas[0].n}`, 'Alumnos seccion', 'Curso leído', 'Observaciones']]
      .concat(secRows.map(r => [r.code, r.school, r.grupo, r.seccion, r.asignatura, r.err ? '' : r.fin || 0, r.asig ?? '', r.err ? '' : r.conEntregas ?? '', r.err ? '' : r.conMeta, r.err ? '' : r.students, r.curso || '', r.err ? 'Error: ' + r.err : r.sinCurso ? 'Sin curso Lenguaje/Matemáticas Grado N (no cuenta)' : r.sinNumero ? 'Sin clases Día N' : !r.students ? 'El curso no trae alumnos de esta sección' : '']));
    const L4 = [['Curso', 'Asignatura', 'Escuelas', 'Secciones', 'Clase más alta que existe', 'Secciones con esa clase', 'Clase más alta en la sección más corta', `Existe la clase ${tope}`, `Secciones con la clase ${tope}`]]
      .concat(CL.map(C => [C.curso, C.asignatura, C.esc.size, C.sec, C.max, C.conMax, C.min === Infinity ? '' : C.min, C.max >= tope ? 'Sí' : 'No', C.conTope]));
    $('#avcdl4').onclick = () => dl(L4, 'avance_clases_por_curso_' + ymdOf(new Date()) + '.csv');
    ['#avcdl1', '#avcdl2', '#avcdl3', '#avcdl4'].forEach(q => $(q).classList.remove('hidden')); if (avcDiag) $('#avcdiag').classList.remove('hidden');
    $('#avcdl1').onclick = () => dl(L1, 'avance_clases_por_grupo_' + ymdOf(new Date()) + '.csv');
    $('#avcdl2').onclick = () => dl(L2, 'avance_clases_por_escuela_' + ymdOf(new Date()) + '.csv');
    $('#avcdl3').onclick = () => dl(L3, 'avance_clases_por_seccion_' + ymdOf(new Date()) + '.csv');
    const errs = schools.reduce((t, S) => t + S.err, 0), nf = schools.filter(S => !S.found).length, sinN = secRows.filter(r => r.sinNumero).length, sinC = secRows.filter(r => r.sinCurso).length, sinA = secRows.filter(r => !r.err && !r.sinCurso && !r.sinNumero && !r.students).length;
    msg($('#avcmsg'), `Listo: ${schools.length} escuelas · ${secRows.length} secciones` + (nf ? ` · ${nf} no encontrada(s)` : '') + (errs ? ` · ${errs} con error` : '') + (sinN ? ` · ${sinN} sección(es) sin clases «Día N»` : '') + (sinC ? ` · ${sinC} sección(es) sin curso «Grado N» (no cuentan)` : '') + (sinA ? ` · ${sinA} sección(es) cuyo curso no trae alumnos` : '') + MT(), errs || nf || sinN || sinA ? 'warn' : 'ok'); $('#avcretry').classList.toggle('hidden', !errs);
  };
  // ---------- Corregir archivo de carga (Importar usuarios desde CSV) ----------
  const cn = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const TURNOS = /\b(matutino|vespertino|nocturno|sabatino|dominical|tarde|manana|mixto)\b/;
  const sinTurno = n => cn(n).replace(TURNOS, '').replace(/\s+/g, ' ').trim();
  $('#crun').onclick = async () => {
    const f = $('#cfile').files[0];
    if (!f) return msg($('#cmsg'), 'Elige el archivo de carga (CSV).', 'bad');
    const rows = parseCSV((await f.text()).replace(/^﻿/, '')).filter(r => r.some(c => String(c).trim()));
    const head = rows[0] || [], H = head.map(cn), col = re => H.findIndex(h => re.test(h));
    const c = { code: col(/^codigo_ce$|^codigo ce$|^codigo$/), grado: col(/^grado$/), track: col(/^track$/), sub: col(/^subtrack$/), sec: col(/^seccion$/), turno: col(/^turno$/), tipo: col(/^tipo$/), asig: col(/^asignatura$/), rol: col(/^rol$/), mail: col(/^correo$/), cls: col(/classname/) };
    if (c.code < 0 || c.cls < 0 || c.mail < 0) return msg($('#cmsg'), 'El archivo debe tener las columnas CODIGO_CE, CORREO y ClassName (KIRA).', 'bad');
    let errMap = {};
    const ef = $('#cerr').files[0];
    if (ef) { const er = parseCSV((await ef.text()).replace(/^﻿/, '')).filter(r => r.some(x => String(x).trim())); const eh = (er[0] || []).map(cn); const fi = eh.indexOf('fila'), ei = eh.indexOf('errores');
      if (fi >= 0 && ei >= 0) er.slice(1).forEach(r => errMap[+r[fi]] = r[ei]); }
    const data = rows.slice(1).map((r, i) => ({ r: [...r], i, orig: [...r] }));
    const codes = [...new Set(data.map(d => String(d.r[c.code] || '').trim()).filter(Boolean))];
    $('#crun').disabled = true; const bar = $('#cbar'), fill = bar.querySelector('i'); bar.classList.remove('hidden'); fill.style.width = '0';
    try { await headers(true); } catch (e) { $('#crun').disabled = false; return msg($('#cmsg'), e.message, 'bad'); }
    await prep(codes, $('#cmsg'), true);
    // Clases que existen en Kira por CE
    const kc = {}; let k = 0, done = 0;
    const w = async () => { while (k < codes.length) { const code = codes[k++];
      try { const sch = await findSchools(code); const cl = sch.length ? await getClasses(sch.map(s => s.schoolId)) : []; kc[code] = { found: sch.length > 0, names: cl.map(x => x.name) }; }
      catch (e) { kc[code] = { error: e.message, names: [] }; }
      done++; fill.style.width = (100 * done / codes.length) + '%'; msg($('#cmsg'), `Leyendo clases de Kira… ${done}/${codes.length} CE`); } };
    await Promise.all([w(), w(), w()]);
    const build = r => [r[c.grado], r[c.track] || '-', r[c.sub] || '-', r[c.sec], r[c.turno], c.tipo >= 0 ? r[c.tipo] : '', r[c.asig]].map(x => String(x || '').trim()).filter(Boolean).join(' ');
    // 1) Nombre de clase: completar los vacíos y quitar espacios dobles
    for (const d of data) {
      const r = d.r, cur = String(r[c.cls] || '').trim();
      d.notes = [];
      if (!cur) { r[c.cls] = build(r); d.notes.push('Nombre de clase vacío: se completó'); }
      else if (/\s{2,}/.test(cur) || cur !== String(r[c.cls])) { r[c.cls] = cur.replace(/\s+/g, ' '); d.notes.push('Espacios de más en el nombre de clase: se quitaron'); }
    }
    // 2) Comparar con Kira
    const key = d => String(d.r[c.code]).trim() + '|' + cn(d.r[c.mail]);
    const inClass = new Map();
    for (const d of data) {
      const K = kc[String(d.r[c.code]).trim()] || { names: [] }, nm = cn(d.r[c.cls]);
      if (K.error) { d.st = 'error'; d.notes.push('No se pudo leer el CE en Kira: ' + K.error); continue; }
      if (!K.found) { d.st = 'nocode'; d.notes.push('El código del CE no existe en Kira'); continue; }
      const exact = K.names.find(n => cn(n) === nm);
      if (exact) { d.r[c.cls] = exact; d.st = 'ok'; continue; }
      const alts = K.names.filter(n => sinTurno(n) === sinTurno(nm));
      if (alts.length === 1) { d.alt = alts[0]; d.st = 'turno'; continue; }
      d.st = 'noclass'; d.notes.push(alts.length > 1 ? 'Hay varias clases parecidas en Kira: ' + alts.join(' | ') : 'La clase no existe en Kira');
    }
    for (const d of data.filter(d => d.st === 'ok')) { const kk = key(d) + '|' + cn(d.r[c.cls]); if (!inClass.has(kk)) inClass.set(kk, d.i); }
    // 3) Turno equivocado: si el estudiante ya está en la clase correcta, la fila sobra; si no, se corrige el turno
    for (const d of data.filter(d => d.st === 'turno')) {
      const kk = key(d) + '|' + cn(d.alt);
      const t = (cn(d.alt).match(TURNOS) || [])[0];
      // Se corrige el turno. Si con eso el estudiante queda repetido (misma materia y mismo turno que otra fila), esa fila sobra
      const old = d.r[c.cls]; d.r[c.cls] = d.alt; if (t && c.turno >= 0) d.r[c.turno] = t[0].toUpperCase() + t.slice(1);
      d.notes.push(`Turno corregido: ${old} → ${d.alt}`);
      if (inClass.has(kk)) { d.st = 'dup'; d.rep = inClass.get(kk) + 1; d.notes.push(`Repetida: el estudiante ya está en esa misma materia y turno (fila ${d.rep}). Se eliminó`); }
      else { d.st = 'ok'; inClass.set(kk, d.i); }
    }
    // 4) Filas repetidas (mismo correo y misma clase)
    // Filas idénticas: mismo estudiante, misma materia y mismo turno → se deja solo la primera
    const seen = new Map();
    for (const d of data.filter(d => d.st === 'ok')) { const kk = key(d) + '|' + cn(d.r[c.cls]); if (seen.has(kk)) { d.st = 'dup'; d.rep = seen.get(kk) + 1; d.notes.push(`Repetida con la fila ${d.rep}: misma materia y mismo turno. Se eliminó`); } else seen.set(kk, d.i); }
    $('#crun').disabled = false;
    const good = data.filter(d => d.st === 'ok'), bad = data.filter(d => ['noclass', 'nocode', 'error'].includes(d.st)), dup = data.filter(d => d.st === 'dup');
    const changed = good.filter(d => d.notes.length);
    const wasErr = data.filter(d => errMap[d.i + 1]).length;
    msg($('#cmsg'), `Listo: ${data.length} filas revisadas.`, 'ok');
    const cnt = (a, txt, cls) => `<div class="stat"><b${cls ? ` style="color:${cls}"` : ''}>${a}</b><span>${txt}</span></div>`;
    const missing = {}; bad.forEach(d => { const kk = d.r[c.code] + ' · ' + d.r[c.cls]; missing[kk] = (missing[kk] || 0) + 1; });
    $('#cout').innerHTML = `<div class="stats" style="margin-top:10px">${cnt(data.length, 'Filas en el archivo')}${cnt(changed.length, 'Filas corregidas', '#1f7a4d')}${cnt(good.length - changed.length, 'Filas que ya estaban bien')}${cnt(dup.length, 'Repetidas eliminadas (mismo estudiante, materia y turno)')}${cnt(bad.length, 'Filas que no se pueden corregir solas', bad.length ? '#b3261e' : '')}${cnt(data.length - dup.length, 'Filas en la carga corregida', '#1f7a4d')}${ef ? cnt(wasErr, 'Filas con error según Kira') : ''}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin:8px 0"><button id="cdl" class="p">Descargar carga corregida (CSV)</button><button id="crep">Descargar informe de cambios (CSV)</button>${bad.length ? '<button id="cbad">Descargar filas sin corregir (CSV)</button>' : ''}</div>
      ${Object.keys(missing).length ? `<p style="margin:6px 0 4px"><b>Clases que no existen en Kira</b> <span class="hint" style="margin:0">(estas filas se dejan igual en el archivo; hay que crear la clase en Kira o revisar grado/sección/turno)</span></p><ul style="margin:0 0 8px 18px">${Object.entries(missing).map(([k, v]) => `<li>${esc(k)}: ${v} fila(s)</li>`).join('')}</ul>` : ''}`;
    const toCSV = L => '﻿' + L.map(l => l.map(v => { v = String(v ?? ''); return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }).join(',')).join('\r\n');
    const dl = (L, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([toCSV(L)], { type: 'text/csv;charset=utf-8' })); a.download = name; root.appendChild(a); a.click(); a.remove(); };
    const base = f.name.replace(/\.csv$/i, '');
    $('#cdl').onclick = () => dl([head, ...data.filter(d => d.st !== 'dup').map(d => d.r)], base + ' - corregido.csv');
    $('#crep').onclick = () => dl([['Fila', 'Correo', 'Clase original', 'Clase final', 'Resultado', 'Detalle', 'Error de Kira'], ...data.map(d => [d.i + 1, d.r[c.mail], d.orig[c.cls], d.r[c.cls], { ok: d.notes.length ? 'Corregida' : 'Sin cambios', dup: 'Eliminada (repetida)', noclass: 'Sin corregir', nocode: 'Sin corregir', error: 'Sin corregir' }[d.st], d.notes.join(' · '), errMap[d.i + 1] || ''])], base + ' - informe de cambios.csv');
    const cb = $('#cbad'); if (cb) cb.onclick = () => dl([[...head, 'Motivo'], ...bad.map(d => [...d.r, d.notes.join(' · ')])], base + ' - filas sin corregir.csv');
  };
  // ---------- Validar escuelas: existe, fecha de creación y organización (solo lectura) ----------
  $('#vesgo').onclick = async () => {
    const codes = [...new Set(($('#vescodes').value.match(/\b\d{4,6}\b/g) || []))];
    if (!codes.length) return msg($('#vesmsg'), 'Escribe al menos un código.', 'bad');
    const want = nameKey($('#vesorg').value || '');
    const btn = $('#vesgo'); btn.disabled = true; $('#vesdl').classList.add('hidden'); $('#vesview').innerHTML = '';
    await prep(codes, $('#vesmsg'));
    const rows = []; let k = 0, n = 0;
    const dt = v => { if (!v) return ''; const d = new Date(typeof v === 'number' && v < 1e12 ? v * 1000 : v); return isNaN(d) ? String(v) : d.toLocaleString('es-SV', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); };
    const work = async () => { while (k < codes.length) { const code = codes[k++];
      try { const sc = pickSchools(code, await findSchoolsAll(code)).length ? await findSchoolsAll(code) : [];
        if (!sc.length) rows.push({ code, st: 'No existe en Kira' });
        else sc.forEach((x, i) => { const org = x.parentOrgName || x.orgName || '';
          const okOrg = !want || nameKey(org) === want;
          rows.push({ code, name: x.name || '', org, okOrg, created: x.createdAt, fecha: dt(x.createdAt), est: x.studentsCount ?? '', doc: x.teachersCount ?? '', cls: x.classesCount ?? '', dupN: sc.length,
            st: sc.length > 1 ? `Duplicada (${sc.length} con este código) · ${okOrg ? 'esta sí está en la que corresponde' : 'esta está en otra organización'}` : okOrg ? 'Correcta' : 'En otra organización' }); });
      } catch (e) { rows.push({ code, st: 'Error: ' + e.message }); }
      n++; msg($('#vesmsg'), `Buscando escuelas en Kira… ${n}/${codes.length}`); } };
    await Promise.all([work(), work(), work(), work()]);
    btn.disabled = false;
    const order = new Map(codes.map((c, i) => [c, i])); rows.sort((a, b) => order.get(a.code) - order.get(b.code) || String(a.created || '').localeCompare(String(b.created || '')));
    const cnt = f => new Set(rows.filter(f).map(r => r.code)).size;
    const ok = cnt(r => r.st === 'Correcta'), otra = cnt(r => r.st === 'En otra organización'), no = cnt(r => r.st === 'No existe en Kira'), dupc = cnt(r => r.dupN > 1), err = cnt(r => /^Error/.test(r.st));
    const orgs = {}; rows.filter(r => r.org != null && r.name != null && r.dupN).forEach(r => orgs[r.org || '(sin organización)'] = (orgs[r.org || '(sin organización)'] || 0) + 1);
    const days = {}; rows.filter(r => r.created).forEach(r => { const d = dt(r.created).slice(0, 10); days[d] = (days[d] || 0) + 1; });
    const stat = (a, t, c) => `<div class="stat"><b${c ? ` style="color:${c}"` : ''}>${a}</b><span>${t}</span></div>`;
    const pill = r => r.st === 'Correcta' ? 'p-ok' : /Duplicada|otra/.test(r.st) ? 'p-warn' : 'p-bad';
    $('#vesview').innerHTML = `<div class="stats">${stat(codes.length, 'Códigos revisados')}${stat(ok, 'En la organización que corresponde', '#1f7a4d')}${stat(otra, 'En otra organización', otra ? '#b26a00' : '')}${stat(dupc, 'Códigos duplicados', dupc ? '#b26a00' : '')}${stat(no, 'No existen en Kira', no ? '#b3261e' : '')}${err ? stat(err, 'Con error', '#b3261e') : ''}</div>
      <div style="display:flex;gap:24px;flex-wrap:wrap;margin-bottom:10px">
        <div><b style="font-size:13px">Organizaciones encontradas</b><table style="margin-top:4px"><tbody>${Object.entries(orgs).sort((a, b) => b[1] - a[1]).map(([o, v]) => `<tr><td>${esc(o)}</td><td style="text-align:right">${v}</td></tr>`).join('')}</tbody></table></div>
        <div><b style="font-size:13px">Escuelas creadas por día</b><table style="margin-top:4px"><tbody>${Object.entries(days).sort((a, b) => a[0].split('/').reverse().join('').localeCompare(b[0].split('/').reverse().join(''))).map(([d, v]) => `<tr><td>${esc(d)}</td><td style="text-align:right">${v}</td></tr>`).join('')}</tbody></table></div></div>
      <div style="overflow:auto;max-height:55vh"><table><thead><tr><th>Código</th><th>Escuela</th><th>Organización</th><th>Creada en Kira</th><th style="text-align:right">Alumnos</th><th style="text-align:right">Maestros</th><th style="text-align:right">Clases</th><th>Resultado</th></tr></thead><tbody>
      ${rows.map(r => `<tr><td class="mono">${esc(r.code)}</td><td>${esc(r.name || '')}</td><td>${esc(r.org || '')}</td><td>${esc(r.fecha || '')}</td><td style="text-align:right">${r.est ?? ''}</td><td style="text-align:right">${r.doc ?? ''}</td><td style="text-align:right">${r.cls ?? ''}</td><td><span class="pill ${pill(r)}">${esc(r.st)}</span></td></tr>`).join('')}</tbody></table></div>`;
    const toCsv = L => '﻿' + L.map(l => l.map(v => { v = String(v ?? ''); return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }).join(',')).join('\r\n');
    $('#vesdl').classList.remove('hidden');
    $('#vesdl').onclick = () => { const L = [['Código_CE', 'Nombre en Kira', 'Organización', 'Organización que corresponde', 'Fecha de creación en Kira', 'Alumnos', 'Maestros', 'Clases', 'Resultado']].concat(rows.map(r => [r.code, r.name || '', r.org || '', $('#vesorg').value, r.fecha || '', r.est ?? '', r.doc ?? '', r.cls ?? '', r.st]));
      const el = document.createElement('a'); el.href = URL.createObjectURL(new Blob([toCsv(L)], { type: 'text/csv;charset=utf-8' })); el.download = 'validacion_escuelas_' + ymdOf(new Date()) + '.csv'; root.appendChild(el); el.click(); el.remove(); };
    msg($('#vesmsg'), `Listo: ${codes.length} códigos · ${ok} correctos` + (otra ? ` · ${otra} en otra organización` : '') + (dupc ? ` · ${dupc} duplicados` : '') + (no ? ` · ${no} no existen` : ''), otra || no || dupc || err ? 'warn' : 'ok');
  };
  // ---------- Validar carga: ¿quedaron en Kira las personas de la carga? (solo lectura) ----------
  const vcaDate = o => { if (!o || typeof o !== 'object') return null; let best = null;
    const walk = (x, d) => { if (!x || typeof x !== 'object' || d > 2) return; for (const [k, v] of Object.entries(x)) {
      if (v && typeof v !== 'object' && /^(createdat|invitedat|joinedat|addedat|enrolledat|assignedat|membershipcreatedat|datejoined)$/i.test(k)) { const t = Date.parse(typeof v === 'number' && v < 1e12 ? v * 1000 : v); if (!isNaN(t) && (best == null || t > best)) best = t; }
      else if (v && typeof v === 'object' && !Array.isArray(v)) walk(v, d + 1); } };
    walk(o, 0); return best; };
  const vcaFmt = t => t == null ? '' : new Date(t).toLocaleString('es-SV', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const vcaMail = o => String(o.email || (o.user && o.user.email) || '').trim().toLowerCase();
  $('#vcago').onclick = async () => {
    const f = $('#vcafile').files && $('#vcafile').files[0];
    const pat = ($('#vcapat').value || '{codigo}@clases.edu.sv').trim().toLowerCase();
    const asigQ = cn($('#vcaasig').value || ''); const isAsig = x => asigQ && new RegExp('\\b' + asigQ.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b').test(cn(x.name));
    let head = null, rows = [], mode;
    if (f) {
      mode = 'csv';
      const T = parseCSV((await f.text()).replace(/^\ufeff/, '')).filter(r => r.some(c => String(c).trim()));
      head = T[0] || []; const H = head.map(cn), col = re => H.findIndex(h => re.test(h));
      const c = { code: col(/^codigo_ce$|^codigo ce$|^codigo$|^code$/), mail: col(/^email$|^correo$|^correo electronico$/), cls: col(/classname/), rol: col(/^rol$|^tipo correo$/),
        gr: col(/^grade$|^grado/), tr: col(/^track$/), st: col(/^subtrack$/), sec: col(/^section$|^seccion$/), tu: col(/^turno$/), as: col(/^subject$|^asignatura$/) };
      // Sin ClassName: se arma la clase con grado, track, subtrack, sección, turno y materia (ej. «Limpieza Docentes»)
      const byParts = c.cls < 0 && [c.gr, c.sec, c.tu, c.as].every(x => x >= 0);
      if (c.code < 0 || c.mail < 0 || (c.cls < 0 && !byParts)) return msg($('#vcamsg'), 'El archivo debe tener CODIGO_CE (o code), EMAIL (o CORREO) y ClassName, o bien grado, sección, turno y materia.', 'bad');
      const g = (r, i) => i >= 0 ? String(r[i] || '').trim() : '';
      var vcaApe = col(/^apellido/);
      rows = T.slice(1).map((r, i) => { const o = { i, raw: r, ape: vcaApe >= 0 ? String(r[vcaApe] || '').trim() : '', code: g(r, c.code).replace(/^'/, ''), mail: g(r, c.mail).toLowerCase(), rol: g(r, c.rol) };
        if (byParts) { o.parts = { grado: g(r, c.gr), track: g(r, c.tr) || '-', sub: g(r, c.st) || '-', sec: g(r, c.sec), turno: g(r, c.tu), asig: g(r, c.as) }; o.cls = [o.parts.grado, o.parts.track, o.parts.sub, o.parts.sec, o.parts.turno, o.parts.asig].join(' ').replace(/\s+/g, ' '); }
        else o.cls = g(r, c.cls).replace(/\s+/g, ' ');
        return o; });
    } else {
      mode = 'codes';
      let all = $('#vcacodes').value.match(/\b\d{4,6}\b/g) || [];
      // Si la lista completa está pegada varias veces seguidas, se toma una sola vez
      var vcaRep = 1; for (const t of [5, 4, 3, 2]) { if (all.length % t) continue; const L = all.length / t; if (new Set(all.slice(0, L)).size > 1 && all.every((x, i) => x === all[i % L])) { vcaRep = t; all = all.slice(0, L); break; } }
      const cnt = new Map(); all.forEach(x => cnt.set(x, (cnt.get(x) || 0) + 1));
      rows = [...cnt.entries()].map(([code, n], i) => ({ i, code, n, mail: pat.replace('{codigo}', code) }));
    }
    if (!rows.length) return msg($('#vcamsg'), 'Sube el CSV de la carga o pega los códigos.', 'bad');
    const MT = meter(); $('#vcaretry').classList.add('hidden'); const btn = $('#vcago'); btn.disabled = true; ['#vcadl1', '#vcadl2', '#vcadl3'].forEach(q => $(q).classList.add('hidden')); $('#vcaview').innerHTML = '';
    try { await headers(true); } catch (e) { btn.disabled = false; return msg($('#vcamsg'), e.message, 'bad'); }
    // Filas repetidas en el archivo (mismo correo, misma clase)
    if (mode === 'csv') { const seen = new Map(); for (const r of rows) { const k = r.code + '|' + r.mail + '|' + cn(r.cls); if (seen.has(k)) r.repOf = seen.get(k) + 2; else seen.set(k, r.i); } }
    const byCode = new Map(); rows.forEach(r => { if (!byCode.has(r.code)) byCode.set(r.code, []); byCode.get(r.code).push(r); });
    const codes = [...byCode.keys()]; const S = []; let k = 0, done = 0;
    let gTerm = mode === 'codes' ? 'Co-Docente' : ''; if (mode === 'csv') { const cnt = new Map(); rows.forEach(r => r.ape && cnt.set(r.ape, (cnt.get(r.ape) || 0) + 1)); const top = [...cnt.entries()].sort((a, b) => b[1] - a[1])[0]; if (top && top[1] >= rows.length * 0.6 && top[0].length >= 4) gTerm = top[0]; }
    // La búsqueda de personas (ej. todos los «Co-Docente») corre al mismo tiempo que se cargan escuelas y clases
    const gP = gTerm && codes.length >= 10 ? globalIdx(gTerm).catch(() => null) : null;
    await prep(codes, $('#vcamsg'), true);
    if (gP) msg($('#vcamsg'), `Buscando «${gTerm}» en Kira…`);
    const gIdx = gP ? await gP : null;
    const work = async () => { while (k < codes.length) { const code = codes[k++], R = byCode.get(code);
      const s = { code, name: '', dupCE: 0, err: '' };
      try {
        const sc = await findSchools(code); s.dupCE = sc.length;
        if (!sc.length) { R.forEach(r => r.st = 'El CE no existe en Kira'); }
        else {
          s.name = sc[0].name || '';
          const cls = await getClasses(sc.map(x => x.schoolId));
          s.asigCls = asigQ ? cls.filter(isAsig) : [];
          const byName = new Map(); cls.forEach(x => { const n = cn(x.name); if (!byName.has(n)) byName.set(n, []); byName.get(n).push(x); });
          // Comparación por partes (grado + sección + turno + materia, con track y subtrack) para archivos sin ClassName
          const pk = (gr, tr, se, tu, as) => [cn(gr).replace(/\D/g, ''), cn(tr).replace(/^-$/, ''), cn(se), cn(tu), cmSubj('x - - A M T ' + as)].join('|');
          const byKey = new Map(); cls.forEach(x => { if (cmTipo(x.name) !== 'Regular') return; const q = partsOfClass(x); const kk = pk(q.grado, q.track, q.seccion, q.turno, q.asig); if (!byKey.has(kk)) byKey.set(kk, []); byKey.get(kk).push(x); });
          const sameOf = r => { if (!r.parts) return byName.get(cn(r.cls)) || []; const P = r.parts; let L = byKey.get(pk(P.grado, P.track, P.sec, P.turno, P.asig)) || [];
            if (L.length > 1 && cn(P.sub) !== '-') { const sub = cn(P.sub), f = L.filter(x => { const q = cn(partsOfClass(x).subtrack); return q && q !== '-' && (sub.startsWith(q) || q.startsWith(sub.split(' ')[0])); }); if (f.length) L = f; }
            return L; };
          // Personas de la escuela: estado y fecha de alta
          // Clases que hay que abrir: en CSV, las de la carga; por códigos, todas las de la escuela (se reutilizan si ya se abrieron)
          // Si la lista de clases de Kira ya trae los docentes con correo, no hace falta abrir esas clases para validar docentes
          const roster = new Map(), pick = new Map();
          for (const x of cls) { const T = peopleOfClass(x, 'teacher'); const m = new Map(); for (const o of T) { const e = vcaMail(o); if (e) m.set(e, { role: 'teacher', o, pk: true }); } if (m.size) pick.set(x.classId, m); }
          const pickOK = pick.size > 0;
          const isT = r => !/student|estudiante|alumno/i.test(r.rol || 'teacher');
          let want;
          if (mode === 'csv') { want = [...new Set(R.flatMap(r => { const ids = sameOf(r).map(x => x.classId); return pickOK && isT(r) && ids.some(id => pick.get(id) && pick.get(id).has(r.mail)) ? [] : ids; }))]; }
          else want = pickOK ? [] : cls.map(x => x.classId);
          if (pickOK) for (const x of cls) roster.set(x.classId, pick.get(x.classId) || new Map());
          // Si hay menos personas que clases (ej. co-docentes), se consulta por persona: 1 consulta por persona en vez de 1 por clase
          const emails = [...new Set(R.flatMap(r => mode === 'codes' ? [r.mail, 'cod' + r.mail] : [r.mail]))];
          if (want.length && (mode === 'codes' || emails.length * 1.3 + 3 < want.length)) {
            const idx = new Map(); if (gIdx) for (const e of emails) if (gIdx.has(e)) idx.set(e, gIdx.get(e));
            if (!gIdx || R.some(r => !idx.has(r.mail) && !idx.has('cod' + r.mail))) for (const o of [...new Set(sc.map(x => x.orgId || x.schoolId).filter(Boolean))]) { try { for (const [m, pp] of await peopleOf(o)) if (!idx.has(m)) idx.set(m, pp); } catch (e) {} }
            const L = emails.filter(e => idx.has(e)); let jj = 0, fail = false;
            if (L.length) {
              for (const x of cls) if (!roster.has(x.classId)) roster.set(x.classId, new Map());
              const wP = async () => { while (jj < L.length) { const e = L[jj++], pp = idx.get(e), uid = pp.userId || pp.id || (pp.user && pp.user.id); if (!uid) { fail = true; continue; }
                try { for (const c of await personClasses(uid)) { if (c.archived) continue; const m = roster.get(c.classId); if (!m) continue;
                    const z = { role: /student/i.test(c.roleInClass || c.role || '') ? 'student' : 'teacher', o: { status: pp.status, joinedAt: c.joinedAt }, per: true }; const prev = m.get(e);
                    if (!prev) m.set(e, z); else if (prev.role !== z.role) m.set(e, { ...(prev.role === 'teacher' ? prev : z), both: true }); } }
                catch (err) { fail = true; } } };
              await Promise.all([wP(), wP(), wP(), wP(), wP(), wP()]);
              // Si todas las personas se pudieron leer, ya no hace falta abrir las clases (las que no están en idx se revisan en su clase)
              if (!fail) { const rest = new Set(emails.filter(e => !idx.has(e))); want = mode === 'csv' ? [...new Set(R.filter(r => rest.has(r.mail)).flatMap(r => sameOf(r).map(x => x.classId)))] : []; }
            }
          }
          let j = 0;
          // Si alguien aparece como docente y como estudiante en la misma clase, se conserva «docente» y se marca
          const w2 = async () => { while (j < want.length) { const id = want[j++]; try { const L = await rosterCached(id);
            const m = new Map(); for (const z of L) { const e = vcaMail(z.o); if (!e) continue; const prev = m.get(e);
              if (!prev) m.set(e, z); else if (prev.role !== z.role) m.set(e, { ...(prev.role === 'teacher' ? prev : z), both: true }); }
            roster.set(id, m); } catch (e) { roster.set(id, null); } } };
          await Promise.all([w2(), w2(), w2(), w2(), w2(), w2(), w2(), w2()]);
          const inAny = (mail, ids) => { for (const id of ids) { const m = roster.get(id); if (m && m.has(mail)) return m.get(mail); } return null; };
          const allIds = cls.map(x => x.classId);
          // Co-docente con correo «cod» + código (ej. cod13831@clases.edu.sv)
          if (mode === 'codes') for (const r of R) if (!inAny(r.mail, allIds)) { const alt = 'cod' + r.mail; if (inAny(alt, allIds)) { r.mailOrig = r.mail; r.mail = alt; } }
          // La lista de personas de la escuela solo se pide si la clase no trae estado o fecha, o si alguien no aparece
          const need = R.some(r => { const h = inAny(r.mail, mode === 'csv' ? sameOf(r).map(x => x.classId) : allIds); return !h || !statusOf(h.o) || vcaDate(h.o) == null; });
          const pIdx = new Map(); if (need) for (const o of [...new Set(sc.map(x => x.orgId || x.schoolId).filter(Boolean))]) { try { for (const [m, pp] of await peopleOf(o)) if (!pIdx.has(m)) pIdx.set(m, pp); } catch (e) {} }
          if (mode === 'codes') for (const r of R) if (!r.mailOrig && !pIdx.has(r.mail) && pIdx.has('cod' + r.mail) && !inAny(r.mail, allIds)) { r.mailOrig = r.mail; r.mail = 'cod' + r.mail; }
          for (const r of R) {
            const hh = inAny(r.mail, mode === 'csv' ? sameOf(r).map(x => x.classId) : allIds);
            const p = pIdx.get(r.mail); const stx = (hh && statusOf(hh.o)) || statusOf(p); r.estado = stx ? (/INVIT|PENDING/.test(stx) ? 'Invitado (no ha activado)' : 'Activo') : (p || (hh && !hh.pk) ? 'Activo' : '');
            if (mode === 'csv') {
              const same = sameOf(r); if (r.parts && same.length === 1) r.kcls = same[0].name;
              r.dupCls = same.length;
              if (!same.length) { const alt = r.parts ? cls.filter(x => { const q = partsOfClass(x); return cmTipo(x.name) === 'Regular' && cn(q.grado).replace(/\D/g, '') === cn(r.parts.grado).replace(/\D/g, '') && cn(q.seccion) === cn(r.parts.sec) && cmSubj(x.name) === cmSubj('x - - A M T ' + r.parts.asig); }) : cls.filter(x => sinTurno(x.name) === sinTurno(r.cls)); r.st = 'La clase no existe en Kira'; if (alt.length) r.det = 'Parecida: ' + alt.map(x => x.name).join(' | '); }
              else { const hit = same.map(x => ({ x, m: roster.get(x.classId) })).find(z => z.m && z.m.has(r.mail));
                if (same.every(x => roster.get(x.classId) == null)) r.st = 'No se pudo leer la clase';
                else if (!hit) r.st = p || inAny(r.mail, cls.map(x => x.classId)) ? 'Está en la escuela pero no en la clase' : 'El correo no está en Kira (escuela)';
                else { const h = hit.m.get(r.mail); const wantT = !/student|estudiante|alumno/i.test(r.rol || 'teacher');
                  r.st = h.both || (h.role === 'teacher') === wantT ? 'Está en Kira' : `Está en la clase con otro rol (${h.role === 'teacher' ? 'docente' : 'estudiante'})`;
                  if (h.both) { r.both = true; r.det = (r.det ? r.det + ' · ' : '') + 'También aparece como estudiante en esta clase'; }
                  r.fecha = vcaDate(h.o) ?? vcaDate(p); }
                if (same.length > 1) r.det = (r.det ? r.det + ' · ' : '') + `Clase duplicada en Kira (${same.length})`; }
              if (r.fecha == null) r.fecha = vcaDate(p);
            } else {
              const inCls = cls.filter(x => { const m = roster.get(x.classId); return m && m.has(r.mail); });
              r.enKira = inCls.length; r.fecha = (hh ? vcaDate(hh.o) : null) ?? vcaDate(p);
              const names = inCls.map(x => cn(x.name)); r.dupEn = names.length - new Set(names).size;
              const dupNames = [...byName.values()].filter(v => v.length > 1).map(v => v[0].name); r.dupCls = dupNames.length; r.dupList = dupNames;
              if (r.mailOrig) r.det = `Correo con otro formato: ${r.mail}`;
              r.st = !p && !inCls.length ? 'El co-docente no está en Kira' : r.enKira === r.n ? 'Completo' : r.enKira < r.n ? `Faltan ${r.n - r.enKira} clase(s)` : `En Kira tiene ${r.enKira - r.n} clase(s) de más`;
              if (asigQ) { r.nAsig = s.asigCls.length; const enA = s.asigCls.filter(x => { const m = roster.get(x.classId); return m && m.has(r.mail); }); r.enAsig = enA.length;
                r.faltaAsig = s.asigCls.filter(x => !enA.includes(x)).map(x => x.name); r.fueraAsig = inCls.filter(x => !isAsig(x)).map(x => x.name);
                if (r.nAsig && r.enAsig < r.nAsig && r.st === 'Completo') r.st = `Le faltan ${r.nAsig - r.enAsig} clase(s) de ${$('#vcaasig').value}`;
                if (!r.nAsig && r.st !== 'El co-docente no está en Kira') r.det = `La escuela no tiene clases de ${$('#vcaasig').value}`; }
              r.clases = inCls.map(x => x.name);
            }
          }
        }
      } catch (e) { s.err = e.message; R.forEach(r => r.st = 'Error: ' + e.message); }
      S.push(s); done++; msg($('#vcamsg'), `Validando en Kira… ${done}/${codes.length} CE`); } };
    await Promise.all(Array.from({ length: 10 }, work));
    btn.disabled = false;
    const order = new Map(codes.map((c, i) => [c, i])); S.sort((a, b) => order.get(a.code) - order.get(b.code));
    const stat = (a, t, c) => `<div class="stat"><b${c ? ` style="color:${c}"` : ''}>${a}</b><span>${t}</span></div>`;
    const days = {}; rows.filter(r => r.fecha != null).forEach(r => { const d = vcaFmt(r.fecha).slice(0, 10); days[d] = (days[d] || 0) + 1; });
    const daysHtml = `<div style="margin:6px 0 10px"><b style="font-size:13px">Fecha de alta en Kira</b> <span class="hint" style="margin:0">(cuándo se agregó la persona a la clase o a la escuela)</span><table style="margin-top:4px"><tbody>${Object.entries(days).sort((a, b) => a[0].split('/').reverse().join('').localeCompare(b[0].split('/').reverse().join(''))).map(([d, v]) => `<tr><td>${esc(d)}</td><td style="text-align:right">${v}</td></tr>`).join('') || '<tr><td class="hint">Kira no devolvió fechas</td></tr>'}</tbody></table></div>`;
    const toCsv = L => '﻿' + L.map(l => l.map(v => { v = String(v ?? ''); return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }).join(',')).join('\r\n');
    const dl = (L, name) => { const el = document.createElement('a'); el.href = URL.createObjectURL(new Blob([toCsv(L)], { type: 'text/csv;charset=utf-8' })); el.download = name; root.appendChild(el); el.click(); el.remove(); };
    const pillOf = st => /^(Está en Kira|Completo)$/.test(st) ? 'p-ok' : /no existe|no está|Error|No se pudo/i.test(st) ? 'p-bad' : 'p-warn';
    if (mode === 'csv') {
      const ok = rows.filter(r => r.st === 'Está en Kira' && !r.repOf).length, rep = rows.filter(r => r.repOf).length;
      const cntSt = t => rows.filter(r => r.st === t).length;
      const per = S.map(s => { const R = byCode.get(s.code); return { s, n: R.length, ok: R.filter(r => r.st === 'Está en Kira' && !r.repOf).length, noCls: R.filter(r => r.st === 'La clase no existe en Kira').length, noIn: R.filter(r => /no en la clase|no está en Kira/.test(r.st || '')).length, rol: R.filter(r => /otro rol/.test(r.st || '')).length, rep: R.filter(r => r.repOf).length, dupCls: new Set(R.filter(r => r.dupCls > 1).map(r => cn(r.cls))).size, nAsig: (s.asigCls || []).length, asigEnCarga: new Set(R.filter(r => asigQ && new RegExp('\\b' + asigQ + '\\b').test(cn(r.cls))).map(r => cn(r.cls))).size, f: R.map(r => r.fecha).filter(x => x != null) }; });
      $('#vcaview').innerHTML = `<div class="stats">${stat(rows.length, 'Filas en la carga')}${stat(ok, 'Están en Kira', '#1f7a4d')}${stat(cntSt('Está en la escuela pero no en la clase') + cntSt('El correo no está en Kira (escuela)'), 'No quedaron en su clase', '#b3261e')}${stat(cntSt('La clase no existe en Kira'), 'Clase no existe', '#b3261e')}${stat(rows.filter(r => /otro rol/.test(r.st || '')).length, 'Con otro rol', '#b26a00')}${rows.some(r => r.both) ? stat(rows.filter(r => r.both).length, 'Docente que también está como estudiante', '#b26a00') : ''}${stat(rep, 'Filas repetidas en el archivo', rep ? '#b26a00' : '')}${stat(S.filter(s => s.dupCE > 1).length, 'CE duplicados en Kira', '#b26a00')}${stat(cntSt('El CE no existe en Kira'), 'Filas de CE que no existen', '#b3261e')}</div>${daysHtml}
        <div style="overflow:auto;max-height:55vh"><table><thead><tr><th>Código</th><th>Escuela</th><th style="text-align:right">Filas</th><th style="text-align:right">En Kira</th><th style="text-align:right">No quedaron</th><th style="text-align:right">Clase no existe</th><th style="text-align:right">Otro rol</th><th style="text-align:right">Repetidas</th><th>Duplicados en Kira</th>${asigQ ? `<th style="text-align:right">Clases de ${esc($('#vcaasig').value)} en Kira</th><th style="text-align:right">De ${esc($('#vcaasig').value)} en la carga</th>` : ''}<th>Alta en Kira</th><th>Resultado</th></tr></thead><tbody>
        ${per.map(x => { const full = x.ok === x.n - x.rep; const fmin = x.f.length ? vcaFmt(Math.min(...x.f)) : '', fmax = x.f.length ? vcaFmt(Math.max(...x.f)) : '';
          return `<tr><td class="mono">${esc(x.s.code)}</td><td>${x.s.dupCE ? esc(x.s.name) : '<span class="bad">No existe en Kira</span>'}</td><td style="text-align:right">${x.n}</td><td style="text-align:right">${x.ok}</td><td style="text-align:right">${x.noIn || ''}</td><td style="text-align:right">${x.noCls || ''}</td><td style="text-align:right">${x.rol || ''}</td><td style="text-align:right">${x.rep || ''}</td><td>${[x.s.dupCE > 1 ? `CE ×${x.s.dupCE}` : '', x.dupCls ? `${x.dupCls} clase(s) duplicada(s)` : ''].filter(Boolean).join(' · ')}</td>${asigQ ? `<td style="text-align:right">${x.nAsig}</td><td style="text-align:right">${x.asigEnCarga}${x.asigEnCarga !== x.nAsig ? ' <span class="pill p-warn">≠</span>' : ''}</td>` : ''}<td>${fmin === fmax ? fmin : fmin + ' – ' + fmax}</td><td><span class="pill ${full ? 'p-ok' : 'p-bad'}">${full ? 'Completo' : 'Incompleto'}</span></td></tr>`; }).join('')}</tbody></table></div>`;
      const st2 = r => r.repOf ? `Fila repetida (igual a la fila ${r.repOf})` : r.st;
      $('#vcadl1').onclick = () => dl([['Fila', 'Código_CE', 'Correo', 'Clase', 'Rol', 'Resultado', 'Estado de la cuenta', 'Alta en Kira', 'Detalle']].concat(rows.map(r => [r.i + 2, r.code, r.mail, r.cls, r.rol, st2(r), r.estado || '', vcaFmt(r.fecha), [r.det, r.kcls ? 'Clase en Kira: ' + r.kcls : ''].filter(Boolean).join(' · ')])), 'validacion_carga_por_fila_' + ymdOf(new Date()) + '.csv');
      $('#vcadl2').onclick = () => dl([['Código_CE', 'Escuela', 'Filas', 'En Kira', 'No quedaron en su clase', 'Clase no existe', 'Otro rol', 'Repetidas en archivo', 'CE duplicado en Kira', 'Clases duplicadas en Kira', ...(asigQ ? [`Clases de ${$('#vcaasig').value} en Kira`, `Clases de ${$('#vcaasig').value} en la carga`] : []), 'Resultado']].concat(per.map(x => [x.s.code, x.s.name, x.n, x.ok, x.noIn, x.noCls, x.rol, x.rep, x.s.dupCE > 1 ? x.s.dupCE : '', x.dupCls || '', ...(asigQ ? [x.nAsig, x.asigEnCarga] : []), x.ok === x.n - x.rep ? 'Completo' : 'Incompleto'])), 'validacion_carga_por_escuela_' + ymdOf(new Date()) + '.csv');
      $('#vcadl3').onclick = () => dl([head].concat(rows.filter(r => !r.repOf && r.st !== 'Está en Kira').map(r => r.raw)), 'carga_faltantes_' + ymdOf(new Date()) + '.csv');
      ['#vcadl1', '#vcadl2', '#vcadl3'].forEach(q => $(q).classList.remove('hidden'));
      const isSt = r => /student|estudiante|alumno/i.test(r.rol || '');
      const rolTxt = [['Estudiantes', rows.filter(isSt)], ['Docentes', rows.filter(r => !isSt(r))]].filter(([, L]) => L.length).map(([t, L]) => `${t}: ${L.filter(r => r.st === 'Está en Kira' && !r.repOf).length} de ${L.filter(r => !r.repOf).length} en Kira`).join(' · ');
      $('#vcaview').insertAdjacentHTML('afterbegin', `<p style="margin:0 0 8px"><b>${esc(rolTxt)}</b></p>`);
      msg($('#vcamsg'), `Listo: ${rows.length} filas · ${ok} en Kira · ${rows.length - ok - rep} con problema` + (rep ? ` · ${rep} repetidas en el archivo` : '') + ' · ' + rolTxt + MT(), ok === rows.length - rep ? 'ok' : 'warn'); $('#vcaretry').classList.toggle('hidden', !rows.some(r => /^Error|No se pudo/.test(r.st || '')));
    } else {
      const comp = rows.filter(r => r.st === 'Completo').length;
      $('#vcaview').innerHTML = `<div class="stats">${stat(rows.length, 'Códigos')}${stat(rows.reduce((t, r) => t + r.n, 0), 'Clases esperadas (veces que se repite cada código)')}${stat(comp, 'Completos', '#1f7a4d')}${stat(rows.filter(r => /^Faltan/.test(r.st || '')).length, 'Les faltan clases', '#b3261e')}${stat(rows.filter(r => /de más/.test(r.st || '')).length, 'Con clases de más', '#b26a00')}${stat(rows.filter(r => /no está en Kira|no existe/.test(r.st || '')).length, 'Co-docente o CE no existe', '#b3261e')}${stat(S.filter(s => s.dupCE > 1).length, 'CE duplicados en Kira', '#b26a00')}</div>${daysHtml}
        <div style="overflow:auto;max-height:55vh"><table><thead><tr><th>Código</th><th>Escuela</th><th>Co-docente</th><th>Cuenta</th><th style="text-align:right">Veces en la lista</th><th style="text-align:right">Clases en Kira</th>${asigQ ? `<th style="text-align:right">Clases de ${esc($('#vcaasig').value)} en la escuela</th><th style="text-align:right">Co-docente en ${esc($('#vcaasig').value)}</th><th>Le falta</th>` : ''}<th>Duplicados</th><th>Alta en Kira</th><th>Resultado</th></tr></thead><tbody>
        ${rows.map(r => { const s = S.find(x => x.code === r.code) || {}; return `<tr><td class="mono">${esc(r.code)}</td><td>${s.dupCE ? esc(s.name) : '<span class="bad">No existe en Kira</span>'}</td><td>${esc(r.mail)}</td><td>${esc(r.estado || '')}</td><td style="text-align:right">${r.n}</td><td style="text-align:right">${r.enKira ?? ''}</td>${asigQ ? `<td style="text-align:right">${r.nAsig ?? ''}</td><td style="text-align:right">${r.enAsig ?? ''}${r.nAsig != null && r.enAsig === r.nAsig ? ' <span class="pill p-ok">todas</span>' : ''}</td><td style="font-size:12px">${esc((r.faltaAsig || []).join(' | '))}</td>` : ''}<td>${[s.dupCE > 1 ? `CE ×${s.dupCE}` : '', r.dupCls ? `${r.dupCls} clase(s) duplicada(s) en la escuela` : '', r.dupEn ? `está ${r.dupEn} vez(es) de más en clases con el mismo nombre` : ''].filter(Boolean).join(' · ')}</td><td>${vcaFmt(r.fecha)}</td><td><span class="pill ${pillOf(r.st)}">${esc(r.st || '')}</span></td></tr>`; }).join('')}</tbody></table></div>`;
      $('#vcadl1').onclick = () => dl([['Código_CE', 'Escuela', 'Co-docente', 'Estado de la cuenta', 'Veces en la lista', 'Clases en Kira', 'Resultado', 'Alta en Kira', 'Clases duplicadas en la escuela', 'Clases donde está', ...(asigQ ? [`Clases de ${$('#vcaasig').value} en la escuela`, `Co-docente en ${$('#vcaasig').value}`, `Le falta en ${$('#vcaasig').value}`, `Está en clases que no son de ${$('#vcaasig').value}`] : [])]].concat(rows.map(r => { const s = S.find(x => x.code === r.code) || {}; return [r.code, s.name || '', r.mail, r.estado || '', r.n, r.enKira ?? '', r.st || '', vcaFmt(r.fecha), (r.dupList || []).join(' | '), (r.clases || []).join(' | '), ...(asigQ ? [r.nAsig ?? '', r.enAsig ?? '', (r.faltaAsig || []).join(' | '), (r.fueraAsig || []).join(' | ')] : [])]; })), 'validacion_codocentes_' + ymdOf(new Date()) + '.csv');
      $('#vcadl1').classList.remove('hidden');
      msg($('#vcamsg'), `Listo: ${rows.length} códigos · ${comp} completos · ${rows.length - comp} con diferencias` + (vcaRep > 1 ? ` · la lista venía pegada ${vcaRep} veces seguidas: se contó una sola vez` : '') + MT(), comp === rows.length && vcaRep === 1 ? 'ok' : 'warn'); $('#vcaretry').classList.toggle('hidden', !rows.some(r => /^Error|No se pudo/.test(r.st || '')));
    }
  };
  // ---------- Clases por materia: las clases de cada escuela como en Kira → Clases (solo lectura) ----------
  const cmSubj = n => { const a = cn(partsOfClass({ name: n }).asig); return /lengua/.test(a) ? 'Lenguaje' : /matem/.test(a) ? 'Matemática' : /cienc/.test(a) ? 'Ciencias' : (partsOfClass({ name: n }).asig || 'Otra'); };
  const cmTipo = n => { const t = cn(partsOfClass({ name: n }).tipo); return /refuerzo/.test(t) ? 'Refuerzo' : /remedia/.test(t) ? 'Remediación' : 'Regular'; };
  $('#cmgo').onclick = async () => {
    const all = $('#cmcodes').value.match(/\b\d{4,6}\b/g) || [];
    if (!all.length) return msg($('#cmmsg'), 'Pega al menos un código.', 'bad');
    const cnt = new Map(); all.forEach(x => cnt.set(x, (cnt.get(x) || 0) + 1));
    const codes = [...cnt.keys()], soloReg = $('#cmreg').checked;
    const MT = meter(); $('#cmretry').classList.add('hidden'); const btn = $('#cmgo'); btn.disabled = true; ['#cmdl1', '#cmdl2'].forEach(q => $(q).classList.add('hidden')); $('#cmview').innerHTML = '';
    await prep(codes, $('#cmmsg'), true);
    const S = []; let k = 0, done = 0;
    const work = async () => { while (k < codes.length) { const code = codes[k++]; const s = { code, veces: cnt.get(code), name: '', found: false, dupCE: 0, cls: [] };
      try { const sc = await findSchools(code); s.dupCE = sc.length;
        if (sc.length) { s.found = true; s.name = sc[0].name || ''; s.org = [...new Set(sc.map(x => x.parentOrgName || ''))].filter(Boolean).join(' | ');
          s.cls = (await getClasses(sc.map(x => x.schoolId))).map(x => ({ name: x.name || '', grado: x.gradeLevel || partsOfClass(x).grado || '', asig: cmSubj(x.name), tipo: cmTipo(x.name), teacher: x.primaryTeacherName || '' })); }
      } catch (e) { s.err = e.message; }
      S.push(s); done++; msg($('#cmmsg'), `Leyendo clases en Kira… ${done}/${codes.length} escuelas`); } };
    await Promise.all([work(), work(), work(), work(), work()]);
    btn.disabled = false;
    const order = new Map(codes.map((c, i) => [c, i])); S.sort((a, b) => order.get(a.code) - order.get(b.code));
    const MATS = ['Lenguaje', 'Matemática', 'Ciencias'];
    for (const s of S) { const use = s.cls.filter(c => !soloReg || c.tipo === 'Regular');
      s.n = {}; for (const m of MATS) s.n[m] = use.filter(c => c.asig === m).length; s.otras = use.filter(c => !MATS.includes(c.asig)).length; s.total = s.cls.length;
      s.ref = s.cls.filter(c => c.tipo !== 'Regular').length;
      const names = s.cls.map(c => cn(c.name)); s.dupCls = [...new Set(names.filter((n, i) => names.indexOf(n) !== i))].length; s.lmc = MATS.reduce((t, m) => t + s.n[m], 0); }
    const T = { total: 0, lmc: 0, otras: 0, ref: 0, veces: 0, n: Object.fromEntries(MATS.map(m => [m, 0])) };
    for (const s of S) { T.total += s.total; T.lmc += s.lmc; T.otras += s.otras; T.ref += s.ref; T.veces += s.veces; MATS.forEach(m => T.n[m] += s.n[m]); }
    // ¿La lista vino repetida por materia? (misma secuencia pegada varias veces)
    let rep = 1; for (const t of [3, 2, 4, 5]) { if (all.length % t) continue; const L = all.length / t; if (all.every((x, i) => x === all[i % L])) { rep = t; break; } }
    const td = v => `<td style="text-align:right">${v}</td>`;
    const stat = (a, t, c) => `<div class="stat"><b${c ? ` style="color:${c}"` : ''}>${a}</b><span>${t}</span></div>`;
    $('#cmview').innerHTML = `<div class="stats">${stat(S.length, 'Escuelas')}${stat(T.total.toLocaleString(), 'Clases activas en Kira')}${MATS.map(m => stat(T.n[m].toLocaleString(), 'Clases de ' + m + (soloReg ? ' (regular)' : ''))).join('')}${stat(T.ref.toLocaleString(), 'Refuerzo y Remediación')}</div>
      <div class="stats">${MATS.map(m => stat(S.filter(s => s.found && s.n[m] > 0).length, 'Escuelas con ' + m, '#1f7a4d')).join('')}${stat(S.filter(s => s.found && MATS.every(m => s.n[m] > 0)).length, 'Escuelas con las tres materias', '#1f7a4d')}${stat(S.filter(s => s.found && MATS.some(m => !s.n[m])).length, 'Escuelas a las que les falta alguna', S.some(s => s.found && MATS.some(m => !s.n[m])) ? '#b3261e' : '')}${stat(S.filter(s => !s.found).length, 'Códigos que no existen', S.some(s => !s.found) ? '#b3261e' : '')}${stat(S.filter(s => s.dupCE > 1).length, 'CE duplicados', S.some(s => s.dupCE > 1) ? '#b26a00' : '')}${stat(S.filter(s => s.dupCls).length, 'Escuelas con clases repetidas', S.some(s => s.dupCls) ? '#b26a00' : '')}</div>
      ${rep > 1 ? `<p class="hint">La lista pegada se repite ${rep} veces seguidas (${all.length / rep} filas cada vez).</p>` : ''}
      <p class="hint" style="margin:4px 0">Haz clic en una escuela para ver sus clases, como en Kira → Clases.</p>
      <div style="overflow:auto;max-height:60vh"><table><thead><tr><th>Código</th><th>Escuela</th><th>Organización</th><th style="text-align:right">Veces en la lista</th>${MATS.map(m => `<th style="text-align:right">${m}</th>`).join('')}<th style="text-align:right">Otras materias</th><th style="text-align:right">Refuerzo / Remediación</th><th style="text-align:right">Total de clases</th><th>Observaciones</th></tr></thead><tbody>
      ${S.map((s, i) => `<tr class="cmrow" data-i="${i}" style="cursor:pointer"><td class="mono">${esc(s.code)}</td><td>${s.found ? esc(s.name) : `<span class="bad">${s.err ? esc(s.err) : 'No existe en Kira'}</span>`}</td><td>${esc(s.org || '')}</td>${td(s.veces)}${MATS.map(m => td(s.n[m] ?? '')).join('')}${td(s.otras ?? '')}${td(s.ref ?? '')}${td('<b>' + (s.total ?? '') + '</b>')}<td>${[s.found && s.total ? (MATS.filter(m => !s.n[m]).length ? 'Sin ' + MATS.filter(m => !s.n[m]).join(', ') : '') : '', s.dupCE > 1 ? `CE duplicado (${s.dupCE})` : '', s.dupCls ? `${s.dupCls} clase(s) con nombre repetido` : '', s.found && !s.total ? 'Sin clases' : ''].filter(Boolean).map(x => `<span class="pill p-warn">${x}</span>`).join(' ')}</td></tr><tr class="cmdet hidden" data-i="${i}"><td colspan="${MATS.length + 8}"></td></tr>`).join('')}
      <tr><td></td><td><b>Total</b></td><td></td>${td(T.veces)}${MATS.map(m => td('<b>' + T.n[m].toLocaleString() + '</b>')).join('')}${td(T.otras)}${td(T.ref)}${td('<b>' + T.total.toLocaleString() + '</b>')}<td></td></tr></tbody></table></div>`;
    $$('.cmrow').forEach(tr => tr.onclick = () => { const i = +tr.dataset.i, s = S[i], d = $(`.cmdet[data-i="${i}"]`);
      if (!d.classList.contains('hidden')) return d.classList.add('hidden');
      const L = [...s.cls].sort((a, b) => String(a.name).localeCompare(String(b.name), 'es', { numeric: true }));
      d.firstElementChild.innerHTML = L.length ? `<table style="margin:4px 0 8px"><thead><tr><th>Clase</th><th>Nivel de grado</th><th>Asignatura</th><th>Tipo</th><th>Docente principal</th></tr></thead><tbody>${L.map(c => `<tr><td>${esc(c.name)}</td><td>${esc(c.grado)}</td><td>${esc(c.asig)}</td><td>${esc(c.tipo)}</td><td>${esc(c.teacher)}</td></tr>`).join('')}</tbody></table>` : '<span class="hint">Sin clases activas</span>';
      d.classList.remove('hidden'); });
    const toCsv = L => '﻿' + L.map(l => l.map(v => { v = String(v ?? ''); return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }).join(',')).join('\r\n');
    const dl = (L, name) => { const el = document.createElement('a'); el.href = URL.createObjectURL(new Blob([toCsv(L)], { type: 'text/csv;charset=utf-8' })); el.download = name; root.appendChild(el); el.click(); el.remove(); };
    $('#cmdl1').onclick = () => dl([['Código_CE', 'Escuela', 'Organización', 'Veces en la lista', ...MATS, 'Otras materias', 'Refuerzo / Remediación', 'Total de clases', 'Tiene las tres materias', 'Le falta', 'CE duplicado', 'Clases con nombre repetido']].concat(S.map(s => [s.code, s.found ? s.name : 'No existe en Kira', s.org || '', s.veces, ...MATS.map(m => s.n[m]), s.otras, s.ref, s.total, s.found ? (MATS.every(m => s.n[m] > 0) ? 'Sí' : 'No') : '', s.found ? MATS.filter(m => !s.n[m]).join(', ') : '', s.dupCE > 1 ? s.dupCE : '', s.dupCls || ''])), 'clases_por_materia_' + ymdOf(new Date()) + '.csv');
    $('#cmdl2').onclick = () => dl([['Código_CE', 'Escuela', 'Clase', 'Nivel de grado', 'Asignatura', 'Tipo', 'Docente principal']].concat(S.flatMap(s => s.cls.map(c => [s.code, s.name, c.name, c.grado, c.asig, c.tipo, c.teacher]))), 'clases_detalle_' + ymdOf(new Date()) + '.csv');
    ['#cmdl1', '#cmdl2'].forEach(q => $(q).classList.remove('hidden'));
    msg($('#cmmsg'), `Listo: ${S.length} escuelas · con Lenguaje ${S.filter(s => s.n['Lenguaje'] > 0).length} · con Matemática ${S.filter(s => s.n['Matemática'] > 0).length} · con Ciencias ${S.filter(s => s.n['Ciencias'] > 0).length} · con las tres ${S.filter(s => s.found && MATS.every(m => s.n[m] > 0)).length}` + (S.some(s => s.err) ? ` · ${S.filter(s => s.err).length} con error` : '') + MT(), S.some(s => !s.found || s.err) ? 'warn' : 'ok'); $('#cmretry').classList.toggle('hidden', !S.some(s => s.err));
  };
  // ---------- Estudiantes por materia: estudiantes inscritos en las clases de cada escuela (solo lectura) ----------
  $('#emgo').onclick = async () => {
    const all = $('#emcodes').value.match(/\b\d{4,6}\b/g) || [];
    if (!all.length) return msg($('#emmsg'), 'Pega al menos un código.', 'bad');
    const cnt = new Map(); all.forEach(x => cnt.set(x, (cnt.get(x) || 0) + 1));
    const codes = [...cnt.keys()], soloReg = $('#emreg').checked, MATS = ['Lenguaje', 'Matemática', 'Ciencias'];
    const MT = meter(); $('#emretry').classList.add('hidden'); const btn = $('#emgo'); btn.disabled = true; ['#emdl1', '#emdl2', '#emdl3'].forEach(q => $(q).classList.add('hidden')); $('#emview').innerHTML = '';
    try { await headers(true); } catch (e) { btn.disabled = false; return msg($('#emmsg'), e.message, 'bad'); }
    await prep(codes, $('#emmsg'), true);
    const S = []; let k = 0, done = 0, clsDone = 0;
    const work = async () => { while (k < codes.length) { const code = codes[k++]; const s = { code, veces: cnt.get(code), name: '', found: false, dupCE: 0, cls: [] };
      try { const sc = await findSchools(code); s.dupCE = sc.length;
        if (sc.length) { s.found = true; s.name = sc[0].name || ''; s.org = [...new Set(sc.map(x => x.parentOrgName || ''))].filter(Boolean).join(' | ');
          const raw = await getClasses(sc.map(x => x.schoolId));
          // Con «solo regulares» se abren solo las clases regulares de Lenguaje, Matemática y Ciencias
          const open = x => !soloReg || (cmTipo(x.name) === 'Regular' && MATS.includes(cmSubj(x.name)));
          let j = 0, noStatus = false;
          const w2 = async () => { while (j < raw.length) { const x = raw[j++]; const c = { classId: x.classId, name: x.name || '', grado: x.gradeLevel || partsOfClass(x).grado || '', asig: cmSubj(x.name), tipo: cmTipo(x.name), teacher: x.primaryTeacherName || '', st: [] };
            if (!open(x)) { c.skip = true; s.cls.push(c); continue; }
            try { const L = await rosterCached(x.classId); const seen = new Set();
              for (const z of L) { if (z.role !== 'student') continue; const o = z.o, e = vcaMail(o); const key = e || o.userId || o.id; if (!key || seen.has(key)) continue; seen.add(key);
                const stt = statusOf(o); if (!stt) noStatus = true;
                c.st.push({ email: e, name: o.name || [o.firstName, o.lastName].filter(Boolean).join(' ') || (o.user && o.user.name) || '', stt }); } }
            catch (e) { c.err = e.message; }
            s.cls.push(c); clsDone++; } };
          await Promise.all([w2(), w2(), w2(), w2(), w2(), w2(), w2(), w2()]);
          // Estado (invitado): de la clase si lo trae; si no, de la lista de personas de la escuela
          let pIdx = null; if (noStatus) { pIdx = new Map(); for (const o of [...new Set(sc.map(x => x.orgId || x.schoolId).filter(Boolean))]) { try { for (const [m, pp] of await peopleOf(o)) if (!pIdx.has(m)) pIdx.set(m, pp); } catch (e) {} } }
          for (const c of s.cls) for (const x of c.st) { const stt = x.stt || (pIdx && statusOf(pIdx.get(x.email))) || ''; x.inv = /INVIT|PENDING/.test(stt); }
        }
      } catch (e) { s.err = e.message; }
      S.push(s); done++; msg($('#emmsg'), `Leyendo estudiantes en Kira… ${done}/${codes.length} escuelas · ${clsDone.toLocaleString()} clases revisadas`); } };
    await Promise.all([work(), work(), work(), work()]);
    btn.disabled = false;
    const order = new Map(codes.map((c, i) => [c, i])); S.sort((a, b) => order.get(a.code) - order.get(b.code));
    const key = x => x.email || x.name;
    for (const s of S) {
      const use = s.cls.filter(c => !soloReg || c.tipo === 'Regular');
      s.set = {}; s.nCls = {}; for (const m of MATS) { const cs = use.filter(c => c.asig === m); s.nCls[m] = cs.length; s.set[m] = new Set(cs.flatMap(c => c.st.map(key))); }
      const allSt = new Map(); s.cls.forEach(c => c.st.forEach(x => allSt.set(key(x), x)));
      s.total = allSt.size; s.inv = [...allSt.values()].filter(x => x.inv).length;
      s.vacias = s.cls.filter(c => !c.err && !c.skip && !c.st.length); s.errCls = s.cls.filter(c => c.err).length;
      const union = new Set(MATS.flatMap(m => [...s.set[m]]));
      s.falta = {}; for (const m of MATS) s.falta[m] = s.nCls[m] ? [...union].filter(x => !s.set[m].has(x)).length : 0;
    }
    const n = (s, m) => s.set ? s.set[m].size : 0;
    const T = { total: S.reduce((t, s) => t + (s.total || 0), 0), inv: S.reduce((t, s) => t + (s.inv || 0), 0), vac: S.reduce((t, s) => t + (s.vacias ? s.vacias.length : 0), 0), m: Object.fromEntries(MATS.map(m => [m, S.reduce((t, s) => t + n(s, m), 0)])) };
    const td = v => `<td style="text-align:right">${v}</td>`;
    const stat = (a, t, c) => `<div class="stat"><b${c ? ` style="color:${c}"` : ''}>${a}</b><span>${t}</span></div>`;
    const F = S.filter(s => s.found);
    $('#emview').innerHTML = `<div class="stats">${stat(S.length, 'Escuelas')}${stat(T.total.toLocaleString(), 'Estudiantes únicos')}${MATS.map(m => stat(T.m[m].toLocaleString(), 'Estudiantes en ' + m)).join('')}${stat(T.inv.toLocaleString(), 'Invitados sin activar', T.inv ? '#b26a00' : '')}</div>
      <div class="stats">${MATS.map(m => stat(F.filter(s => n(s, m) > 0).length, 'Escuelas con estudiantes en ' + m, '#1f7a4d')).join('')}${stat(F.filter(s => MATS.every(m => n(s, m) > 0)).length, 'Escuelas con estudiantes en las tres', '#1f7a4d')}${stat(F.filter(s => s.vacias.length).length, `Escuelas con clases vacías (${T.vac} clases)`, T.vac ? '#b3261e' : '')}${stat(S.filter(s => !s.found).length, 'Códigos que no existen', S.some(s => !s.found) ? '#b3261e' : '')}</div>
      <p class="hint" style="margin:4px 0">Haz clic en una escuela para ver sus clases con cuántos estudiantes tiene cada una.</p>
      <div style="overflow:auto;max-height:60vh"><table><thead><tr><th>Código</th><th>Escuela</th><th>Organización</th>${MATS.map(m => `<th style="text-align:right">${m}</th>`).join('')}<th style="text-align:right">Estudiantes únicos</th><th style="text-align:right">Invitados</th><th style="text-align:right">Clases vacías</th><th>Observaciones</th></tr></thead><tbody>
      ${S.map((s, i) => `<tr class="emrow" data-i="${i}" style="cursor:pointer"><td class="mono">${esc(s.code)}</td><td>${s.found ? esc(s.name) : `<span class="bad">${s.err ? esc(s.err) : 'No existe en Kira'}</span>`}</td><td>${esc(s.org || '')}</td>${MATS.map(m => td(s.found ? n(s, m) : '')).join('')}${td('<b>' + (s.total ?? '') + '</b>')}${td(s.inv || '')}${td(s.vacias && s.vacias.length || '')}<td>${s.found ? [...MATS.filter(m => !s.nCls[m]).map(m => 'Sin clases de ' + m), ...MATS.filter(m => s.falta[m]).map(m => `${s.falta[m]} sin ${m}`), s.dupCE > 1 ? `CE duplicado (${s.dupCE})` : '', s.errCls ? `${s.errCls} clase(s) no se pudieron leer` : ''].filter(Boolean).map(x => `<span class="pill p-warn">${esc(x)}</span>`).join(' ') : ''}</td></tr><tr class="emdet hidden" data-i="${i}"><td colspan="${MATS.length + 7}"></td></tr>`).join('')}
      <tr><td></td><td><b>Total</b></td><td></td>${MATS.map(m => td('<b>' + T.m[m].toLocaleString() + '</b>')).join('')}${td('<b>' + T.total.toLocaleString() + '</b>')}${td(T.inv)}${td(T.vac)}<td></td></tr></tbody></table></div>`;
    $$('.emrow').forEach(tr => tr.onclick = () => { const i = +tr.dataset.i, s = S[i], d = $(`.emdet[data-i="${i}"]`);
      if (!d.classList.contains('hidden')) return d.classList.add('hidden');
      const L = [...s.cls].sort((a, b) => String(a.name).localeCompare(String(b.name), 'es', { numeric: true }));
      d.firstElementChild.innerHTML = L.length ? `<table style="margin:4px 0 8px"><thead><tr><th>Clase</th><th>Nivel de grado</th><th>Asignatura</th><th>Tipo</th><th style="text-align:right">Estudiantes</th><th style="text-align:right">Invitados</th><th>Docente principal</th></tr></thead><tbody>${L.map(c => `<tr><td>${esc(c.name)}</td><td>${esc(c.grado)}</td><td>${esc(c.asig)}</td><td>${esc(c.tipo)}</td><td style="text-align:right">${c.skip ? '<span class="hint" title="No se abrió: no es regular de Lenguaje, Matemática o Ciencias">—</span>' : c.err ? '<span class="bad">error</span>' : c.st.length ? c.st.length : '<span class="pill p-bad">0</span>'}</td><td style="text-align:right">${c.st.filter(x => x.inv).length || ''}</td><td>${esc(c.teacher)}</td></tr>`).join('')}</tbody></table>` : '<span class="hint">Sin clases activas</span>';
      d.classList.remove('hidden'); });
    const toCsv = L => '﻿' + L.map(l => l.map(v => { v = String(v ?? ''); return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }).join(',')).join('\r\n');
    const dl = (L, name) => { const el = document.createElement('a'); el.href = URL.createObjectURL(new Blob([toCsv(L)], { type: 'text/csv;charset=utf-8' })); el.download = name; root.appendChild(el); el.click(); el.remove(); };
    $('#emdl1').onclick = () => dl([['Código_CE', 'Escuela', ...MATS.map(m => 'Estudiantes en ' + m), 'Estudiantes únicos', 'Invitados sin activar', 'Clases vacías', ...MATS.map(m => 'Estudiantes sin ' + m), 'Tiene estudiantes en las tres', 'Observaciones']].concat(S.map(s => s.found ? [s.code, s.name, ...MATS.map(m => n(s, m)), s.total, s.inv, s.vacias.length, ...MATS.map(m => s.falta[m]), MATS.every(m => n(s, m) > 0) ? 'Sí' : 'No', [...MATS.filter(m => !s.nCls[m]).map(m => 'Sin clases de ' + m), s.dupCE > 1 ? 'CE duplicado' : '', s.errCls ? s.errCls + ' clases con error' : ''].filter(Boolean).join(' · ')] : [s.code, s.err || 'No existe en Kira'])), 'estudiantes_por_materia_' + ymdOf(new Date()) + '.csv');
    $('#emdl2').onclick = () => dl([['Código_CE', 'Escuela', 'Clase', 'Nivel de grado', 'Asignatura', 'Tipo', 'Estudiantes', 'Invitados', 'Docente principal']].concat(S.flatMap(s => s.cls.map(c => [s.code, s.name, c.name, c.grado, c.asig, c.tipo, c.skip ? 'no revisada' : c.err ? 'error' : c.st.length, c.st.filter(x => x.inv).length, c.teacher]))), 'estudiantes_por_clase_' + ymdOf(new Date()) + '.csv');
    $('#emdl3').onclick = () => dl([['Código_CE', 'Escuela', 'Clase', 'Asignatura', 'Correo', 'Nombre', 'Estado']].concat(S.flatMap(s => s.cls.flatMap(c => c.st.map(x => [s.code, s.name, c.name, c.asig, x.email, x.name, x.inv ? 'Invitado' : 'Activo'])))), 'estudiantes_lista_' + ymdOf(new Date()) + '.csv');
    ['#emdl1', '#emdl2', '#emdl3'].forEach(q => $(q).classList.remove('hidden'));
    msg($('#emmsg'), `Listo: ${S.length} escuelas · ${T.total.toLocaleString()} estudiantes · con estudiantes en Lenguaje ${F.filter(s => n(s, 'Lenguaje')).length} · Matemática ${F.filter(s => n(s, 'Matemática')).length} · Ciencias ${F.filter(s => n(s, 'Ciencias')).length} · en las tres ${F.filter(s => MATS.every(m => n(s, m) > 0)).length}` + (S.some(s => s.err || s.errCls) ? ` · ${S.filter(s => s.err || s.errCls).length} escuela(s) con error` : '') + MT(), S.some(s => !s.found) || T.vac ? 'warn' : 'ok'); $('#emretry').classList.toggle('hidden', !S.some(s => s.err || s.errCls));
  };
  // ---------- Filtro por columna (como en Google Sheets) en todas las tablas del revisor ----------
  const cfNorm = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const cfNum = t => { const m = String(t).replace(/\s/g, '').replace(/,(?=\d{3}\b)/g, '').replace(',', '.').match(/-?\d+(\.\d+)?/); return m ? +m[0] : NaN; };
  const cfTest = (q, cell) => { q = (q || '').trim(); if (!q) return true; const txt = cfNorm(cell);
    if (/^(vacio|vacío)$/i.test(q)) return !txt; if (/^!(vacio|vacío)$/i.test(q)) return !!txt;
    const m = q.match(/^(>=|<=|>|<|=)\s*(-?[\d.,]+)$/); if (m) { const v = cfNum(cell), x = cfNum(m[2]); if (isNaN(v)) return false; return { '>': v > x, '<': v < x, '>=': v >= x, '<=': v <= x, '=': v === x }[m[1]]; }
    if (q[0] === '!') return !txt.includes(cfNorm(q.slice(1)));
    return q.split('|').some(p => txt.includes(cfNorm(p))); };
  const cfIsDet = tr => /(^|\s)\w*det(\s|$)/.test(tr.className);
  const cfIsTotal = tr => [...tr.cells].slice(0, 2).some(td => /^(sub)?total\b/i.test(td.textContent.trim()));
  const cfVal = td => (td ? td.textContent : '').replace(/\s+/g, ' ').trim();
  const cfIcon = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path fill="currentColor" d="M3 6h18v2H3zm3 5h12v2H6zm4 5h4v2h-4z"/></svg>';
  const cfRows = table => [...(table.tBodies[0] ? table.tBodies[0].rows : [])];
  const cfPass = (table, tr, skip) => table.__cfs.every((f, i) => i === skip || ((!f.sel || f.sel.has(cfVal(tr.cells[i]))) && cfTest(f.cond, cfVal(tr.cells[i]))));
  function cfApply(table) {
    const any = table.__cfs.some(f => f.sel || (f.cond || '').trim()); let shown = 0, total = 0, lastOk = true;
    for (const tr of cfRows(table)) {
      if (cfIsDet(tr)) { tr.style.display = lastOk ? '' : 'none'; continue; }
      if (cfIsTotal(tr)) { tr.style.display = ''; lastOk = true; continue; }
      if (!tr.dataset.xhide) total++; const ok = !tr.dataset.xhide && (!any || cfPass(table, tr)); tr.style.display = ok ? '' : 'none'; lastOk = ok; if (ok) shown++; }
    table.__cfb.forEach((b, i) => b.classList.toggle('on', !!(table.__cfs[i].sel || (table.__cfs[i].cond || '').trim())));
    let cap = table.querySelector(':scope > caption.cfcap');
    if (any) { if (!cap) { cap = document.createElement('caption'); cap.className = 'cfcap'; table.insertBefore(cap, table.firstChild); }
      const k = shown + '/' + total; if (cap.dataset.k === k) return; cap.dataset.k = k;
      cap.innerHTML = `Mostrando ${shown} de ${total} filas · <a href="#" class="cfclr">quitar filtros</a>`; cap.querySelector('.cfclr').onclick = e => { e.preventDefault(); table.__cfs.forEach(f => { f.sel = null; f.cond = ''; }); cfApply(table); }; }
    else if (cap) cap.remove();
  }
  function cfSort(table, col, dir) {
    const body = table.tBodies[0]; const groups = [], tot = []; let g = null;
    for (const tr of cfRows(table)) { if (cfIsTotal(tr)) { tot.push(tr); continue; } if (cfIsDet(tr) && g) { g.push(tr); continue; } g = [tr]; groups.push(g); }
    const key = gr => cfVal(gr[0].cells[col]);
    groups.sort((a, b) => { const x = key(a), y = key(b), nx = cfNum(x), ny = cfNum(y);
      const r = (!isNaN(nx) && !isNaN(ny) && /^[\s\d.,%\-–]+$/.test(x + y)) ? nx - ny : x.localeCompare(y, 'es', { numeric: true, sensitivity: 'base' }); return dir * r; });
    groups.flat().concat(tot).forEach(tr => body.appendChild(tr));
  }
  let cfPop = null;
  const cfClose = () => { if (cfPop) { cfPop.remove(); cfPop = null; } };
  function cfOpen(table, col, btn) {
    cfClose(); const f = table.__cfs[col];
    const counts = new Map(); for (const tr of cfRows(table)) { if (cfIsDet(tr) || cfIsTotal(tr) || tr.dataset.xhide || !cfPass(table, tr, col)) continue; const v = cfVal(tr.cells[col]); counts.set(v, (counts.get(v) || 0) + 1); }
    if (f.sel) for (const v of f.sel) if (!counts.has(v)) counts.set(v, 0);
    const vals = [...counts.keys()].sort((a, b) => a.localeCompare(b, 'es', { numeric: true, sensitivity: 'base' }));
    const p = document.createElement('div'); p.className = 'cfpop';
    p.innerHTML = `<div class="cfh">${esc(cfVal(btn.closest('th')).replace(/\s+/g, ' ')) || 'Columna'}</div>
      <div class="cfrow"><button data-s="1">Ordenar A → Z</button><button data-s="-1">Ordenar Z → A</button></div>
      <label class="cfl">Filtrar por condición</label><input class="cfcond" placeholder="ej. ciencias · !refuerzo · >0 · =0 · vacío" value="${esc(f.cond || '')}">
      <label class="cfl">Filtrar por valores</label>
      <div class="cfrow" style="justify-content:space-between"><span><a href="#" class="cfall">Seleccionar todo</a> · <a href="#" class="cfnone">Borrar</a></span><span class="cfn"></span></div>
      <input class="cfsearch" placeholder="Buscar valor">
      <div class="cflist">${vals.slice(0, 2000).map((v, i) => `<label><input type="checkbox" data-i="${i}" ${!f.sel || f.sel.has(v) ? 'checked' : ''}> <span>${v ? esc(v) : '<i>(Vacías)</i>'}</span> <em>${counts.get(v)}</em></label>`).join('')}${vals.length > 2000 ? `<div class="hint">Mostrando 2000 de ${vals.length} valores: usa la condición o el buscador</div>` : ''}</div>
      <div class="cfrow" style="justify-content:flex-end;margin-top:8px"><button class="cfcancel">Cancelar</button><button class="p cfok">Aceptar</button></div>`;
    root.appendChild(p); cfPop = p;
    const r = btn.getBoundingClientRect(); const w = 280; p.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left)) + 'px'; p.style.top = Math.min(window.innerHeight - 40, r.bottom + 4) + 'px';
    const boxes = [...p.querySelectorAll('.cflist input')]; const upd = () => p.querySelector('.cfn').textContent = `${boxes.filter(b => b.checked).length} de ${boxes.length}`; upd();
    boxes.forEach(b => b.onchange = upd);
    const vis = () => boxes.filter(b => b.parentElement.style.display !== 'none');
    p.querySelector('.cfall').onclick = e => { e.preventDefault(); vis().forEach(b => b.checked = true); upd(); };
    p.querySelector('.cfnone').onclick = e => { e.preventDefault(); vis().forEach(b => b.checked = false); upd(); };
    p.querySelector('.cfsearch').oninput = e => { const q = cfNorm(e.target.value); boxes.forEach(b => b.parentElement.style.display = !q || cfNorm(vals[+b.dataset.i]).includes(q) ? '' : 'none'); };
    p.querySelectorAll('[data-s]').forEach(b => b.onclick = () => { cfSort(table, col, +b.dataset.s); cfApply(table); cfClose(); });
    p.querySelector('.cfcancel').onclick = cfClose;
    const ok = () => { f.cond = p.querySelector('.cfcond').value; const chk = boxes.filter(b => b.checked).map(b => vals[+b.dataset.i]);
      f.sel = chk.length === boxes.length && vals.length <= 2000 ? null : new Set(chk); cfApply(table); cfClose(); };
    p.querySelector('.cfok').onclick = ok;
    p.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') ok(); if (e.key === 'Escape') cfClose(); });
    ['click', 'mousedown'].forEach(ev => p.addEventListener(ev, e => e.stopPropagation()));
    setTimeout(() => p.querySelector('.cfsearch').focus(), 0);
  }
  root.addEventListener('mousedown', e => { if (cfPop && !e.composedPath().includes(cfPop)) cfClose(); });
  function cfScan(list) {
    for (const table of list || root.querySelectorAll('table')) {
      if (table.dataset && table.dataset.nocf) continue;
      if (table.__cfs) { if (table.__cfs.some(f => f.sel || (f.cond || '').trim())) cfApply(table); continue; }
      const hr = table.tHead && table.tHead.rows[0]; const body = table.tBodies[0];
      if (!hr || !body || body.rows.length < 2) continue;
      table.__cfs = [...hr.cells].map(() => ({ sel: null, cond: '' }));
      table.__cfb = [...hr.cells].map((th, i) => { const b = document.createElement('button'); b.className = 'cfbtn'; b.type = 'button'; b.title = 'Filtrar u ordenar esta columna'; b.innerHTML = cfIcon;
        ['mousedown', 'keydown'].forEach(ev => b.addEventListener(ev, e => e.stopPropagation()));
        b.addEventListener('click', e => { e.stopPropagation(); e.preventDefault(); cfOpen(table, i, b); });
        th.appendChild(b); return b; });
    }
  }
  { const st = document.createElement('style');
    st.textContent = `button.cfbtn{display:inline-flex;align-items:center;justify-content:center;vertical-align:middle;margin-left:4px;padding:1px 3px;min-height:0;height:20px;border:1px solid transparent;border-radius:4px;background:transparent;color:var(--muted);cursor:pointer}button.cfbtn:hover{border-color:var(--line);background:var(--gray-bg)}button.cfbtn.on{color:#fff;background:#1f7a4d;border-color:#1f7a4d}
      caption.cfcap{caption-side:top;text-align:left;font-size:12px;color:var(--muted);padding:2px 0 6px}
      .cfpop{font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;line-height:1.4;position:fixed;z-index:2147483647;width:280px;max-width:calc(100vw - 16px);background:var(--panel);color:inherit;border:1px solid var(--line);border-radius:10px;box-shadow:0 10px 30px rgba(0,0,0,.25);padding:10px;font-size:13px;font-weight:400;text-align:left;white-space:normal}
      .cfpop .cfh{font-weight:600;margin-bottom:6px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.cfpop .cfrow{display:flex;gap:6px;align-items:center;flex-wrap:wrap}.cfpop button{font:inherit;font-size:12px;padding:4px 10px;border-radius:8px;border:1px solid var(--line);background:var(--panel);color:inherit;cursor:pointer}.cfpop button.p{background:#5b3fd0;border-color:#5b3fd0;color:#fff}.cfpop input{font:inherit;border:1px solid var(--line);border-radius:6px;background:var(--panel);color:inherit}.cfpop a{color:#5b3fd0}
      .cfpop .cfl{display:block;font-size:12px;color:var(--muted);margin:8px 0 3px}.cfpop input.cfcond,.cfpop input.cfsearch{width:100%;box-sizing:border-box;padding:4px 8px;font-size:12px;margin-top:4px}
      .cfpop .cflist{max-height:220px;overflow:auto;border:1px solid var(--line);border-radius:8px;margin-top:6px;padding:4px 6px}.cfpop .cflist label{display:flex;gap:6px;align-items:center;padding:2px 0;font-size:12px;cursor:pointer}.cfpop .cflist label span{flex:1;word-break:break-word}.cfpop .cflist em{font-style:normal;color:var(--muted);font-size:11px}.cfpop .cfn{font-size:11px;color:var(--muted)}`;
    root.appendChild(st);
    // Solo se revisan las tablas nuevas o las que cambiaron (no toda la pantalla con cada mensaje de progreso)
    let pend = null; const dirty = new Set();
    new MutationObserver(recs => { for (const r of recs) { const t = r.target; if (t.nodeType !== 1) continue; if (t.closest && t.closest('.cfpop')) continue;
        const tb = t.tagName === 'TABLE' ? t : t.closest && t.closest('table'); if (tb) dirty.add(tb);
        for (const n of r.addedNodes) if (n.nodeType === 1) { if (n.tagName === 'TABLE') dirty.add(n); else if (n.querySelector && n.querySelector('table')) n.querySelectorAll('table').forEach(x => dirty.add(x)); } }
      if (!dirty.size || pend) return; pend = setTimeout(() => { pend = null; const L = [...dirty].filter(t => t.isConnected); dirty.clear(); cfScan(L); }, 200); }).observe(root, { childList: true, subtree: true }); }
  // ---------- Archivar / desarchivar clases en lote (archivo de secciones + grados elegidos) ----------
  // Kira: POST /class/archiveClass {classId, archive:true|false}; la lista con archivadas usa archivedFilter=ALL
  async function getClassesAllArch(schoolIds) {
    const items = []; let cursor = null;
    for (let guard = 0; guard < 50; guard++) {
      const p = schoolIds.map(id => ['schoolIds[]', id]);
      p.push(['archivedFilter', 'ALL'], ['sortField', 'CREATED_AT'], ['sortDirection', 'DESC'], ['limit', '500']);
      if (cursor) p.push(['cursor', cursor]);
      const d = await apiGet(`/org/${ORG}/classes/picker`, p);
      items.push(...(d.items || []));
      if (!d.hasMore || !d.nextCursor) break;
      cursor = d.nextCursor;
    }
    return items;
  }
  const arCsv = L => '﻿' + L.map(l => l.map(v => { v = String(v ?? ''); return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }).join(',')).join('\r\n');
  const arSave = (L, nm) => { const el = document.createElement('a'); el.href = URL.createObjectURL(new Blob([arCsv(L)], { type: 'text/csv;charset=utf-8' })); el.download = nm + '_' + ymdOf(new Date()) + '.csv'; root.appendChild(el); el.click(); el.remove(); };
  let AR = null; // filas del archivo
  let AR2 = null; // documento de escuelas (opcional): código → {bloque, fase, nombre}; solo se busca en ellos
  // Menú de grados (lista desplegable con «Todos»)
  function arGr(gs, cnt, label, unit, preset) {
    $('#argrades').innerHTML = `<b style="font-size:13px;margin-right:8px">${label}</b>
      <details id="ardd" style="position:relative"><summary style="cursor:pointer;list-style:none;border:1px solid var(--line);border-radius:8px;padding:6px 12px;font-size:13px;background:var(--panel);min-width:220px"><span id="arsum">Seleccionar grados</span> ▾</summary>
        <div style="position:absolute;z-index:20;top:calc(100% + 4px);left:0;min-width:240px;max-height:300px;overflow:auto;background:var(--panel);border:1px solid var(--line);border-radius:10px;box-shadow:0 10px 30px rgba(0,0,0,.2);padding:8px">
          <label style="display:flex;gap:6px;font-size:13px;padding:3px 0;border-bottom:1px solid var(--line);margin-bottom:4px"><input type="checkbox" id="argrall"> <b>Todos</b></label>
          ${gs.map(x => `<label style="display:flex;gap:6px;font-size:13px;padding:3px 0;white-space:nowrap"><input type="checkbox" class="argr" value="${esc(x)}"${preset && preset.includes(String(x)) ? ' checked' : ''}> Grado ${esc(x)}${cnt ? ` <span class="hint" style="margin:0">(${cnt.get(x)} ${unit})</span>` : ''}</label>`).join('')}</div></details>`;
    const arSum = () => { const ch = $$('.argr').filter(x => x.checked).map(x => x.value); $('#arsum').textContent = !ch.length ? 'Seleccionar grados' : ch.length === gs.length ? 'Todos los grados' : 'Grado ' + ch.join(', '); $('#argrall').checked = ch.length === gs.length; };
    $$('.argr').forEach(x => x.onchange = arSum); $('#argrall').onchange = e => { $$('.argr').forEach(x => x.checked = e.target.checked); arSum(); }; arSum();
    if (!window.__arddClose) { window.__arddClose = 1; document.addEventListener('mousedown', e => { const d = $('#ardd'); if (d && d.open && !e.composedPath().includes(d)) d.open = false; }, true); }
  }
  $('#arfile2').onchange = async () => {
    const f = $('#arfile2').files && $('#arfile2').files[0]; AR2 = null; $('#ardoc2i').textContent = ''; $('#ardoc2x').classList.add('hidden');
    if (f) { const T = parseCSV((await f.text()).replace(/^\ufeff/, '')).filter(r => r.some(c => String(c).trim())); const H = (T[0] || []).map(cn);
      let ci = H.findIndex(h => /^codigo de escuela$|^codigo_ce$|^codigo ce$|^codigo$|^code$|^cod_ce$|^codigo centro$/.test(h)); if (ci < 0) ci = 0;
      const bi = H.findIndex(h => /^bloque$|^grupo$|^grupo_bloque$/.test(h)), fi = H.findIndex(h => /^fase$/.test(h)), si = H.findIndex(h => /^estatus$|^status$|^estado$/.test(h)), ni = H.findIndex(h => /^escuela$|^nombre_ce$|^school_name$|^nombre$/.test(h));
      const m = new Map(); for (const r of T.slice(1)) { const c = (String(r[ci] || '').match(/\d{4,6}/) || [''])[0]; if (c && !m.has(c)) m.set(c, { bloque: bi >= 0 ? String(r[bi] || '').trim() : '', fase: fi >= 0 ? String(r[fi] || '').trim() : '', name: ni >= 0 ? String(r[ni] || '').trim() : '', ok: si >= 0 && /✅|✔|^si$|^sí$|archiv|true/i.test(String(r[si] || '').trim()) }); }
      if (!m.size) { $('#arfile2').value = ''; return msg($('#armsg'), 'No se encontraron códigos en el documento (columna «Código de Escuela»).', 'bad'); }
      AR2 = m; const fases = [...new Set([...m.values()].map(v => v.fase).filter(Boolean))].sort();
      $('#ardoc2i').textContent = `Documento cargado: ${AR2.size} escuelas` + (fases.length ? ` · fases: ${fases.map(fz => `${fz} (${[...m.values()].filter(v => v.fase === fz).length})`).join(', ')}` : '') + '.'; $('#ardoc2x').classList.remove('hidden'); }
    if ($('#arfile').files && $('#arfile').files[0]) return await $('#arfile').onchange();
    // Solo el documento de escuelas: se buscan sus clases «Regular» en Kira por grado (sin archivo de secciones)
    AR = null; $('#arview').innerHTML = '';
    if (AR2) { const G = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11']; arGr(G, null, 'Grados a buscar en Kira:', '', $('#arsci').checked ? G : ['7']);
      msg($('#armsg'), `Se buscarán las ${AR2.size} escuelas del documento. Elige los grados (viene marcado 7°) y presiona «Buscar en Kira».`, 'ok'); }
    else { $('#argrades').innerHTML = ''; msg($('#armsg'), ''); } };
  $('#arsci').onchange = async () => { if (AR2 && !(($('#arfile').files || [])[0])) await $('#arfile2').onchange(); };
  $('#ardoc2x').onclick = async () => { $('#arfile2').value = ''; await $('#arfile2').onchange(); };
  $('#arfile').onchange = async () => {
    const f = $('#arfile').files && $('#arfile').files[0]; $('#argrades').innerHTML = ''; $('#arview').innerHTML = ''; AR = null; if (!f) return;
    const T = parseCSV((await f.text()).replace(/^﻿/, '')).filter(r => r.some(c => String(c).trim()));
    const H = (T[0] || []).map(cn), col = re => H.findIndex(h => re.test(h));
    const c = { code: col(/^codigo_ce$|^codigo ce$|^codigo$|^code$/), g27: col(/grado.?2027|^grade.?2027/), gr: col(/^grado$|^grade$/), tr: col(/^track$/), st: col(/^subtrack$/), sec: col(/^seccion$|^section$/), tu: col(/^turno$/), ti: col(/^tipo$/), nm: col(/^nombre_ce$|^school_name$|^nombre ce$/) };
    const gcol = c.g27 >= 0 ? c.g27 : c.gr;
    if (c.code < 0 || gcol < 0 || c.sec < 0) return msg($('#armsg'), 'El archivo necesita CODIGO_CE, GRADO_2027 (o grado) y SECCION.', 'bad');
    const g = (r, i) => i >= 0 ? String(r[i] || '').trim() : '';
    const last = T[0].length - 1; // última columna (ej. «Revisar» / «Archivada»), si viene sin título
    const ARall = T.slice(1).map(r => ({ code: g(r, c.code).replace(/^'/, ''), name: g(r, c.nm), grado: g(r, gcol).replace(/\D/g, ''), track: g(r, c.tr) || '-', sub: g(r, c.st) || '-', sec: g(r, c.sec), turno: g(r, c.tu), tipo: g(r, c.ti), nota: !String(T[0][last] || '').trim() ? g(r, last) : '' })).filter(x => x.code && x.grado);
    AR = AR2 ? ARall.filter(x => AR2.has(x.code)) : ARall;
    if (AR2 && !AR.length) return msg($('#armsg'), `Ninguna sección del archivo es de las ${AR2.size} escuelas del documento.`, 'bad');
    const cnt = new Map(); AR.forEach(x => cnt.set(x.grado, (cnt.get(x.grado) || 0) + 1));
    const gs = [...cnt.keys()].sort((a, b) => +a - +b);
    arGr(gs, cnt, 'Grados del archivo (2027):', 'secciones');
    const fuera = AR2 ? [...AR2.keys()].filter(c => !ARall.some(x => x.code === c)).length : 0;
    msg($('#armsg'), `Archivo leído: ${AR.length} secciones de ${new Set(AR.map(x => x.code)).size} CE` + (AR2 ? ` (solo las escuelas del documento: ${AR2.size} códigos${fuera ? `, ${fuera} no están en el archivo de secciones` : ''})` : '') + '. Marca los grados y presiona «Buscar en Kira».', 'ok');
  };
  $('#argo').onclick = async () => {
    if (!AR && !AR2) return msg($('#armsg'), 'Sube el archivo de secciones o el documento de escuelas.', 'bad');
    const sel = new Set($$('.argr').filter(x => x.checked).map(x => x.value));
    if (!sel.size) return msg($('#armsg'), 'Marca al menos un grado.', 'bad');
    const sciMode = !AR && !!AR2 && $('#arsci').checked, rrRef = $('#arrrRef').checked, rrRem = $('#arrrRem').checked;
    const rows = AR ? AR.filter(x => sel.has(x.grado)) : [...AR2.keys()].map(code => ({ code, docOnly: true, name: AR2.get(code).name })); const codes = [...new Set(rows.map(x => x.code))];
    const MT = meter(); const btn = $('#argo'); btn.disabled = true; $('#arview').innerHTML = '';
    try { await headers(true); } catch (e) { btn.disabled = false; return msg($('#armsg'), e.message, 'bad'); }
    await prep(codes, $('#armsg'), false);
    // Velocidad: primero todas las escuelas (en paralelo) y luego las clases por LOTES de escuelas (varias escuelas por consulta)
    const SCA = new Map(); let k0 = 0;
    await Promise.all(Array.from({ length: nW() }, async () => { while (k0 < codes.length) { const c = codes[k0++]; try { SCA.set(c, await findSchoolsAll(c)); } catch (e) { SCA.set(c, e); } msg($('#armsg'), `Buscando escuelas… ${SCA.size}/${codes.length} CE`); } }));
    const sids = [...new Set([...SCA.values()].filter(Array.isArray).flat().map(x => x.schoolId))], CA = new Map(sids.map(id => [id, []])), lots = [];
    for (let i = 0; i < sids.length; i += 20) lots.push(sids.slice(i, i + 20));
    let k1 = 0, nl = 0;
    await Promise.all(Array.from({ length: Math.min(nW(), lots.length || 1) }, async () => { while (k1 < lots.length) { const lot = lots[k1++];
      try { const its = await getClassesAllArch(lot);
        if (lot.length === 1) CA.set(lot[0], its);
        else if (its.some(it => !it.schoolId)) { for (const id of lot) CA.set(id, await getClassesAllArch([id])); } // respaldo: una escuela por consulta
        else for (const it of its) { const L = CA.get(it.schoolId); if (Array.isArray(L)) L.push(it); } }
      catch (e) { lot.forEach(id => CA.set(id, e)); }
      nl++; msg($('#armsg'), `Leyendo clases de Kira… ${nl}/${lots.length} lotes de escuelas`); } }));
    const bySch = new Map(); rows.forEach(x => { if (!bySch.has(x.code)) bySch.set(x.code, []); bySch.get(x.code).push(x); });
    const pcA = x => x.__pc || (x.__pc = partsOfClass(x)); // cada clase se lee una sola vez
    const out = [], miss = [], MULTIAR = []; let k = 0, done = 0;
    const work = async () => { while (k < codes.length) { const code = codes[k++];
      try { const allSc = SCA.get(code); if (allSc instanceof Error) throw allSc; const sc = pickSchools(code, allSc);
        if (!sc.length) bySch.get(code).forEach(r => miss.push({ code, motivo: 'El CE no existe en Kira', r }));
        else { const clsAll = [];
          // Se leen TODAS las copias del código (todas las organizaciones): las «Clase» pueden estar en una y las «Regular» en otra
          for (const sch of allSc) { const L = CA.get(sch.schoolId); if (L instanceof Error) throw L; (L || []).forEach(x => clsAll.push({ x, sch })); }
          const useIds = new Set(sc.map(x => x.schoolId)), cls = clsAll.filter(o => useIds.has(o.sch.schoolId));
          // Grado más alto de las clases «Clase» (año actual) de cada escuela: si es 6°, la escuela solo llega hasta 6°
          const isCl = x => /^clases?$/.test(cn(pcA(x).tipo)), grOf = x => +(cn(pcA(x).grado).replace(/\D/g, '') || NaN);
          const maxC0 = new Map(); for (const { x, sch } of clsAll) if (isCl(x) && !isNaN(grOf(x))) maxC0.set(sch.schoolId, Math.max(maxC0.get(sch.schoolId) || 0, grOf(x)));
          const c60 = new Map(); for (const { x, sch } of clsAll) if (isCl(x) && grOf(x) === maxC0.get(sch.schoolId)) { if (!c60.has(sch.schoolId)) c60.set(sch.schoolId, []); c60.get(sch.schoolId).push((x.name || '') + (allSc.length > 1 ? ' · ' + (sch.parentOrgName || '') : '')); }
          c60.forEach(L => L.sort((a, b) => a.localeCompare(b, 'es', { numeric: true })));
          // Si esta copia no tiene clases «Clase», se usa la de otra organización con el mismo código
          const other = [...maxC0.entries()].sort((a, b) => b[1] - a[1])[0];
          const maxC = { get: sid => maxC0.get(sid) || (other ? other[1] : undefined) }, c6 = { get: sid => c60.get(sid) || (other ? c60.get(other[0]) : undefined) };
          const orgsOf = new Set(allSc.map(x => x.parentOrgName || ''));
          if (orgsOf.size > 1) MULTIAR.push({ code, name: (allSc[0] && allSc[0].name) || '', copies: allSc.map(x => ({ org: x.parentOrgName || '', maxC: maxC0.get(x.schoolId) || 0, r7: clsAll.filter(o => o.sch.schoolId === x.schoolId && !isCl(o.x) && grOf(o.x) === 7).length, use: useIds.has(x.schoolId) })) });
          const used = new Set();
          for (const r of bySch.get(code)) {
            // Solo documento: todas las clases «Regular» (no refuerzo) de los grados elegidos
            if (r.docOnly) { const isSci = x => x.subject === 'SCIENCE' || cmSubj(x.name) === 'Ciencias';
              const L = cls.filter(({ x }) => (sciMode ? isSci(x) : !isCl(x)) && sel.has(String(grOf(x))) && !/refuerzo|remedia/i.test(x.name || '') && !used.has(x.classId));
              if (!L.length) { miss.push({ code, motivo: sciMode ? `Sin clases de Ciencias de esos grados en Kira${AR2.get(code) && AR2.get(code).ok ? ' (el documento dice ✅)' : ''}` : `Sin clases «Regular» de ${[...sel].join(', ')}° en Kira`, r }); continue; }
              for (const { x, sch } of L) { used.add(x.classId); const q = pcA(x);
                const dok = AR2.get(code) && AR2.get(code).ok, sciNote = sciMode ? (dok ? (x.archived ? 'Documento ✅ · Kira: archivada' : '⚠ Documento ✅ pero en Kira está ACTIVA') : (x.archived ? 'Kira: archivada (el documento no tiene ✅)' : '')) : '';
                out.push({ code, school: sch.name || r.name, org: sch.parentOrgName || '', grado: String(grOf(x)), gk: grOf(x), sec: q.seccion, turno: q.turno, nota: sciNote, sci: sciMode, dok, classId: x.classId, name: x.name || '', asig: cmSubj(x.name), arch: !!x.archived, kind: isCl(x) ? 'Clase' : 'Regular', multi: orgsOf.size > 1, maxC: maxC.get(sch.schoolId) || '', c6: c6.get(sch.schoolId) || [], est: x.studentsCount ?? '', doc: x.teachersCount ?? '', tdif: false }); }
              continue; }
            // Dos grupos por sección: «Regular» con el grado 2027 del archivo y «Clase» (año actual) con un grado menos
            const pick = (gr, tipoOk) => { const base = cls.filter(({ x }) => { const q = pcA(x); return cn(q.grado).replace(/\D/g, '') === gr && cn(q.seccion) === cn(r.sec) && cn(q.track).replace(/^-$/, '') === cn(r.track).replace(/^-$/, '') && tipoOk(cn(q.tipo)); });
              let L = r.turno ? base.filter(({ x }) => cn(pcA(x).turno) === cn(r.turno)) : base, tdif = false;
              if (!L.length && base.length) { L = base; tdif = true; }
              if (L.length > 1 && cn(r.sub) !== '-') { const sub = cn(r.sub), f2 = L.filter(({ x }) => { const q = cn(pcA(x).subtrack); return q && q !== '-' && (sub.startsWith(q) || q.startsWith(sub.split(' ')[0])); }); if (f2.length) L = f2; }
              return L.map(o => ({ ...o, tdif })); };
            const Lr = pick(r.grado, t => !/^clases?$/.test(t) && (!r.tipo || /^clases?$/.test(cn(r.tipo)) || t === cn(r.tipo)));
            // Sección de tipo Refuerzo o Remediación en el archivo: además se ofrecen sus clases de Ciencias para archivar
            const rrT = /refuerzo/.test(cn(r.tipo)) && rrRef ? 'Refuerzo' : /remedia/.test(cn(r.tipo)) && rrRem ? 'Remediación' : '';
            if (rrT) { const isSci = x => x.subject === 'SCIENCE' || cmSubj(x.name) === 'Ciencias';
              const Ls = pick(r.grado, t => !/^clases?$/.test(t)).filter(({ x }) => isSci(x) && !used.has(x.classId));
              for (const { x, sch, tdif } of Ls) { used.add(x.classId);
                out.push({ code, school: sch.name || r.name, org: sch.parentOrgName || '', grado: r.grado, gk: grOf(x), sec: r.sec, turno: r.turno, nota: `Sección de ${rrT} en el archivo: Ciencias se archiva${r.nota ? ' · ' + r.nota : ''}`, sci: true, rr: rrT, classId: x.classId, name: x.name || '', asig: cmSubj(x.name), arch: !!x.archived, kind: isCl(x) ? 'Clase' : 'Regular', multi: orgsOf.size > 1, maxC: maxC.get(sch.schoolId) || '', c6: c6.get(sch.schoolId) || [], est: x.studentsCount ?? '', doc: x.teachersCount ?? '', tdif }); }
              // Con Refuerzo/Remediación marcado, de esa sección solo se muestran sus clases de Ciencias (no Lenguaje ni Matemática)
              if (!Ls.length) miss.push({ code, motivo: `Sin clases de Ciencias en Kira para ${r.grado} ${r.track} ${r.sec} ${r.turno} (sección de ${rrT})`.replace(/\s+/g, ' '), r });
              continue; }
            if (!Lr.length) { miss.push({ code, motivo: `No hay clase en Kira para ${r.grado} ${r.track} ${r.sec} ${r.turno} ${r.tipo}`.replace(/\s+/g, ' '), r }); continue; }
            for (const { x, sch, tdif } of Lr) { used.add(x.classId);
              out.push({ code, school: sch.name || r.name, org: sch.parentOrgName || '', grado: r.grado, gk: grOf(x), sec: r.sec, turno: r.turno, nota: r.nota, classId: x.classId, name: x.name || '', asig: cmSubj(x.name), arch: !!x.archived, kind: 'Regular', multi: orgsOf.size > 1, maxC: maxC.get(sch.schoolId) || '', c6: c6.get(sch.schoolId) || [], est: x.studentsCount ?? '', doc: x.teachersCount ?? '', tdif }); }
          }
          // Escuelas que solo llegan a 6°: también las clases «Regular» de 7° que no vienen en el archivo
          if (sel.has('7') && !sciMode) for (const { x, sch } of cls) { if (used.has(x.classId) || isCl(x) || grOf(x) !== 7 || maxC.get(sch.schoolId) !== 6 || /refuerzo|remedia/i.test(x.name || '')) continue; used.add(x.classId); const q = pcA(x);
            out.push({ code, school: sch.name || '', org: sch.parentOrgName || '', grado: '7', gk: 7, sec: q.seccion, turno: q.turno, nota: '(no está en el archivo)', classId: x.classId, name: x.name || '', asig: cmSubj(x.name), arch: !!x.archived, kind: 'Regular', multi: orgsOf.size > 1, maxC: 6, c6: c6.get(sch.schoolId) || [], est: x.studentsCount ?? '', doc: x.teachersCount ?? '', tdif: false }); }
        }
      } catch (e) { bySch.get(code).forEach(r => miss.push({ code, motivo: 'Error: ' + e.message, r })); }
      done++; msg($('#armsg'), `Buscando en Kira… ${done}/${codes.length} CE`); } };
    await Promise.all(Array.from({ length: 10 }, work));
    btn.disabled = false;
    const seen = new Set(); const O = out.filter(o => !seen.has(o.classId) && seen.add(o.classId));
    O.sort((a, b) => a.code.localeCompare(b.code) || a.name.localeCompare(b.name, 'es', { numeric: true }));
    // Regla: «Regular» de 7° en una escuela cuyas clases «Clase» llegan solo hasta 6° → archivar; si la escuela sí tiene «Clase» de 7° o más y la de 7° está archivada → desarchivar
    const sugOf = o => o.sci ? (o.arch ? 'Ya archivada' : 'Archivar') : o.gk !== 7 || !o.maxC ? 'Sin cambio' : o.maxC === 6 ? (o.arch ? 'Ya archivada' : 'Archivar') : o.maxC > 6 ? (o.arch ? 'Desarchivar' : 'Ya activa') : 'Sin cambio';
    const sugPill = o => { const v = sugOf(o); return `<span class="pill ${v === 'Archivar' ? 'p-bad' : v === 'Desarchivar' ? 'p-warn' : 'p-gray'}">${v}</span>`; };
    const nA = O.filter(o => !o.arch).length, nR = O.length - nA, nSA = O.filter(o => sugOf(o) === 'Archivar').length, nSD = O.filter(o => sugOf(o) === 'Desarchivar').length;
    const stat = (a, t, col2) => `<div class="stat"><b${col2 ? ` style="color:${col2}"` : ''}>${a}</b><span>${t}</span></div>`;
    $('#arview').innerHTML = `<div class="stats">${stat(rows.length, AR ? 'Secciones de los grados elegidos' : 'Escuelas del documento')}${stat(codes.length, 'CE')}${stat(O.length, 'Clases encontradas en Kira')}${stat(nA, 'Activas', '#1f7a4d')}${stat(nR, 'Archivadas', '#b26a00')}${stat(miss.length, 'Secciones sin clase en Kira', miss.length ? '#b3261e' : '')}${MULTIAR.length ? stat(MULTIAR.length, 'CE en varias organizaciones (ver lista abajo)', '#5b3fd0') : ''}</div>
      ${O.length ? `<div class="row" style="margin:6px 0;align-items:center"><div class="s"><b style="font-size:13px">Mostrar:</b></div>
        <div class="s"><select id="arfsel" style="font-size:13px;padding:6px 10px;border:1px solid var(--line);border-radius:8px;background:var(--panel);color:inherit;min-width:300px"></select></div>
        <div class="s"><button id="armark" title="Marca, en lo que se ve, las clases sugeridas (no cambia nada en Kira)">Marcar sugeridas</button></div>
        <div class="s"><button id="arDo" class="p" title="Archiva las clases activas visibles y marcadas (pide confirmación)">Archivar marcadas</button></div><div class="s"><button id="arUndo" class="p" title="Desarchiva las clases archivadas visibles y marcadas (pide confirmación)">Desarchivar marcadas</button></div>
        <div class="s"><button id="arlog" class="hidden">Registro de cambios (CSV)</button></div><div class="s"><span id="arsel" class="hint"></span></div></div>
      <div style="overflow:auto;max-height:60vh"><table data-nocf="1"><thead><tr><th><input type="checkbox" id="archkall"></th><th>Código</th><th>Escuela</th><th>Organización</th><th>Bloque</th><th>Fase</th><th>Turno</th><th>Clase en Kira</th><th>Clase «Clase» del grado más alto de la escuela</th><th>En Kira</th><th>Sugerencia</th><th>Estudiantes</th><th>Docentes</th><th>Nota del archivo</th><th>Estado</th></tr></thead><tbody>
      ${O.map((o, i) => `<tr class="arrow" data-i="${i}"><td><input type="checkbox" class="archk" data-i="${i}"></td><td class="mono">${esc(o.code)}</td><td>${esc(o.school)}</td><td>${esc(o.org)}</td><td>${esc(AR2 && AR2.get(o.code) ? AR2.get(o.code).bloque : '')}</td><td>${esc(AR2 && AR2.get(o.code) ? AR2.get(o.code).fase : '')}</td><td>${esc(o.turno)}${o.tdif ? ' <span class="pill p-warn" title="En Kira la sección tiene otro turno">turno distinto</span>' : ''}</td><td>${esc(o.name)}</td><td style="white-space:nowrap" title="${esc((o.c6 || []).join('\n'))}">${o.c6 && o.c6.length ? esc(o.c6[0]) : ''}</td><td class="arst0" data-i="${i}">${o.arch ? '<span class="pill p-warn">Archivada</span>' : '<span class="pill p-ok">Activa</span>'}</td><td class="arsug" data-i="${i}">${sugPill(o)}</td><td>${esc(o.est)}</td><td>${esc(o.doc)}</td><td>${esc(o.nota)}</td><td class="arst" data-i="${i}"></td></tr>`).join('')}</tbody></table></div>` : ''}
      ${MULTIAR.length ? `<details style="margin-top:10px" open><summary><b>${MULTIAR.length} CE en varias organizaciones</b> (se validó con todas las copias)</summary><table data-nocf="1" style="margin-top:6px"><thead><tr><th>Código</th><th>Escuela</th><th>Organización</th><th>Grado más alto «Clase»</th><th>Clases «Regular» de 7°</th><th>Usada para archivar</th></tr></thead><tbody>${MULTIAR.sort((a, b) => a.code.localeCompare(b.code)).flatMap(m => m.copies.map((c, j) => `<tr><td class="mono">${j ? '' : esc(m.code)}</td><td>${j ? '' : esc(m.name)}</td><td>${esc(c.org)}</td><td>${c.maxC ? c.maxC + '°' : '—'}</td><td>${c.r7}</td><td>${c.use && c.r7 ? '✔' : ''}</td></tr>`)).join('')}</tbody></table></details>` : ''}
      ${miss.length ? `<details style="margin-top:10px"><summary>${miss.length} sección(es) sin clase en Kira</summary><ul>${miss.slice(0, 300).map(m => `<li class="mono">${esc(m.code)} · ${esc(m.motivo)}</li>`).join('')}</ul></details>` : ''}`;
    $('#ardl').classList.remove('hidden');
    $('#ardl').onclick = () => arSave([['Código_CE', 'Escuela', 'Organización', 'Bloque', 'Fase', 'Turno', 'Clase en Kira', 'Clase «Clase» del grado más alto de la escuela', 'En Kira', 'Sugerencia', 'Estudiantes', 'Docentes', 'Nota del archivo', 'classId']].concat(O.map(o => [o.code, o.school, o.org, AR2 && AR2.get(o.code) ? AR2.get(o.code).bloque : '', AR2 && AR2.get(o.code) ? AR2.get(o.code).fase : '', o.turno, o.name, (o.c6 || [])[0] || '', o.arch ? 'Archivada' : 'Activa', sugOf(o), o.est, o.doc, o.nota, o.classId]), miss.map(m => [m.code, m.r && m.r.name || '', '', AR2 && AR2.get(m.code) ? AR2.get(m.code).bloque : '', AR2 && AR2.get(m.code) ? AR2.get(m.code).fase : '', m.r ? m.r.turno : '', `${m.r && !m.r.docOnly ? m.r.grado + ' ' + m.r.sec : ''}`, '', m.motivo, '', '', '', m.r ? m.r.nota : '', ''])), 'clases_archivar');
    msg($('#armsg'), `Listo: ${O.length} clases encontradas (${nA} activas, ${nR} archivadas)` + (miss.length ? ` · ${miss.length} secciones sin clase en Kira` : '') + MT(), 'ok');
    if (!O.length) return;
    const vis = tr => !tr.dataset.xhide && tr.style.display !== 'none';
    const upd = () => { const ch = $$('.arrow').filter(vis).map(tr => tr.querySelector('.archk')).filter(c => c && c.checked && !c.disabled).map(c => O[+c.dataset.i]);
      const a = ch.filter(o => !o.arch).length, r = ch.filter(o => o.arch).length; $('#arsel').textContent = `Marcadas: ${a} activas · ${r} archivadas`;
      if (!$('#arDo').dataset.busy) $('#arDo').textContent = `Archivar marcadas · ${a}`; if (!$('#arUndo').dataset.busy) $('#arUndo').textContent = `Desarchivar marcadas · ${r}`; };
    // Menú «Mostrar» con la cantidad de cada opción (se actualiza después de archivar o desarchivar)
    const arOpts = [['', 'Todas', () => true], ['a', 'Activas', o => !o.arch], ['r', 'Archivadas', o => o.arch], ['h6', 'Solo escuelas hasta 6°', o => o.maxC === 6], ['mo', 'Clases de CE en varias organizaciones', o => o.multi], [O.some(o => o.sci && !o.rr) ? 'sa' : 'sa', O.some(o => o.sci && !o.rr) ? 'Para archivar (Ciencias activas)' : 'Para archivar: 7° en escuelas hasta 6°', o => sugOf(o) === 'Archivar' && !o.rr], ['sd', 'Para desarchivar', o => sugOf(o) === 'Desarchivar']].concat(O.some(o => o.rr) ? [['rr', 'Ciencias de secciones Refuerzo / Remediación', o => !!o.rr], ['rra', 'Ciencias de Refuerzo / Remediación activas (para archivar)', o => !!o.rr && !o.arch]] : []).concat(O.some(o => o.sci && !o.rr) ? [['nc', '⚠ No coincide con el documento (✅ pero activa)', o => o.sci && o.dok && !o.arch], ['ty:Regular', 'Ciencias «Regular»', o => o.sci && o.kind === 'Regular'], ['ty:Clase', 'Ciencias «Clase»', o => o.sci && o.kind === 'Clase']] : []).concat(AR2 ? [...new Set(O.map(o => AR2.get(o.code) && AR2.get(o.code).fase).filter(Boolean))].sort().map(fz => ['fase:' + fz, 'Fase ' + fz, o => !!AR2.get(o.code) && AR2.get(o.code).fase === fz]) : []);
    const arFill = () => { const sl = $('#arfsel'), v = sl.value; sl.innerHTML = arOpts.map(([k, t, f]) => `<option value="${k}">${t} (${O.filter(f).length})</option>`).join(''); sl.value = v || ''; };
    arFill();
    $('#arfsel').onchange = () => { const b = { dataset: { t: $('#arfsel').value } }; let tb = null;
      const t = b.dataset.t, opt = arOpts.find(z => z[0] === t), okF = o => !t || (opt ? opt[2](o) : true);
      $$('.arrow').forEach(tr => { if (!okF(O[+tr.dataset.i])) tr.dataset.xhide = '1'; else delete tr.dataset.xhide; tb = tb || tr.closest('table'); });
      if (tb && tb.__cfs) cfApply(tb); else $$('.arrow').forEach(tr => tr.style.display = tr.dataset.xhide ? 'none' : ''); $('#archkall').checked = false; upd(); };
    $('#archkall').onchange = e => { $$('.arrow').filter(vis).forEach(tr => { const c = tr.querySelector('.archk'); if (c && !c.disabled) c.checked = e.target.checked; }); upd(); };
    $$('.archk').forEach(x => x.onchange = upd); upd();
    $('#armark').onclick = () => { $$('.arrow').filter(vis).forEach(tr => { const c = tr.querySelector('.archk'), v = sugOf(O[+tr.dataset.i]); if (c && !c.disabled) c.checked = v === 'Archivar' || v === 'Desarchivar'; }); upd(); };
    const log = [];
    const apply = async archive => {
      const pick = $$('.arrow').filter(vis).map(tr => tr.querySelector('.archk')).filter(c => c && c.checked && !c.disabled).map(c => +c.dataset.i).filter(i => O[i].arch !== archive);
      if (!pick.length) return msg($('#armsg'), archive ? 'No hay clases activas visibles y marcadas para archivar.' : 'No hay clases archivadas visibles y marcadas para desarchivar.', 'bad');
      const contra = pick.filter(i => sugOf(O[i]) !== (archive ? 'Archivar' : 'Desarchivar')).length;
      const est = pick.reduce((s, i) => s + (+O[i].est || 0), 0), ej = pick.slice(0, 3).map(i => `• ${O[i].code} · ${O[i].name}`).join('\n');
      if (!confirm(`Se van a ${archive ? 'ARCHIVAR' : 'DESARCHIVAR'} ${pick.length} clase(s) en Kira (${new Set(pick.map(i => O[i].code)).size} CE${est ? `, ${est} estudiantes en total` : ''}).\n\n${ej}${pick.length > 3 ? '\n…' : ''}${contra ? `\n\n⚠ ${contra} de ellas NO están sugeridas para ${archive ? 'archivar' : 'desarchivar'}.` : ''}\n\nEsto modifica Kira. ¿Continuar?`)) return;
      const B = archive ? $('#arDo') : $('#arUndo'); B.dataset.busy = '1'; $('#arDo').disabled = $('#arUndo').disabled = true; let k2 = 0, ok = 0, bad = 0;
      const st = (i, h) => { const td = $(`.arst[data-i="${i}"]`); if (td) td.innerHTML = h; };
      const w = async () => { while (k2 < pick.length) { const i = pick[k2++], o = O[i]; st(i, '<span class="hint">Cambiando…</span>');
        try { await apiSend('POST', '/class/archiveClass', { classId: o.classId, archive }); o.arch = archive; ok++;
          const tr = $(`.archk[data-i="${i}"]`); if (tr) tr.checked = false; const sg = $(`.arsug[data-i="${i}"]`); if (sg) sg.innerHTML = sugPill(o);
          const s0 = $(`.arst0[data-i="${i}"]`); if (s0) s0.innerHTML = archive ? '<span class="pill p-warn">Archivada</span>' : '<span class="pill p-ok">Activa</span>';
          st(i, `<span class="pill p-ok">${archive ? 'Archivada' : 'Desarchivada'}</span>`); log.push([new Date().toLocaleString('es-SV'), o.code, o.school, o.org, o.grado, o.sec, o.name, o.asig, o.classId, archive ? 'Archivada' : 'Desarchivada']);
        } catch (e) { bad++; st(i, `<span class="pill p-bad" title="${esc(e.message)}">Error</span>`); log.push([new Date().toLocaleString('es-SV'), o.code, o.school, o.org, o.grado, o.sec, o.name, o.asig, o.classId, 'Error: ' + e.message]); }
        msg($('#armsg'), `${archive ? 'Archivando' : 'Desarchivando'}… ${ok + bad}/${pick.length}`); } };
      await Promise.all(Array.from({ length: 4 }, w));
      delete B.dataset.busy; $('#arDo').disabled = $('#arUndo').disabled = false; $('#archkall').checked = false; CLS.clear(); arFill(); upd();
      $('#arlog').classList.remove('hidden'); $('#arlog').onclick = () => arSave([['Fecha', 'Código_CE', 'Escuela', 'Organización', 'Grado 2027', 'Sección', 'Clase', 'Materia', 'classId', 'Resultado']].concat(log), 'registro_archivar');
      msg($('#armsg'), `${archive ? 'Archivadas' : 'Desarchivadas'}: ${ok} clase(s)` + (bad ? ` · ${bad} con error` : '') + '. Descarga el «Registro de cambios (CSV)» como respaldo.', bad ? 'warn' : 'ok'); };
    $('#arDo').onclick = () => apply(true); $('#arUndo').onclick = () => apply(false);
  };
  // ---------- Grados por CE: qué grados tiene cada código del archivo (todas las organizaciones; solo lectura) ----------
  const gcGrade = x => { const n = String(x.name || '').match(/^\s*(\d{1,2})(?!\d)/); if (n) return +n[1]; const g = String(x.gradeLevel || '').match(/(\d{1,2})/); if (g) return +g[1]; return /kinder|pre|parv/i.test(String(x.gradeLevel || '')) ? 0 : null; };
  const gcLbl = g => g === 0 ? 'Parv.' : g + '°';
  $('#gcgo').onclick = async () => {
    const f = $('#gcfile').files && $('#gcfile').files[0]; let codes = [];
    if (f) { const T = parseCSV((await f.text()).replace(/^﻿/, '')).filter(r => r.some(c => String(c).trim())); const H = (T[0] || []).map(cn);
      let ci = H.findIndex(h => /^codigo_ce$|^codigo ce$|^codigo$|^code$|^cod_ce$/.test(h)); if (ci < 0) ci = 0;
      codes = T.slice(1).map(r => (String(r[ci] || '').match(/\d{4,6}/) || [''])[0]).filter(Boolean); }
    codes = [...new Set(codes.concat($('#gccodes').value.match(/\b\d{4,6}\b/g) || []))];
    if (!codes.length) return msg($('#gcmsg'), 'Sube el documento (columna CODIGO_CE) o pega códigos.', 'bad');
    const MT = meter(); const btn = $('#gcgo'); btn.disabled = true; $('#gcview').innerHTML = ''; $('#gcdl').classList.add('hidden');
    try { await headers(true); } catch (e) { btn.disabled = false; return msg($('#gcmsg'), e.message, 'bad'); }
    await prep(codes, $('#gcmsg'), true);
    const res = []; let k = 0, done = 0;
    const work = async () => { while (k < codes.length) { const code = codes[k++];
      try { const all = await findSchoolsAll(code);
        if (!all.length) res.push({ code, none: true, copies: [] });
        else { const copies = [];
          for (const sch of all) { const cl = await getClasses([sch.schoolId]); const gs = [...new Set(cl.map(gcGrade).filter(g => g != null))].sort((a, b) => a - b);
            copies.push({ name: sch.name || '', org: sch.parentOrgName || '', grades: gs, n: cl.length }); }
          const gs = [...new Set(copies.flatMap(c => c.grades))].sort((a, b) => a - b);
          res.push({ code, name: (copies.find(c => c.n) || copies[0]).name, copies, grades: gs, multi: new Set(copies.map(c => c.org)).size > 1 }); }
      } catch (e) { res.push({ code, err: e.message, copies: [] }); }
      done++; msg($('#gcmsg'), `Buscando grados en Kira… ${done}/${codes.length} CE`); } };
    await Promise.all(Array.from({ length: 10 }, work));
    btn.disabled = false;
    res.sort((a, b) => a.code.localeCompare(b.code));
    const rk = r => r.none ? 'No existe en Kira' : r.err ? 'Error' : !r.grades.length ? 'Sin clases activas' : `Inicia en ${gcLbl(r.grades[0])} · termina en ${gcLbl(r.grades[r.grades.length - 1])}`;
    const gaps = r => { const g = r.grades || []; const miss = []; for (let i = 1; i < g.length; i++) for (let x = g[i - 1] + 1; x < g[i]; x++) miss.push(x); return miss; };
    res.forEach(r => { r.rk = rk(r); r.gap = gaps(r); });
    const ranges = new Map(); res.forEach(r => ranges.set(r.rk, (ranges.get(r.rk) || 0) + 1));
    const ord = [...ranges.entries()].sort((a, b) => { const ia = /^Inicia/.test(a[0]), ib = /^Inicia/.test(b[0]); return ia !== ib ? (ia ? -1 : 1) : b[1] - a[1]; });
    const nM = res.filter(r => r.multi).length;
    const card = (key, a, t, col) => `<div class="stat gcc" data-k="${esc(key)}" style="cursor:pointer" title="Clic para ver solo estos CE"><b${col ? ` style="color:${col}"` : ''}>${a}</b><span>${esc(t)}</span></div>`;
    $('#gcview').innerHTML = `<div class="stats">${card('', res.length, 'CE revisados (todos)')}${nM ? card('__multi', nM, 'CE en varias organizaciones', '#5b3fd0') : ''}${ord.map(([t, n]) => card(t, n, t, /^Inicia/.test(t) ? '' : '#b3261e')).join('')}</div>
      <p class="hint" id="gcshow" style="margin:6px 0">Mostrando todos los CE · haz clic en una card para filtrar</p>
      <div style="overflow:auto;max-height:62vh"><table id="gctable"><thead><tr><th>Código</th><th>Escuela</th><th>Organización</th><th>Grado inicial</th><th>Grado final</th><th>Grados</th><th>Clases activas</th></tr></thead><tbody>
      ${res.map(r => { const rows = r.copies.length ? r.copies : [{ name: '', org: '', grades: [], n: 0 }];
        return rows.map((c, j) => `<tr class="gcrow" data-k="${esc(r.rk)}" data-m="${r.multi ? 1 : ''}"${j === 0 && rows.length > 1 ? '' : ''}><td class="mono"${j ? ' style="color:var(--muted)"' : ''}>${esc(r.code)}</td><td${j ? ' style="color:var(--muted)"' : ''}>${esc(c.name || r.name || '')}</td><td>${esc(c.org)}</td><td>${c.grades.length ? gcLbl(c.grades[0]) : '—'}</td><td>${c.grades.length ? gcLbl(c.grades[c.grades.length - 1]) : '—'}</td><td>${c.grades.length ? c.grades.map(gcLbl).join(', ') : (r.none ? '<span class="pill p-bad">No existe en Kira</span>' : r.err ? `<span class="pill p-bad">${esc(r.err)}</span>` : '<span class="hint" style="margin:0">Sin clases activas</span>')}${j === 0 && rows.length === 1 && r.gap.length ? ` <span class="pill p-warn" title="Grados que faltan en medio">falta ${r.gap.map(gcLbl).join(', ')}</span>` : ''}</td><td>${c.n}</td></tr>`).join('')
          + (rows.length > 1 && r.grades.length ? `<tr class="gcrow" data-k="${esc(r.rk)}" data-m="1" style="background:var(--gray-bg)"><td class="mono" style="color:var(--muted)">${esc(r.code)}</td><td><b>CE completo</b> <span class="hint" style="margin:0">(todas las organizaciones)</span></td><td></td><td><b>${gcLbl(r.grades[0])}</b></td><td><b>${gcLbl(r.grades[r.grades.length - 1])}</b></td><td>${r.grades.map(gcLbl).join(', ')}${r.gap.length ? ` <span class="pill p-warn" title="Grados que faltan en medio">falta ${r.gap.map(gcLbl).join(', ')}</span>` : ''}</td><td></td></tr>` : ''); }).join('')}</tbody></table></div>`;
    $$('.gcc').forEach(c => c.onclick = () => { const k2 = c.dataset.k; $$('.gcc').forEach(x => x.style.outline = x === c && k2 ? '2px solid var(--accent)' : '');
      $$('.gcrow').forEach(tr => { if (!k2 || (k2 === '__multi' ? tr.dataset.m : tr.dataset.k === k2)) delete tr.dataset.xhide; else tr.dataset.xhide = '1'; });
      const tb = $('#gctable'); if (tb && tb.__cfs) cfApply(tb); else $$('.gcrow').forEach(tr => tr.style.display = tr.dataset.xhide ? 'none' : '');
      $('#gcshow').textContent = !k2 ? 'Mostrando todos los CE · haz clic en una card para filtrar' : `Mostrando: ${k2 === '__multi' ? 'CE en varias organizaciones' : k2} · clic en «CE revisados (todos)» para quitar el filtro`; });
    $('#gcdl').classList.remove('hidden');
    $('#gcdl').onclick = () => { const L = [['Código_CE', 'Escuela', 'Organización', 'Grado inicial', 'Grado final', 'Grados', 'Clases activas', 'Rango del CE (todas las organizaciones)', 'Grados que faltan en medio', 'Varias organizaciones']];
      res.forEach(r => (r.copies.length ? r.copies : [{ name: '', org: '', grades: [], n: 0 }]).forEach(c => L.push([r.code, c.name || r.name || '', c.org, c.grades.length ? gcLbl(c.grades[0]) : '', c.grades.length ? gcLbl(c.grades[c.grades.length - 1]) : '', c.grades.map(gcLbl).join(', '), c.n, r.rk, r.gap.map(gcLbl).join(', '), r.multi ? 'Sí' : ''])));
      arSave(L, 'grados_por_ce'); };
    msg($('#gcmsg'), `Listo: ${res.length} CE revisados · ${ord.filter(([t]) => /^Inicia/.test(t)).length} rangos de grados distintos` + (nM ? ` · ${nM} en varias organizaciones` : '') + MT(), 'ok');
  };
  // ---------- Clases por año escolar (campo schoolYear de Kira; activas y archivadas; solo lectura) ----------
  $('#aygo').onclick = async () => {
    const f = $('#ayfile').files && $('#ayfile').files[0]; let codes = [];
    if (f) { const T = parseCSV((await f.text()).replace(/^﻿/, '')).filter(r => r.some(c => String(c).trim())); const H = (T[0] || []).map(cn);
      let ci = H.findIndex(h => /^codigo_ce$|^codigo ce$|^codigo$|^code$|^cod_ce$|^codigo centro$/.test(h)); if (ci < 0) ci = 0;
      codes = T.slice(1).map(r => (String(r[ci] || '').match(/\d{4,6}/) || [''])[0]).filter(Boolean); }
    codes = [...new Set(codes.concat($('#aycodes').value.match(/\b\d{4,6}\b/g) || []))];
    if (!codes.length) return msg($('#aymsg'), 'Sube el documento (columna CODIGO_CE) o pega códigos.', 'bad');
    const MT = meter(); const btn = $('#aygo'); btn.disabled = true; $('#ayview').innerHTML = ''; $('#aydl').classList.add('hidden');
    try { await headers(true); } catch (e) { btn.disabled = false; return msg($('#aymsg'), e.message, 'bad'); }
    await prep(codes, $('#aymsg'), false);
    const rows = []; let k = 0, done = 0;
    const work = async () => { while (k < codes.length) { const code = codes[k++];
      try { const all = await findSchoolsAll(code);
        if (!all.length) rows.push({ code, name: '', org: '', cls: [], none: true });
        for (const sch of all) rows.push({ code, name: sch.name || '', org: sch.parentOrgName || '', cls: await getClassesAllArch([sch.schoolId]), multi: all.length > 1 });
      } catch (e) { rows.push({ code, name: '', org: '', cls: [], err: e.message }); }
      done++; msg($('#aymsg'), `Leyendo clases en Kira… ${done}/${codes.length} CE`); } };
    await Promise.all(Array.from({ length: 10 }, work));
    btn.disabled = false;
    const years = [...new Set(rows.flatMap(r => r.cls.map(x => x.schoolYear)).filter(y => y != null))].sort();
    const cur = new Date().getFullYear(); const def = years.includes(cur) ? cur : years[years.length - 1];
    const tipo = x => { const t = cn(partsOfClass(x).tipo); return /refuerzo/.test(t) || /refuerzo/i.test(x.classType || '') ? 'Refuerzo' : /remedia/.test(t) || /remedia/i.test(x.classType || '') ? 'Remediación' : /^clases?$/.test(t) ? 'Clase' : /^regular$/.test(t) ? 'Regular' : 'Otra'; };
    const draw = Y => {
      const R2 = rows.map(r => { const L = r.cls.filter(x => String(x.schoolYear) === String(Y)), a = L.filter(x => x.archived).length, by = {};
        L.forEach(x => { const t = tipo(x); by[t] = (by[t] || 0) + 1; }); return { ...r, tot: L.length, arch: a, act: L.length - a, by }; });
      R2.sort((p, q) => q.tot - p.tot || p.code.localeCompare(q.code));
      const conC = new Set(R2.filter(r => r.tot).map(r => r.code)).size, sinC = codes.length - conC, T = R2.reduce((s, r) => s + r.tot, 0), A = R2.reduce((s, r) => s + r.arch, 0);
      const st = (a, t, col) => `<div class="stat"><b${col ? ` style="color:${col}"` : ''}>${a}</b><span>${t}</span></div>`;
      $('#ayview').innerHTML = `<div class="row" style="align-items:center;margin-bottom:8px"><div class="s"><b style="font-size:13px">Año escolar:</b></div><div class="s"><select id="aysel" style="font-size:13px;padding:6px 10px;border:1px solid var(--line);border-radius:8px;background:var(--panel);color:inherit">${years.map(y => `<option value="${y}"${String(y) === String(Y) ? ' selected' : ''}>${y}</option>`).join('')}</select></div></div>
        <div class="stats">${st(codes.length, 'CE revisados')}${st(conC, `CE con clases ${Y}`, '#1f7a4d')}${st(sinC, `CE sin clases ${Y}`, sinC ? '#b3261e' : '')}${st(T.toLocaleString(), `Clases ${Y}`)}${st((T - A).toLocaleString(), 'Activas', '#1f7a4d')}${st(A.toLocaleString(), 'Archivadas', '#b26a00')}</div>
        <div class="aywrap"><table id="aytable" data-nocf="1"><thead><tr><th class="w1">Código centro</th><th>Escuela</th><th class="w1">Organización</th><th class="n">Clases ${Y}</th><th class="n">Activas</th><th class="n">Archivadas</th><th class="n">Regular</th><th class="n">Clase</th><th class="n">Refuerzo</th><th class="n">Remediación</th></tr>
          <tr class="ayf">${['', '', '', '', '', '', '', '', '', ''].map((_, i) => `<th${i === 0 || i === 2 ? ' class="w1"' : i > 2 ? ' class="n"' : ''}><input data-c="${i}" placeholder="Filtrar…"${i > 2 ? ' title="Número o condición: >0, =0, <10"' : ''}></th>`).join('')}</tr></thead><tbody>
        ${R2.map(r => `<tr class="ayrow"><td class="mono w1">${esc(r.code)}</td><td>${esc(r.name)}${r.none ? ' <span class="pill p-bad">No existe en Kira</span>' : r.err ? ` <span class="pill p-bad">${esc(r.err)}</span>` : ''}${r.multi ? ' <span class="pill p-gray" title="El código está en varias organizaciones">varias org.</span>' : ''}</td><td class="w1">${esc(r.org)}</td><td class="n"><b>${r.tot}</b></td><td class="n">${r.act}</td><td class="n">${r.arch}</td><td class="n">${r.by.Regular || 0}</td><td class="n">${r.by.Clase || 0}</td><td class="n">${r.by.Refuerzo || 0}</td><td class="n">${r.by['Remediación'] || 0}</td></tr>`).join('')}</tbody></table></div><p class="hint" id="aycount" style="margin:6px 0 0"></p>`;
      // Filtros de texto bajo cada encabezado (como en Pregunta Kira); en números acepta >, <, =
      const ayF = () => { const q = $$('.ayf input').map(i => i.value.trim()); let n = 0;
        $$('.ayrow').forEach(tr => { const ok = q.every((v, i) => !v || cfTest(i > 2 && /^-?\d+$/.test(v) ? '=' + v : v, tr.cells[i].textContent.replace(/\s+/g, ' ').trim())); tr.style.display = ok ? '' : 'none'; if (ok) n++; });
        $('#aycount').textContent = q.some(Boolean) ? `Mostrando ${n} de ${R2.length} filas` : `${R2.length} filas`; };
      $$('.ayf input').forEach(i => i.oninput = ayF); ayF();
      $('#aysel').onchange = e => draw(e.target.value);
      $('#aydl').classList.remove('hidden');
      $('#aydl').onclick = () => arSave([['Código centro', 'Escuela', 'Organización', 'Año escolar', 'Clases', 'Activas', 'Clases archivadas', 'Regular', 'Clase', 'Refuerzo', 'Remediación', 'Varias organizaciones']].concat(R2.map(r => [r.code, r.name, r.org, Y, r.tot, r.act, r.arch, r.by.Regular || 0, r.by.Clase || 0, r.by.Refuerzo || 0, r.by['Remediación'] || 0, r.multi ? 'Sí' : ''])), 'clases_anio_' + Y);
    };
    if (!years.length) { msg($('#aymsg'), 'No se encontraron clases para esos códigos.' + MT(), 'bad'); return; }
    draw(def);
    msg($('#aymsg'), `Listo: ${codes.length} CE · años escolares encontrados: ${years.join(', ')}` + MT(), 'ok');
  };
  // ---------- Asignar Refuerzo a las aulas «0-----AULA…» (organización abierta en Kira, ej. El Salvador Demo) ----------
  // Usa la organización de la página actual; asigna con el mismo POST /kira-assignment/v2/bulk-assign que «Asignar»
  const rfOrg = () => (location.pathname.match(/\/organization\/([0-9a-f-]{36})/i) || [])[1] || ORG;
  // «0-----AULA1», «0--AULA 1», «0 - - Aula 1», «0–AULA 1»…
  const isAula = x => /^\s*[0o][\s\-–—_.·]*aula/i.test(String(x.name || '')) || /^aula\s*\d/i.test(String(x.name || '').trim());
  let RF = null;
  $('#rfgo').onclick = async () => {
    const O = rfOrg(), MT = meter(), btn = $('#rfgo'); btn.disabled = true; $('#rfview').innerHTML = ''; RF = null;
    try { await headers(true);
      msg($('#rfmsg'), 'Leyendo sedes de la organización abierta en Kira…');
      // Primero se revisa en qué organización está la página: esta pestaña es para las sedes «SEDE…» (El Salvador Demo)
      const d0 = await apiGet(`/org/${O}/schools`, [['pageSize', '100'], ['page', '0']]); const tot0 = +(d0 && d0.totalSchools) || 0, L0 = (d0 && d0.schools) || [];
      const orgName = (L0[0] && (L0[0].parentOrgName || L0[0].orgName)) || '';
      if (tot0 > 300 || !L0.some(x => /^sede/i.test(String(x.code ?? '').trim()))) { btn.disabled = false;
        return msg($('#rfmsg'), `La página de Kira está en la organización «${orgName || 'El Salvador'}»${tot0 ? ` (${tot0.toLocaleString()} escuelas)` : ''}, que no tiene sedes «SEDE…». En Kira cambia a «El Salvador Demo» (menú de arriba a la izquierda), espera a que cargue y vuelve a presionar «Cargar sedes y aulas».`, 'bad'); }
      const sch0 = []; for (let p = 0; p < 20; p++) { const d = await apiGet(`/org/${O}/schools`, [['pageSize', '100'], ['page', String(p)]]); const L = (d && d.schools) || []; sch0.push(...L); if (L.length < 100) break; }
      // Se excluyen las sedes con letra al final del número (ej. SEDE15A, SEDE23A)
      const conLetra = x => /\d+\s*[a-z]$/i.test(String(x.code ?? '').trim()) || /\d+\s*[a-z]$/i.test(String(x.name || '').trim());
      const sch = sch0.filter(x => !conLetra(x)), excl = sch0.filter(conLetra);
      // Cursos de Refuerzo (Lenguaje y Matemáticas, grados 2 a 11)
      const cat = {}; let cursor = null;
      for (let g = 0; g < 10; g++) { const body = { types: ['COURSE'], pageSize: 100, creatorIds: [COURSE_CREATOR], sortField: 'TITLE', sortDirection: 'ASC', searchTerm: 'Refuerzo' }; if (cursor) body.cursor = cursor;
        const d = await apiSend('POST', `/org/${O}/resources`, body); for (const it of (d && d.items) || []) { const m = String(it.title || '').match(/^\s*Refuerzo\s+(Lenguaje|Matem\S*)\s+Grado\s+(\d{1,2})\s*$/i); if (m) cat[(/^l/i.test(m[1]) ? 'L' : 'M') + '|' + (+m[2])] = { id: it.id, title: String(it.title).trim() }; }
        if (!d || !d.hasMore || !d.nextCursor) break; cursor = d.nextCursor; }
      const rows = [], noAula = []; let k = 0, done = 0;
      const w = async () => { while (k < sch.length) { const s = sch[k++];
        try { const items = []; let cur = null;
          for (let g = 0; g < 20; g++) { const p = [['schoolIds[]', s.schoolId], ['archivedFilter', 'ACTIVE'], ['limit', '100']]; if (cur) p.push(['cursor', cur]); const d = await apiGet(`/org/${O}/classes/picker`, p); items.push(...((d && d.items) || [])); if (!d || !d.hasMore || !d.nextCursor) break; cur = d.nextCursor; }
          if (!items.some(isAula)) noAula.push({ code: String(s.code ?? '').trim(), school: s.name || '', names: items.map(x => String(x.name || '').trim()) });
          items.filter(isAula).forEach(x => rows.push({ code: String(s.code ?? '').trim(), school: s.name || '', classId: x.classId, name: String(x.name || '').trim(), est: x.studentsCount ?? '', has: [] }));
        } catch (e) { rows.push({ code: String(s.code ?? ''), school: s.name || '', err: e.message }); }
        done++; msg($('#rfmsg'), `Leyendo aulas… ${done}/${sch.length} sedes`); } };
      await Promise.all(Array.from({ length: 8 }, w));
      // Refuerzos que ya tiene cada aula
      const ids = rows.filter(r => r.classId).map(r => r.classId), byId = new Map(rows.filter(r => r.classId).map(r => [r.classId, r]));
      for (let i = 0; i < ids.length; i += 25) { const d = await apiSend('POST', '/kira-assignment/v2/assigned-resources-for-classes', { classIds: ids.slice(i, i + 25), organizationId: O });
        for (const it of (d && d.items) || []) { const r = byId.get(it.classId); if (r && /refuerzo/i.test(it.title || '')) r.has.push(String(it.title).trim()); } }
      rows.sort((a, b) => a.code.localeCompare(b.code, 'es', { numeric: true }) || String(a.name).localeCompare(String(b.name), 'es', { numeric: true }));
      RF = { O, rows, cat, sch };
      const grades = [...new Set(Object.keys(cat).map(k2 => +k2.split('|')[1]))].sort((a, b) => a - b);
      const aulas = rows.filter(r => r.classId), sedes = new Set(aulas.map(r => r.code)).size;
      const st = (a, t, col) => `<div class="stat"><b${col ? ` style="color:${col}"` : ''}>${a}</b><span>${t}</span></div>`;
      $('#rfview').innerHTML = `<div class="stats">${st(esc(orgName || '—'), 'Organización abierta en Kira')}${st(sch.length, 'Sedes a trabajar')}${excl.length ? `<div class="stat" title="${esc(excl.map(x => x.name).join(' · '))}"><b style="color:#b26a00">${excl.length}</b><span>Excluidas (con letra): ${esc(excl.map(x => String(x.code ?? '').trim()).join(', '))}</span></div>` : ''}${st(sedes, 'Sedes con aulas «0-----AULA»', '#1f7a4d')}${st(aulas.length, 'Aulas')}${st(aulas.filter(r => r.has.length).length, 'Aulas que ya tienen algún Refuerzo', '#b26a00')}${st(Object.keys(cat).length, 'Cursos de Refuerzo encontrados')}${noAula.length ? st(noAula.length, 'Sedes sin aulas «0-…AULA» (ver lista abajo)', '#b3261e') : ''}</div>
        <div class="row" style="margin:8px 0;align-items:center;gap:10px">
          <div class="s"><b style="font-size:13px">Grado del contenido:</b></div><div class="s"><select id="rfgr" style="font-size:13px;padding:6px 10px;border:1px solid var(--line);border-radius:8px;background:var(--panel);color:inherit"><option value="">Seleccionar grado</option>${grades.map(g => `<option value="${g}">Grado ${g}</option>`).join('')}</select></div>
          <div class="s"><label style="font-size:13px"><input type="checkbox" id="rfL" checked> Refuerzo Lenguaje</label></div><div class="s"><label style="font-size:13px"><input type="checkbox" id="rfM" checked> Refuerzo Matemáticas</label></div>
          <div class="s"><button id="rfdo" class="p">Asignar a las aulas marcadas</button></div><div class="s"><button id="rflog" class="hidden">Registro (CSV)</button></div><div class="s"><span id="rfsel" class="hint"></span></div></div>
        <div class="aywrap"><table id="rftable" data-nocf="1"><thead><tr><th class="w1"><input type="checkbox" id="rfall"></th><th class="w1">Código</th><th>Sede</th><th class="w1">Aula</th><th class="n">Estudiantes</th><th>Refuerzos que ya tiene</th><th class="w1">Estado</th></tr></thead><tbody>
        ${rows.map((r, i) => r.classId ? `<tr class="rfrow"><td class="w1"><input type="checkbox" class="rfchk" data-i="${i}"></td><td class="mono w1">${esc(r.code)}</td><td>${esc(r.school)}</td><td class="w1">${esc(r.name)}</td><td class="n">${esc(r.est)}</td><td class="rfhas" data-i="${i}" style="font-size:12px">${r.has.map(esc).join('<br>')}</td><td class="w1 rfst" data-i="${i}"></td></tr>` : `<tr><td></td><td class="mono w1">${esc(r.code)}</td><td>${esc(r.school)}</td><td colspan="4"><span class="pill p-bad">${esc(r.err || '')}</span></td></tr>`).join('')}</tbody></table></div>
        ${noAula.length ? `<details style="margin-top:10px" open><summary><b>${noAula.length} sede(s) sin aulas reconocidas</b> — estas son sus clases en Kira</summary><ul>${noAula.sort((a, b) => a.code.localeCompare(b.code, 'es', { numeric: true })).map(n => `<li><span class="mono">${esc(n.code)}</span> · ${esc(n.school)}: ${n.names.length ? n.names.map(x => `«${esc(x)}»`).join(', ') : '<i>sin clases activas</i>'}</li>`).join('')}</ul></details>` : ''}`;
      const upd = () => { const n = $$('.rfchk').filter(c => c.checked).length, g = $('#rfgr').value, cs = [$('#rfL').checked && 'Lenguaje', $('#rfM').checked && 'Matemáticas'].filter(Boolean);
        $('#rfsel').textContent = `${n} aula(s) marcada(s)` + (g && cs.length ? ` · se asignará: ${cs.map(c => `Refuerzo ${c} Grado ${g}`).join(' y ')}` : ''); };
      $$('.rfchk').forEach(c => c.onchange = upd); ['#rfgr', '#rfL', '#rfM'].forEach(q => $(q).onchange = upd);
      $('#rfall').onchange = e => { $$('.rfchk').forEach(c => c.checked = e.target.checked); upd(); }; upd();
      const log = [];
      $('#rfdo').onclick = async () => {
        const g = $('#rfgr').value; if (!g) return msg($('#rfmsg'), 'Elige el grado del contenido.', 'bad');
        const subs = [$('#rfL').checked && 'L', $('#rfM').checked && 'M'].filter(Boolean); if (!subs.length) return msg($('#rfmsg'), 'Marca Lenguaje, Matemáticas o ambos.', 'bad');
        const pick = $$('.rfchk').filter(c => c.checked).map(c => +c.dataset.i); if (!pick.length) return msg($('#rfmsg'), 'Marca al menos un aula.', 'bad');
        const courses = subs.map(sb => RF.cat[sb + '|' + g]).filter(Boolean); if (courses.length < subs.length) return msg($('#rfmsg'), `No se encontró el curso de Refuerzo de Grado ${g} en esta organización.`, 'bad');
        // No se repite un curso que el aula ya tiene
        // Un aula no puede tener dos grados del mismo Refuerzo: si ya tiene «Refuerzo Lenguaje Grado X» (cualquier grado), no se le asigna otro de Lenguaje
        const subjOf = t => /refuerzo\s+lenguaje/i.test(t) ? 'L' : /refuerzo\s+matem/i.test(t) ? 'M' : '';
        const blocked = (i, c) => RF.rows[i].has.some(h => subjOf(h) && subjOf(h) === subjOf(c.title));
        const plan = courses.map(c => ({ c, ids: pick.filter(i => !blocked(i, c)), skip: pick.filter(i => blocked(i, c)).length }));
        const tot = plan.reduce((s, p) => s + p.ids.length, 0); if (!tot) return msg($('#rfmsg'), 'Las aulas marcadas ya tienen un Refuerzo de esa materia (no se asigna otro grado para evitar duplicados).', 'warn');
        const sed = new Set(pick.map(i => RF.rows[i].code)).size;
        if (!confirm(`Se va a asignar en Kira (${O === ORG ? 'El Salvador' : 'organización abierta'}):\n\n${plan.map(p => `• ${p.c.title} → ${p.ids.length} aula(s)${p.skip ? ` (${p.skip} ya tienen un Refuerzo de esa materia, se omiten)` : ''}`).join('\n')}\n\n${pick.length} aula(s) de ${sed} sede(s). Esto modifica Kira. ¿Continuar?`)) return;
        const btn2 = $('#rfdo'); btn2.disabled = true; let ok = 0, bad = 0;
        for (const p of plan) for (let i = 0; i < p.ids.length; i += 25) { const part = p.ids.slice(i, i + 25);
          part.forEach(j => { const td = $(`.rfst[data-i="${j}"]`); if (td) td.innerHTML = '<span class="hint">Asignando…</span>'; });
          try { await apiSend('POST', '/kira-assignment/v2/bulk-assign', { ...assignBody(p.c, part.map(j => RF.rows[j].classId)), organizationId: O }); ok += part.length;
            part.forEach(j => { const r = RF.rows[j]; r.has.push(p.c.title); const h = $(`.rfhas[data-i="${j}"]`); if (h) h.innerHTML = r.has.map(esc).join('<br>'); const td = $(`.rfst[data-i="${j}"]`); if (td) td.innerHTML = '<span class="pill p-ok">Asignado</span>'; log.push([new Date().toLocaleString('es-SV'), r.code, r.school, r.name, p.c.title, 'Asignado']); });
          } catch (e) { bad += part.length; part.forEach(j => { const r = RF.rows[j]; const td = $(`.rfst[data-i="${j}"]`); if (td) td.innerHTML = `<span class="pill p-bad" title="${esc(e.message)}">Error</span>`; log.push([new Date().toLocaleString('es-SV'), r.code, r.school, r.name, p.c.title, 'Error: ' + e.message]); }); }
          msg($('#rfmsg'), `Asignando… ${ok + bad}/${tot}`); }
        btn2.disabled = false; $('#rflog').classList.remove('hidden');
        $('#rflog').onclick = () => arSave([['Fecha', 'Código', 'Sede', 'Aula', 'Curso', 'Resultado']].concat(log), 'registro_refuerzo');
        msg($('#rfmsg'), `Asignados: ${ok}` + (bad ? ` · ${bad} con error` : '') + '. Descarga el «Registro (CSV)» como respaldo.', bad ? 'warn' : 'ok'); };
      msg($('#rfmsg'), `Listo: ${aulas.length} aulas en ${sedes} sedes · ${Object.keys(cat).length} cursos de Refuerzo` + MT(), 'ok');
    } catch (e) { msg($('#rfmsg'), 'Error: ' + e.message, 'bad'); }
    btn.disabled = false;
  };
  // ---------- Buscar clases (como la página «Clases» de Kira: búsqueda, estado, escuelas, filtros por columna y CSV de todo el resultado) ----------
  const BC = { q: null, cursors: [null], page: 0, items: [], hasMore: false, stop: false };
  const bcTipo = x => x.classType || (() => { const t = cn(partsOfClass(x).tipo); return /refuerzo/.test(t) ? 'Refuerzo' : /remedia/.test(t) ? 'Remediación' : /^clases?$/.test(t) ? 'Clase' : /^regular$/.test(t) ? 'Regular' : ''; })();
  const bcCols = [['Clase', x => x.name || ''], ['Estado', x => x.archived ? 'Archivado' : 'Activo'], ['Escuela', x => x.schoolName || ''], ['Organización', x => x.parentOrgName || x.orgName || ''], ['Código de escuela', x => x.schoolCode || ''], ['Nivel de grado', x => x.gradeLevel || ''], ['Track', x => { const t = partsOfClass({ name: x.name }).track; return t && t !== '-' ? t : ''; }], ['Subtrack', x => { const t = partsOfClass({ name: x.name }).subtrack; return t && t !== '-' ? t : ''; }], ['Asignatura', x => ({ MATHEMATICS: 'Matemáticas', ENGLISH_LANGUAGE_ARTS: 'Lenguaje', SCIENCE: 'Ciencia' })[x.subject] || x.subject || cmSubj(x.name)], ['Sección', x => x.section || ''], ['Turno (bloque)', x => x.scheduleBlock || ''], ['Maestros', x => x.primaryTeacherName || ''], ['Estudiantes', x => x.studentsCount ?? ''], ['Contenido asignado', x => { const a = BC.asg && BC.asg.get(x.classId); return a ? a.join(' | ') : ''; }], ['Cursos', x => { const a = BC.asg && BC.asg.get(x.classId); return a ? a.length : ''; }], ['Tipo de clase', bcTipo], ['Año escolar', x => x.schoolYear ?? ''], ['Fases', x => bcFaseOf(x)]];
  // Fase de cada clase según la hoja de fases (pestañas «Grupo y fase» por escuela y «MG» por aula: código-grado-track-subtrack-sección-turno)
  const BC_FASE_SHEET = '17OlDs1_cH4EGoWhd3Gn1rtecn5Swu79IVaUUKuXp1UM';
  const bcFz = v => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim().replace(/^-+$/, '');
  const bcFaseKey = (code, g, tr, st, sec, tu) => [code, String(g ?? '').replace(/\D/g, ''), tr, st, sec, tu].map(bcFz).join('|');
  let bcFaseP = null;
  const bcFaseLoad = () => bcFaseP || (bcFaseP = (async () => {
    const F = { esc: new Map(), mg: new Set(), err: '' };
    try { const g = await loadSheet(BC_FASE_SHEET, 'Grupo y fase'), h = g[0].map(bcFz), ic = h.findIndex(x => /CODIGO/.test(x)), iF = h.findIndex(x => /^FASES?$/.test(x));
      g.slice(1).forEach(r => { const c = bcFz(r[ic]), f = bcFz(r[iF]); if (c && f) F.esc.set(c, f); }); } catch (e) { F.err = e.message; }
    try { const m = await loadSheet(BC_FASE_SHEET, 'MG'), h = m[0].map(bcFz), ix = k => h.findIndex(x => x === k);
      const [ic, ig, it, is, ise, itu] = [h.findIndex(x => /CODIGO/.test(x)), ix('GRADO (NUMERO)'), ix('TRACK'), ix('SUBTRACK'), ix('SECCION'), ix('TURNO')];
      m.slice(1).forEach(r => { if (r[ic]) F.mg.add(bcFaseKey(r[ic], r[ig], r[it], r[is], r[ise], r[itu])); }); } catch (e) { F.err = F.err || e.message; }
    BC.fase = F; return F; })());
  const bcFaseOf = x => { const F = BC.fase; if (!F) return ''; const code = bcFz(x.schoolCode); if (!code) return '';
    const p = partsOfClass({ name: x.name }); if (F.mg.has(bcFaseKey(code, p.grado, p.track, p.subtrack, p.seccion, p.turno))) return 'MG';
    return F.esc.get(code) || ''; };
  const bcParams = (q, extra) => { const p = [['archivedFilter', q.st], ['sortField', 'CREATED_AT'], ['sortDirection', 'DESC']]; if (q.term) p.push(['searchTerm', q.term]); q.ids.forEach(id => p.push(['schoolIds[]', id])); return p.concat(extra || []); };
  const bcFilt = () => $$('.bcf input').map(i => i.value.trim());
  const bcPass = (x, f) => f.every((v, i) => !v || cfTest(/^\d+$/.test(v) && [12, 14, 16].includes(i) ? '=' + v : v, String(bcCols[i][1](x))));
  // Con filtros de columna se filtra sobre TODO el resultado (se cargan todas las clases una vez, por lotes)
  const bcRow = x => `<tr>${bcCols.map(([h, g], i) => { const v = g(x); if (i === 13) { const a = BC.asg && BC.asg.get(x.classId); return `<td style="min-width:220px">${!a ? '<span class="hint" style="margin:0">—</span>' : a.length ? a.map(esc).join('<br>') : '<span class="pill p-gray">Sin contenido</span>'}</td>`; } if (i === 17) return `<td class="w1">${v ? `<span class="pill ${v === 'MG' ? 'p-warn' : 'p-info'}">${esc(v)}</span>` : '<span class="hint" style="margin:0">—</span>'}</td>`; return i === 1 ? `<td class="w1"><span class="pill ${x.archived ? 'p-gray' : 'p-ok'}">● ${esc(v)}</span></td>` : `<td${[12, 14, 16].includes(i) ? ' class="n"' : i === 0 || i === 2 ? ' style="min-width:240px"' : i === 4 ? ' class="w1 mono"' : ' class="w1"'}>${esc(v)}</td>`; }).join('')}</tr>`;
  // Contenido asignado (opcional): cursos de cada clase, 25 clases por consulta; se guarda por classId
  BC.asg = new Map();
  async function bcAsgLoad(rows, label) {
    const ids = [...new Set(rows.map(x => x.classId).filter(id => id && !BC.asg.has(id)))]; if (!ids.length) return 0;
    const lots = []; for (let i = 0; i < ids.length; i += 25) lots.push(ids.slice(i, i + 25));
    let k = 0, done = 0;
    const w = async () => { while (k < lots.length && !BC.stop) { const part = lots[k++];
      const d = await apiSend('POST', '/kira-assignment/v2/assigned-resources-for-classes', { classIds: part, organizationId: ORG });
      const m = new Map(part.map(id => [id, []])); for (const it of (d && d.items) || []) if (m.has(it.classId)) m.get(it.classId).push(String(it.title || '').trim());
      m.forEach((v, id) => BC.asg.set(id, v)); done++; if (label && lots.length > 2) msg($('#bcmsg'), `${label}… ${done}/${lots.length} lotes de 25 clases`); } };
    await Promise.all(Array.from({ length: Math.min(6, nW(), lots.length) }, w)); return ids.length; }
  let bcAsgBusy = false;
  const bcAsgVisible = rows => { if (!$('#bcasg').checked || bcAsgBusy) return; const need = rows.filter(x => !BC.asg.has(x.classId)); if (!need.length) return;
    bcAsgBusy = true; bcAsgLoad(need).then(() => { bcAsgBusy = false; bcDraw(); }).catch(e => { bcAsgBusy = false; msg($('#bcmsg'), 'Error al leer el contenido asignado: ' + e.message, 'bad'); }); };
  const bcDraw = () => { const f = bcFilt();
    if (f.some(Boolean)) {
      if (!BC.full) { $('#bcbody').innerHTML = `<tr><td colspan="${bcCols.length}" class="hint">Cargando todas las clases del resultado para filtrar…</td></tr>`; $('#bcpag').textContent = ''; $('#bcprev').disabled = $('#bcnext').disabled = true; bcEnsureFull(); return; }
      const L = BC.full.filter(x => bcPass(x, f)), pg = Math.min(BC.fpage || 0, Math.max(0, Math.ceil(L.length / BC.size) - 1)); BC.fpage = pg;
      const part = L.slice(pg * BC.size, pg * BC.size + BC.size);
      bcAsgVisible(part); $('#bcbody').innerHTML = part.map(bcRow).join('') || `<tr><td colspan="${bcCols.length}" class="hint">Ninguna clase cumple tus filtros</td></tr>`;
      $('#bcpag').textContent = L.length ? `Mostrando ${pg * BC.size + 1}-${pg * BC.size + part.length} de ${L.length.toLocaleString()} con tus filtros (de ${BC.full.length.toLocaleString()} en total)` : `0 de ${BC.full.length.toLocaleString()} con tus filtros`;
      $('#bcprev').disabled = pg === 0; $('#bcnext').disabled = (pg + 1) * BC.size >= L.length; return; }
    const L = BC.items; bcAsgVisible(L);
    $('#bcbody').innerHTML = L.map(bcRow).join('') || `<tr><td colspan="${bcCols.length}" class="hint">Sin resultados</td></tr>`;
    const a = BC.page * BC.size + 1; $('#bcpag').textContent = BC.items.length ? `Mostrando ${a}-${a + BC.items.length - 1}${BC.total != null ? ' de ' + BC.total.toLocaleString() : ''}` : 'Sin resultados';
    $('#bcprev').disabled = BC.page === 0; $('#bcnext').disabled = !BC.hasMore; };
  const bcLoad = async () => { const d = await apiGet(`/org/${BC.q.org}/classes/picker`, bcParams(BC.q, [['limit', String(BC.size)]].concat(BC.cursors[BC.page] ? [['cursor', BC.cursors[BC.page]]] : [])));
    BC.items = (d && d.items) || []; BC.hasMore = !!(d && d.hasMore && d.nextCursor); BC.cursors[BC.page + 1] = d && d.nextCursor; bcDraw(); };
  // Botón doble: «Cargar todas las clases» ⇄ «Ocultar todas las clases»
  const bcEye = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-3px;margin-right:6px"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  const bcEyeOff = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-3px;margin-right:6px"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 19c-7 0-11-7-11-7a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 7 11 7a18.5 18.5 0 0 1-2.16 3.19"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';
  const bcAllBtn = on => { const b = $('#bcall'); BC.all = on; b.innerHTML = on ? bcEyeOff + 'Ocultar todas las clases' : bcEye + 'Cargar todas las clases'; b.classList.toggle('bcoff', on); };
  const bcRun = async all => {
    const btn = $('#bcgo'), ab = $('#bcall'); btn.disabled = ab.disabled = true; $('#bcview').classList.add('hidden');
    try { await headers(true);
      const org = rfOrg(), codes = all ? [] : [...new Set($('#bccodes').value.split(/[\s,;]+/).map(s => s.trim()).filter(Boolean))]; let ids = [];
      if (codes.length) { msg($('#bcmsg'), 'Buscando escuelas…'); for (const c of codes) { const L = org === ORG ? await findSchools(c) : (((await apiGet(`/org/${org}/schools`, [['searchTerm', c]])) || {}).schools || []).filter(s => String(s.code ?? '').trim().toLowerCase() === c.toLowerCase()); ids.push(...L.map(s => s.schoolId)); }
        if (!ids.length) { btn.disabled = ab.disabled = false; return msg($('#bcmsg'), 'No se encontraron escuelas con esos códigos.', 'bad'); } }
      if (all) msg($('#bcmsg'), 'Cargando todas las clases de Kira…');
      BC.q = { org, term: all ? '' : $('#bcq').value.trim(), st: $('#bcst').value, ids: [...new Set(ids)] }; BC.size = 50; BC.page = 0; BC.cursors = [null]; BC.total = null; BC.full = null; BC.fullP = null; BC.fpage = 0;
      // Total como el «de 61,731» de Kira (misma consulta de conteo que usa la página Clases)
      try { const cp = [['archivedFilter', BC.q.st]]; if (BC.q.term) cp.push(['searchTerm', BC.q.term]); BC.q.ids.forEach(id => cp.push(['schoolIds[]', id]));
        const c = await apiGet(`/org/${org}/classes/count`, cp);
        const pickN = v => typeof v === 'number' ? v : typeof v === 'string' && /^\d+$/.test(v) ? +v : v && typeof v === 'object' ? (['count', 'total', 'totalCount', 'classesCount', 'totalClasses', 'value'].map(k => v[k]).find(z => typeof z === 'number') ?? Object.values(v).find(z => typeof z === 'number')) : undefined;
        const n = pickN(c); if (n != null && !isNaN(+n)) BC.total = +n; } catch (e) { BC.countErr = e.message; }
      msg($('#bcmsg'), 'Leyendo las fases…'); await bcFaseLoad();
      await bcLoad(); $('#bcview').classList.remove('hidden'); bcAllBtn(all);
      msg($('#bcmsg'), BC.total != null ? `${BC.total.toLocaleString()} ${all ? 'clases en total' : 'clases encontradas'} (de todas las escuelas en Kira). La tabla muestra de 50 en 50; «Exportar CSV» trae todas.` : `Listo. La tabla muestra de 50 en 50 (Kira no dio el total${BC.countErr ? ': ' + BC.countErr : ''}); «Exportar CSV» trae todas las páginas.`, 'ok');
      if (BC.fase && BC.fase.err) msg($('#bcmsg'), $('#bcmsg').textContent + ' · No se pudo leer la hoja de fases (' + BC.fase.err + '); la columna «Fases» queda vacía.', 'bad');
    } catch (e) { msg($('#bcmsg'), 'Error: ' + e.message, 'bad'); bcAllBtn(false); }
    btn.disabled = ab.disabled = false; };
  $('#bcgo').onclick = () => bcRun(false);
  $('#bcall').onclick = () => { if (BC.all) { $('#bcview').classList.add('hidden'); BC.items = []; BC.q = null; BC.full = null; BC.fullP = null; bcAllBtn(false); msg($('#bcmsg'), ''); return; } bcRun(true); };
  $('#bcq').addEventListener('keydown', e => { if (e.key === 'Enter') $('#bcgo').click(); });
  const bcFmode = () => bcFilt().some(Boolean) && BC.full;
  $('#bcprev').onclick = async () => { if (bcFmode()) { BC.fpage = Math.max(0, (BC.fpage || 0) - 1); return bcDraw(); } if (BC.page > 0) { BC.page--; await bcLoad(); } };
  $('#bcnext').onclick = async () => { if (bcFmode()) { BC.fpage = (BC.fpage || 0) + 1; return bcDraw(); } if (BC.hasMore) { BC.page++; await bcLoad(); } };
  let bcT = null; $$('.bcf input').forEach(i => i.oninput = () => { BC.fpage = 0; clearTimeout(bcT); bcT = setTimeout(bcDraw, 350); });
  $('#bcstop').onclick = () => { BC.stop = true; };
  $('#bcasg').onchange = () => { if (BC.q) bcDraw(); };
  // CSV de TODO el resultado, por LOTES en paralelo: la búsqueda se parte en grupos de escuelas (cada grupo con su propia
  // fila de páginas) y se piden pocos grupos a la vez. Mismas consultas que la página «Clases» de Kira, solo repartidas.
  const BCS = new Map(); // escuelas por organización (30 min)
  async function bcSchools(org) {
    const c = BCS.get(org); if (c && Date.now() - c.at < 30 * 60 * 1000) return c.list;
    const first = await apiGet(`/org/${org}/schools`, [['pageSize', '100'], ['page', '0']]); const total = +(first && first.totalSchools) || 0, pages = Math.max(1, Math.ceil(total / 100));
    const out = [...((first && first.schools) || [])]; let nx = 1;
    // Página por página, en orden (en paralelo Kira puede cambiar el orden entre páginas y se perdían escuelas)
    for (let pg = 1; pg < pages; pg++) { const d = await apiGet(`/org/${org}/schools`, [['pageSize', '100'], ['page', String(pg)]]); out.push(...((d && d.schools) || [])); msg($('#bcmsg'), `Preparando lotes: leyendo escuelas… ${Math.min(out.length, total)}/${total}`); }
    const seen = new Set(), list = out.filter(x => !seen.has(x.schoolId) && seen.add(x.schoolId)); BCS.set(org, { at: Date.now(), list }); return list;
  }
  // Todas las clases del resultado, por LOTES de escuelas en paralelo (máx. 6 lotes a la vez; 3 si Kira está lenta)
  async function bcFetchAll(q, label) {
    const byId = new Map(); let sch = q.ids.length ? q.ids.map(id => ({ schoolId: id, classesCount: 100 })) : await bcSchools(q.org);
    sch = sch.slice().sort((a, b) => (+b.classesCount || 0) - (+a.classesCount || 0));
    const lots = []; let cur = [], cn2 = 0;
    for (const x of sch) { const n = Math.max(1, +x.classesCount || 0); if (cur.length && (cn2 + n > 400 || cur.length >= 40)) { lots.push(cur); cur = []; cn2 = 0; } cur.push(x.schoolId); cn2 += n; }
    if (cur.length) lots.push(cur);
    const W = speed.slow ? 3 : 6; let k = 0, done = 0, pages = 0;
    const show = () => msg($('#bcmsg'), `${label}… ${done}/${lots.length} lotes · ${byId.size.toLocaleString()}${BC.total != null ? ' de ' + BC.total.toLocaleString() : ''} clases leídas`);
    const w = async () => { while (k < lots.length && !BC.stop) { const ids = lots[k++]; let c2 = null;
      for (let g = 0; g < 500 && !BC.stop; g++) { const d = await apiGet(`/org/${q.org}/classes/picker`, bcParams({ ...q, ids }, [['limit', '100']].concat(c2 ? [['cursor', c2]] : []))); pages++;
        for (const x of (d && d.items) || []) if (!byId.has(x.classId)) byId.set(x.classId, x);
        show(); if (!d || !d.hasMore || !d.nextCursor) break; c2 = d.nextCursor; }
      done++; show(); } };
    try { await Promise.all(Array.from({ length: Math.min(W, lots.length) }, w));
      // Completar faltantes (opcional): 4 recorridos EN PARALELO (fecha ↑, fecha ↓, nombre ↑, nombre ↓) hasta juntar el total de Kira.
      // Fecha ↑ y ↓ se encuentran a la mitad: al cubrir entre las dos todas las páginas, ya se revisó todo.
      if ($('#bccompl').checked && !q.ids.length && BC.total != null && byId.size < BC.total && !BC.stop) {
        const antes = byId.size, t0 = Date.now(), need = BC.total + 200, pr = $('#bcprog'); let pgs = 0, pgDate = 0, per = 100; // pgDate = clases recorridas por las búsquedas por fecha
        const draw = () => { const pct = Math.min(100, Math.max(byId.size / BC.total, pgDate / need) * 100), el = (Date.now() - t0) / 1000, rate = pgs / Math.max(el, 1), left = Math.max(0, need - pgDate) / per, eta = rate ? left / (rate / 2) : 0;
          pr.classList.remove('hidden'); pr.innerHTML = `<span class="bcspin"></span><b>Completando las clases que faltan…</b> Revisando ${pgs.toLocaleString()} páginas de 100 clases con 4 búsquedas a la vez.
            <div class="bar"><i style="width:${pct.toFixed(1)}%"></i></div>
            <span class="hint" style="margin:0">Clases: <b>${byId.size.toLocaleString()}</b> de ${BC.total.toLocaleString()} · <b style="color:#1f7a4d">${(byId.size - antes).toLocaleString()} recuperadas</b> · ${Math.floor(el / 60)}:${String(Math.floor(el % 60)).padStart(2, '0')} min${eta > 5 ? ` · faltan unos ${Math.ceil(eta / 60)} min` : ''}${speed.slow ? ' · Kira está lento' : ''} · puedes presionar «Detener»</span>`; };
        draw(); const tick = setInterval(draw, 1000);
        const stream = async (sf, sd, isDate) => { let c3 = null;
          while (!BC.stop && byId.size < BC.total && pgDate < need) {
            const ps = [['archivedFilter', q.st], ['sortField', sf], ['sortDirection', sd], ['limit', '100']]; if (q.term) ps.push(['searchTerm', q.term]); if (c3) ps.push(['cursor', c3]);
            const d = await apiGet(`/org/${q.org}/classes/picker`, ps); pages++; pgs++; const it = (d && d.items) || []; if (it.length) per = it.length; if (isDate) pgDate += it.length;
            for (const x of (d && d.items) || []) if (!byId.has(x.classId)) byId.set(x.classId, x);
            if (!d || !d.hasMore || !d.nextCursor) { if (isDate) pgDate = need; break; } c3 = d.nextCursor; } };
        try { await Promise.all([stream('CREATED_AT', 'DESC', true), stream('CREATED_AT', 'ASC', true), stream('NAME', 'ASC', false), stream('NAME', 'DESC', false)]); }
        finally { clearInterval(tick); pr.classList.add('hidden'); }
        BC.recup = byId.size - antes; } else BC.recup = 0;
    } catch (e) { e.partial = [...byId.values()]; throw e; }
    const all = [...byId.values()]; all.sort((a, b) => String(a.schoolCode || '').localeCompare(String(b.schoolCode || ''), 'es', { numeric: true }) || String(a.name || '').localeCompare(String(b.name || ''), 'es', { numeric: true }));
    return { all, lots: lots.length, stopped: BC.stop };
  }
  function bcEnsureFull() {
    if (BC.full || BC.fullP || !BC.q) return; const q = BC.q, MT = meter(); BC.stop = false; $('#bcstop').classList.remove('hidden');
    BC.fullP = bcFetchAll(q, 'Cargando todo el resultado para filtrar').then(r => { if (BC.q !== q) return; BC.full = r.all;
      msg($('#bcmsg'), `${r.stopped ? 'Detenido: filtrando sobre lo cargado, ' : 'Listo: filtros sobre todo el resultado, '}${r.all.length.toLocaleString()} clases` + MT(), r.stopped ? 'warn' : 'ok'); bcDraw(); })
      .catch(e => { if (e.partial && e.partial.length && BC.q === q) { BC.full = e.partial; bcDraw(); } msg($('#bcmsg'), 'Error al cargar todo el resultado: ' + e.message, 'bad'); })
      .finally(() => { BC.fullP = null; $('#bcstop').classList.add('hidden'); });
  }
  $('#bcdl').onclick = async () => {
    if (!BC.q) return; const f = bcFilt(), MT = meter(), nm = 'clases' + (BC.q.term ? '_' + BC.q.term.replace(/[^\w-]+/g, '_') : ''); BC.stop = false; $('#bcdl').disabled = true; $('#bcstop').classList.remove('hidden');
    const save = (all, extra) => { const out = all.filter(x => bcPass(x, f)); arSave([bcCols.map(c => c[0]).concat(['classId'])].concat(out.map(x => bcCols.map(c => c[1](x)).concat([x.classId]))), nm + (extra || '')); return out; };
    try { let all, lots = 0, stopped = false;
      if (BC.full) all = BC.full; else if (BC.fullP) { await BC.fullP; all = BC.full || []; } else { const r = await bcFetchAll(BC.q, 'Descargando por lotes'); all = r.all; lots = r.lots; stopped = r.stopped; }
      if ($('#bcasg').checked && !stopped) { const pre = all.filter(x => bcPass(x, f)); await bcAsgLoad(pre, 'Leyendo el contenido asignado'); if (BC.stop) stopped = true; }
      const out = save(all, stopped ? '_parcial' : '');
      msg($('#bcmsg'), `${stopped ? 'Detenido (CSV parcial): ' : ''}CSV con ${out.length.toLocaleString()} clases de ${new Set(out.map(x => x.schoolId || x.schoolCode)).size.toLocaleString()} escuelas` + (BC.total != null && !stopped && all.length !== BC.total ? ` · ojo: Kira decía ${BC.total.toLocaleString()} y se leyeron ${all.length.toLocaleString()}${$('#bccompl').checked ? '' : ' (marca «Completar faltantes» para buscar las que faltan; es muy lento)'}` : '') + (lots ? ` · ${lots} lotes` : '') + (BC.recup ? ` · se completaron ${BC.recup.toLocaleString()} clases que faltaban` : '') + MT(), stopped ? 'warn' : 'ok');
    } catch (e) { const out = e.partial && e.partial.length ? save(e.partial, '_parcial') : []; msg($('#bcmsg'), 'Error al descargar: ' + e.message + (out.length ? ' (se guardó lo leído hasta ahora)' : ''), 'bad'); }
    $('#bcdl').disabled = false; $('#bcstop').classList.add('hidden'); };
  // ---------- Simulación de asignación (integra el «Simulador de asignación» 1.11) ----------
  // En «Pegar códigos», si las líneas vienen como «código-ClassName-sufijo» (ej. 10050-2 - - A Matutino Regular Ciencias-F1)
  // se revisa qué curso le toca a cada clase (lecturas) y, tras confirmar, se asigna con el mismo POST que «Asignar».
  const SIM = { results: [], groups: new Map(), cat: null };
  function simParts(name) {
    const t = String(name || '').trim().split(/\s+/);
    if (t.length < 5) return { grado: '', track: '-', subtrack: '-', seccion: '', turno: '', tipo: '', asig: '' };
    // Si la asignatura tiene varias palabras (ej. «Desarrollo del Pensamiento») se ubica por el turno
    const ti = t.findIndex((w, i) => i >= 2 && /^(matutino|vespertino|nocturno|diurno|sabatino|dominical|completo|integral)$/i.test(norm(w)));
    if (ti >= 2 && ti + 2 < t.length && ti + 2 !== t.length - 1) { const m2 = t.slice(1, ti - 1); return { grado: t[0], track: m2[0] || '-', subtrack: m2.slice(1).join(' ') || '-', seccion: t[ti - 1], turno: t[ti], tipo: t[ti + 1], asig: t.slice(ti + 2).join(' ') }; }
    const mid = t.slice(1, -4);
    return { grado: t[0], track: mid[0] || '-', subtrack: mid.slice(1).join(' ') || '-', seccion: t[t.length - 4], turno: t[t.length - 3], tipo: t[t.length - 2], asig: t[t.length - 1] };
  }
  const simSubjKey = a => { const x = norm(a); return /pensamiento|^ddp/.test(x) ? 'Pensamiento' : /^leng|lengua|lectura/.test(x) ? 'Lenguaje' : /^mat(e|es)?\b|matem/.test(x) ? 'Matemáticas' : /^cien|cienc/.test(x) ? 'Ciencias' : /social/.test(x) ? 'Estudios Sociales' : a; };
  const simSubjRe = { 'Pensamiento': /pensamiento/, 'Lenguaje': /lengua|lectura/, 'Matemáticas': /matem/, 'Ciencias': /cienc/, 'Estudios Sociales': /social/ };
  const simKeyOf = p => [norm(p.grado).replace(/\D/g, ''), norm(p.track).replace(/^-$/, ''), norm(p.seccion), norm(p.turno), simSubjKey(p.asig), norm(p.tipo)].join('|');
  // Lee la línea de cualquier forma: separadores (espacios, guiones, _ , ; | tab), mayúsculas, tildes, «9°», sufijo «-F2», « F2», «(F2)», «Fase 2»
  const SIM_TURNOS = /^(matutino|vespertino|nocturno|diurno|sabatino|dominical|completo|integral)$/;
  const simParseLine = l => {
    const raw = String(l || '').trim(); let m = raw.replace(/[–—]/g, '-').match(/^(\d{4,6})\s*[-_,;|:\/.\t\s]\s*(.+)$/); if (!m) return null;
    let rest = m[2].trim().replace(/[–—]/g, '-'), suf = '';
    const f = rest.match(/[\s\-_,;|(]+\(?\s*(?:(?:f|fase)\s*-?\s*([1-3])|(mg|multigrado))\s*\)?\s*$/i);
    if (f) { suf = f[1] ? 'F' + f[1] : 'MG'; rest = rest.slice(0, f.index); }
    else { const g = rest.match(/\s*-\s*([A-Za-z]{1,3}\d{1,3})\s*$/); if (g) { suf = g[1].toUpperCase(); rest = rest.slice(0, g.index); } }
    // Sin turno reconocible solo se acepta el formato clásico «código-ClassName» (así una lista de códigos o «código nombre de escuela» no se toma como clase)
    if (!/[a-z]/i.test(rest) || (!simHasTurno(rest) && !/^\d{4,6}\s*-/.test(raw.replace(/[–—]/g, '-')))) return null;
    const cls = simCanon(rest); return cls ? { raw, code: m[1], cls, suf } : null;
  };
  const simHasTurno = r => String(r).split(/[\s\-_,;|\t]+/).some((w, k) => k >= 2 && SIM_TURNOS.test(norm(w)));
  // Reconstruye el ClassName como está en Kira: «grado track subtrack sección turno tipo asignatura» (vacíos = «-»)
  function simCanon(rest) {
    const T = String(rest || '').split(/[\s\-_,;|\t]+/).filter(Boolean), ti = T.findIndex((w, k) => k >= 2 && SIM_TURNOS.test(norm(w)));
    if (ti < 2 || ti + 1 >= T.length) return String(rest || '').replace(/\s+/g, ' ').trim();
    const grado = T[0].replace(/[°º]|(?<=\d)(ro|do|ero|to|mo|vo|no|er)$/i, ''), mid = T.slice(1, ti - 1), sec = T[ti - 1];
    const cap = w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    const tipo = T[ti + 1], asig = T.slice(ti + 2).join(' ');
    return [grado, mid[0] || '-', mid.slice(1).join(' ') || '-', sec.toUpperCase(), cap(T[ti]), /^(regular|clase|refuerzo)$/i.test(tipo) ? cap(tipo) : tipo, asig].filter(x => x !== '').join(' ');
  }
  const simSufRe = suf => { const n = suf.replace(/\D/g, ''); return new RegExp('\\b(' + suf.toLowerCase() + '|fase\\s*' + n + '|f\\s*' + n + ')\\b'); };
  // Elige un curso que cumpla «re»: primero los del grado de la clase; si no hay, los sin grado; el sufijo y «QA» desempatan
  function simChooseOne(cat, re, g, suf, preferQA) {
    const T = cat.map(x => ({ x, t: norm(x.title) })).filter(o => re.test(o.t) && !/refuerzo|remedia|dominio/.test(o.t));
    let c = T.filter(o => new RegExp('grado\\s*' + g + '(?!\\d)').test(o.t));
    if (!c.length) c = T.filter(o => !/grado\s*\d/.test(o.t));
    if (suf && c.length > 1) { const f = c.filter(o => simSufRe(suf).test(o.t)); if (f.length) c = f; }
    if (preferQA && c.length > 1) { const f = c.filter(o => /^qa\b/.test(o.t)); if (f.length) c = f; }
    return { course: c.length === 1 ? c[0].x : null, cands: c.map(o => o.x) };
  }
  // Remediación / Pensamiento crítico: cursos por bloque de grados (ej. «10-11»): gana el bloque que incluye el grado
  function simChooseBlock(cat, subjRe, g, suf, base = t => /^qa\b/.test(t) && /remedia/.test(t)) {
    const n = +g, inBlock = t => { for (const m of t.matchAll(/(\d{1,2})\s*(?:-|–|a|al)\s*(\d{1,2})(?!\d)/g)) if (n >= +m[1] && n <= +m[2]) return true; return new RegExp('grado\\s*' + g + '(?!\\d)').test(t); };
    let c = cat.map(x => ({ x, t: norm(x.title) })).filter(o => base(o.t) && subjRe.test(o.t) && !/dominio/.test(o.t) && inBlock(o.t));
    if (suf && c.length > 1) { const f = c.filter(o => simSufRe(suf).test(o.t)); if (f.length) c = f; }
    return { course: c.length === 1 ? c[0].x : null, cands: c.map(o => o.x) };
  }
  function simPickCourse(cat, p, suf) {
    const subj = simSubjKey(p.asig), re = simSubjRe[subj], g = String(p.grado).replace(/\D/g, ''), tipo = norm(p.tipo);
    if (!re || !g) return { course: null, cands: [] };
    const wantRef = /refuerzo/.test(tipo), wantRem = /remedia/.test(tipo);
    let c = cat.filter(x => { const t = norm(x.title); return re.test(t) && new RegExp('grado\\s*' + g + '(?!\\d)').test(t) && /refuerzo/.test(t) === wantRef && /remedia/.test(t) === wantRem && !/dominio/.test(t) && !/^qa\b/.test(t); });
    if (suf && c.length > 1) { const f = c.filter(x => simSufRe(suf).test(norm(x.title))); if (f.length) c = f; }
    const exact = c.filter(x => norm(x.title) === norm(`${subj} Grado ${g}`));
    return { course: exact[0] || (c.length === 1 ? c[0] : null), cands: c };
  }
  // ===== Reglas oficiales 2027 (documento «Asignación de cursos por fase y grado · Kira 2027») =====
  // F1 y Multigrado (MG): de 3.º a 11.º solo Remediación (sin L/M ni Refuerzo); Ciencias se archiva; sin Desarrollo del Pensamiento.
  // 2.º: L/M y Refuerzo en todas las fases. Ciencias: 2.º IA · 3.º–9.º Ciencias + IA · 10.º–11.º IA + Química + Física + Biología.
  // Desarrollo del Pensamiento 6.º–9.º: contexto lector y contexto matemático. Remediación por bloque 3-5 / 6-9 / 10-11 (MG sin 10-11; MG = V2).
  // El curso se elige por la fase de la escuela (sufijo F1/F2/F3/MG en el nombre). Si no existe en Kira: «Aún no disponible».
  // Fase normalizada: F1, F2, F3 o MG (Multigrado: «MG», «Multigrado», «Fase MG», «M.G.»)
  const simFz = v => { const t = String(v || '').toUpperCase().replace(/[\s.]+/g, '').replace(/^FASE/, ''); return /^(MG|MULTIGRADO)$/.test(t) ? 'MG' : t.replace(/^F?([1-3])$/, 'F$1'); };
  function simDocPick(cat, test, g, fase, block) {
    const n = +g, F = simFz(fase).toLowerCase();
    const inBlock = t => { for (const m of t.matchAll(/(\d{1,2})\s*(?:-|–|a|al)\s*(\d{1,2})(?!\d)/g)) if (n >= +m[1] && n <= +m[2]) return true; return false; };
    const byGrade = t => new RegExp('grado\\s*' + g + '(?!\\d)').test(t) || inBlock(t);
    let c = simCatN(cat).filter(o => test(o.t) && !/dominio|unidad|clase\s*\d+\s*de\s*\d+/.test(o.t) && (block ? inBlock(o.t) || byGrade(o.t) : byGrade(o.t)));
    const tag = /\b(f[123]|mg)\b/;
    if (F) { const f = c.filter(o => new RegExp('\\b' + F + '\\b').test(o.t)); c = f.length ? f : c.filter(o => !tag.test(o.t)); }
    if (c.length > 1 && c.some(o => /\bv[12]\b/.test(o.t))) { const v = F === 'mg' ? 'v2' : 'v1', f = c.filter(o => new RegExp('\\b' + v + '\\b').test(o.t)); c = f.length ? f : c.filter(o => !/\bv[12]\b/.test(o.t)); }
    if (c.length > 1) { const f = c.filter(o => !/^qa\b/.test(o.t)); if (f.length) c = f; }
    return { course: c.length === 1 ? c[0].x : null, cands: c.map(o => o.x), nd: !c.length };
  }
  // Velocidad: el catálogo se normaliza una sola vez y el curso se calcula una vez por combinación (grado, tipo, materia, fase)
  const SIM_CATN = new WeakMap(), SIM_PICKM = new WeakMap();
  const simCatN = cat => { let v = SIM_CATN.get(cat); if (!v) { v = cat.map(x => ({ x, t: x._t || norm(x.title) })); SIM_CATN.set(cat, v); } return v; };
  // Lista OFICIAL de cursos 2027: el revisor solo asigna estos nombres; lo que no esté en la lista o no exista en Kira → «Aún no disponible»
  // Cursos de Fase 3 (L/M y Refuerzo 3.º–11.º) que ya existen en Kira
  // (Ya no se usan: el bachillerato de F1 y MG recibe el contenido de F2)
  const SIM_F1BACH = ["Lenguaje Grado 10 F1", "Lenguaje Grado 11 F1", "Matemáticas Grado 10 F1", "Matemáticas Grado 11 F1", "Refuerzo Lenguaje Grado 10 F1", "Refuerzo Lenguaje Grado 11 F1", "Refuerzo Matemáticas Grado 10 F1", "Refuerzo Matemáticas Grado 11 F1"];
  const SIM_F3 = ["Matemáticas Grado 3 F3", "Refuerzo Lenguaje Grado 3 F3", "Matemáticas Grado 4 F3", "Refuerzo Matemáticas Grado 4 F3", "Lenguaje Grado 5 F3", "Matemáticas Grado 5 F3", "Refuerzo Lenguaje Grado 5 F3", "Refuerzo Matemáticas Grado 5 F3", "Lenguaje Grado 6 F3", "Matemáticas Grado 6 F3", "Refuerzo Lenguaje Grado 6 F3", "Lenguaje Grado 7 F3", "Matemáticas Grado 7 F3", "Refuerzo Lenguaje Grado 7 F3", "Lenguaje Grado 8 F3", "Matemáticas Grado 8 F3", "Refuerzo Lenguaje Grado 8 F3", "Refuerzo Matemáticas Grado 8 F3", "Lenguaje Grado 9 F3", "Matemáticas Grado 9 F3", "Lenguaje Grado 10 F3", "Refuerzo Lenguaje Grado 10 F3", "Lenguaje Grado 11 F3", "Matemáticas Grado 11 F3", "Lenguaje Grado 3 F3", "Lenguaje Grado 4 F3", "Matemáticas Grado 10 F3", "Refuerzo Lenguaje Grado 4 F3", "Refuerzo Lenguaje Grado 9 F3", "Refuerzo Lenguaje Grado 11 F3", "Refuerzo Matemáticas Grado 3 F3", "Refuerzo Matemáticas Grado 6 F3", "Refuerzo Matemáticas Grado 7 F3", "Refuerzo Matemáticas Grado 9 F3", "Refuerzo Matemáticas Grado 10 F3", "Refuerzo Matemáticas Grado 11 F3"];
  // Multigrado (2.º a 9.º): cursos «… MG» (V2). Bachillerato de MG usa los de F2
  const SIM_MG = ["Lenguaje Grado 2 MG", "Matemáticas Grado 2 MG", "Refuerzo Lenguaje Grado 2 MG", "Refuerzo Matemáticas Grado 2 MG", "Remediación Lectura Grados 3-5 MG", "Remediación Lectura Grados 6-9 MG", "Remediación Matemáticas Grados 3-5 MG", "Remediación Matemáticas Grados 6-9 MG"];
  // IA (Ciencias y tecnología) por bloque de grados
  const SIM_IA = ["Ciencias y tecnología - IA 2-3 F2 y F3", "Ciencias y tecnología - IA 4-6 F2 y F3", "Ciencias y tecnología - IA 7-9 F2 y F3", "Ciencias y tecnología - IA 10-11 F2 y F3"];
  const SIM_OFICIAL = [...SIM_IA, ...SIM_MG, ...SIM_F3, "Ciencias Grado 2 F2, F3", "Lenguaje Grado 2 F1, F2, F3", "Matemáticas Grado 2 F1, F2, F3", "Refuerzo Lenguaje Grado 2 F1, F2, F3", "Refuerzo Matemáticas Grado 2 F1, F2, F3", "Desarrollo del Pensamiento - Contexto lector Grados 6-7 F2 y F3", "Desarrollo del Pensamiento - Contexto matemático Grados 6-7 F2 y F3", "Desarrollo del Pensamiento - Contexto lector Grados 8-9 F2 y F3", "Desarrollo del Pensamiento - Contexto matemático Grados 8-9 F2 y F3", "Remediación Lectura Grados 3-5 F1, F2 y F3", "Remediación Lectura Grados 6-9 F1, F2 y F3", "Remediación Lectura Grados 10-11 F1, F2 y F3", "Remediación Matemáticas Grados 3-5 F1, F2 y F3", "Remediación Matemáticas Grados 6-9 F1, F2 y F3", "Remediación Matemáticas Grados 10-11 F1, F2 y F3", "Lenguaje Grado 3 F2", "Matemáticas Grado 3 F2", "Refuerzo Lenguaje Grado 3 F2", "Refuerzo Matemáticas Grado 3 F2", "Lenguaje Grado 4 F2", "Matemáticas Grado 4 F2", "Refuerzo Lenguaje Grado 4 F2", "Refuerzo Matemáticas Grado 4 F2", "Lenguaje Grado 5 F2", "Matemáticas Grado 5 F2", "Refuerzo Lenguaje Grado 5 F2", "Refuerzo Matemáticas Grado 5 F2", "Lenguaje Grado 6 F2", "Matemáticas Grado 6 F2", "Refuerzo Lenguaje Grado 6 F2", "Refuerzo Matemáticas Grado 6 F2", "Lenguaje Grado 7 F2", "Matemáticas Grado 7 F2", "Refuerzo Lenguaje Grado 7 F2", "Refuerzo Matemáticas Grado 7 F2", "Lenguaje Grado 8 F2", "Matemáticas Grado 8 F2", "Refuerzo Lenguaje Grado 8 F2", "Refuerzo Matemáticas Grado 8 F2", "Lenguaje Grado 9 F2", "Matemáticas Grado 9 F2", "Refuerzo Lenguaje Grado 9 F2", "Refuerzo Matemáticas Grado 9 F2", "Lenguaje Grado 10 F2", "Matemáticas Grado 10 F2", "Refuerzo Lenguaje Grado 10 F2", "Refuerzo Matemáticas Grado 10 F2", "Lenguaje Grado 11 F2", "Matemáticas Grado 11 F2", "Refuerzo Lenguaje Grado 11 F2", "Refuerzo Matemáticas Grado 11 F2", "Ciencias Grado 3 F2, F3", "Ciencias Grado 4 F2, F3", "Ciencias Grado 5 F2, F3", "Ciencias Grado 6 F2, F3", "Ciencias Grado 7 F2, F3", "Ciencias Grado 8 F2, F3", "Ciencias Grado 9 F2, F3", "Química Grado 10 F2, F3", "Física Grado 10 F2, F3", "Biología Grado 10 F2, F3", "Química Grado 11 F2, F3", "Física Grado 11 F2, F3", "Biología Grado 11 F2, F3"];
  const simNk = t => norm(t).replace(/[–—]/g, '-'); // compara nombres sin importar el tipo de guion
  const SIM_OFN = new Set(SIM_OFICIAL.map(t => simNk(t)));
  const SIM_OFCAT = new WeakMap();
  // Respaldo temporal: si el nombre oficial todavía no existe en Kira, se usa este curso (con las mismas reglas que el oficial)
  const SIM_RESPALDO = { 'Lenguaje Grado 3 F2': 'Lenguaje Grado 3', 'Matemáticas Grado 4 F2': 'Matemáticas Grado 4', 'Lenguaje Grado 5 F2': 'Lenguaje Grado 5', 'Matemáticas Grado 5 F2': 'Matemáticas Grado 5', 'Refuerzo Lenguaje Grado 5 F2': 'Refuerzo Lenguaje Grado 5', 'Refuerzo Matemáticas Grado 7 F2': 'Refuerzo Matemáticas Grado 7', 'Lenguaje Grado 8 F2': 'Lenguaje Grado 8', 'Matemáticas Grado 3 F2': 'Matemáticas Grado 3', 'Refuerzo Matemáticas Grado 3 F2': 'Refuerzo Matemáticas Grado 3', 'Refuerzo Matemáticas Grado 4 F2': 'Refuerzo Matemáticas Grado 4', 'Refuerzo Matemáticas Grado 5 F2': 'Refuerzo Matemáticas Grado 5', 'Matemáticas Grado 10 F2': 'Matemáticas Grado 10', 'Lenguaje Grado 11 F2': 'Lenguaje Grado 11', 'Refuerzo Lenguaje Grado 11 F2': 'Refuerzo Lenguaje Grado 11' };
  // Respaldo automático: el mismo nombre SIN la fase al final (ej. «Matemáticas Grado 6 F2» → «Matemáticas Grado 6»)
  const simSinFase = t => String(t).replace(/\s+F[123](?:\s*(?:,|y)\s*F[123])*\s*$/i, '').trim();
  const simRespaldoDe = of => SIM_F1BACH.includes(of) || /\bMG$/.test(of) ? '' : SIM_RESPALDO[of] || (simSinFase(of) !== of ? simSinFase(of) : '');
  const simOficialCat = cat => { let v = SIM_OFCAT.get(cat); if (!v) { v = cat.filter(x => SIM_OFN.has(simNk(x.title)));
      const have = new Set(v.map(x => simNk(x.title)));
      for (const of of SIM_OFICIAL) { const rs = simRespaldoDe(of); if (!rs || have.has(simNk(of))) continue; const r = cat.find(x => simNk(x.title) === simNk(rs)); if (r) v.push({ ...r, _t: simNk(of), aliasOf: of }); } // se busca como el oficial (F2) pero se asigna el de respaldo
      SIM_OFCAT.set(cat, v); } return v; };
  const simOficialFaltan = cat => { const have = new Set(cat.map(x => simNk(x.title))); return SIM_OFICIAL.filter(t => !have.has(simNk(t))); };
  function simPickCourses(catAll, p, suf, fase) {
    const cat = simOficialCat(catAll);
    let M = SIM_PICKM.get(cat); if (!M) { M = new Map(); SIM_PICKM.set(cat, M); }
    const key = [p.grado, p.tipo, p.asig, suf, fase].map(v => norm(v)).join('|');
    if (!M.has(key)) M.set(key, simPickCourses0(cat, p, suf, fase));
    return M.get(key);
  }
  function simPickCourses0(cat, p, suf, fase) {
    const g = String(p.grado).replace(/\D/g, ''), n = +g, tipo = norm(p.tipo), sk = simSubjKey(p.asig), F = simFz(fase || suf), low = F === 'F1' || F === 'MG';
    const NA = why => [{ label: '', course: null, cands: [], na: why }];
    const LM = /lengua|lectura/, MT = /matem/, subjRe = sk === 'Lenguaje' ? LM : sk === 'Matemáticas' ? MT : null;
    const pick = (label, test, block) => ({ label, ...(g ? simDocPick(cat, test, g, F, block) : { course: null, cands: [], nd: true }) });
    const lowTxt = F === 'MG' ? 'Multigrado' : 'Fase 1';
    // Sin fase conocida no se puede aplicar la regla 2027: no se asigna nada (la escuela no está en la hoja y la línea no trae -F1/-F2/-F3/-MG)
    // Bachillerato (10.º y 11.º) de Fase 1 y de Multigrado: recibe el contenido de F2 en todas las modalidades y materias
    if ((F === 'F1' || F === 'MG') && n >= 10) return simPickCourses0(cat, p, suf, 'F2');
    // Multigrado (2.º a 9.º): 2.º lleva L/M y Refuerzo «… Grado 2 MG»; de 3.º a 9.º solo Remediación «… MG» (V2); lo demás no se asigna
    if (!/^(F[123]|MG)$/.test(F)) return NA('No se sabe la fase del CE (no está en la hoja de fases y la línea no trae -F1, -F2, -F3 o -MG)');
    // Refuerzo y Remediación solo existen para Lenguaje y Matemáticas
    if (/refuerzo|remedia/.test(tipo) && !subjRe) return NA(`${/refuerzo/.test(tipo) ? 'Refuerzo' : 'Remediación'} solo existe para Lenguaje y Matemáticas (no para ${sk === 'Pensamiento' ? 'Desarrollo del Pensamiento' : sk || p.asig})`);
    if (sk === 'Pensamiento') {
      if (low) return NA(`${lowTxt} no lleva Desarrollo del Pensamiento`);
      if (g && (n < 6 || n > 9)) return NA('Desarrollo del Pensamiento es solo de 6.º a 9.º');
      return [['Contexto lector', /lector/], ['Contexto matemático', /matematic/]].map(([label, re]) => pick(label, t => /desarrollo\s*del\s*pensamiento/.test(t) && re.test(t) && !/remedia|refuerzo/.test(t), true));
    }
    if (/remedia/.test(tipo)) {
      if (g && n < 3) return NA('Remediación es de 3.º a 11.º');
      if (!subjRe) return [{ label: '', course: null, cands: [], nd: true }];
      return [pick('', t => /remedia/.test(t) && subjRe.test(t), true)];
    }
    if (sk === 'Ciencias' && g) {
      const ia = ['IA', t => /\bia\b|inteligencia\s*artificial/.test(t) && !/remedia|refuerzo/.test(t)];
      const cie = ['Ciencias', t => /\bciencia/.test(t) && !/quimic|fisic|biolog|remedia|refuerzo|\bia\b|inteligencia/.test(t)];
      const sci = [['Química', t => /quimic/.test(t) && !/remedia|refuerzo/.test(t)], ['Física', t => /fisic/.test(t) && !/remedia|refuerzo/.test(t)], ['Biología', t => /biolog/.test(t) && !/remedia|refuerzo/.test(t)]];
      // Trimestre 1 2027: 2.º grado ya no lleva Ciencias ni IA. Fase 1 bachillerato (10.º y 11.º) SÍ lleva IA, Química, Física y Biología
      // 2.º grado: «Ciencias Grado 2 F2, F3» + «IA 2-3 F2 y F3» en F2 y F3; F1 se archiva y MG queda aún no disponible
      // Fase 1 no lleva Ciencias de 2.º a 9.º: en esta vista solo se informa «No se asigna» (archivar queda en la pestaña «Archivar clases»)
      if (F === 'F1' && n <= 9) return NA('Fase 1 no lleva Ciencias de 2.º a 9.º');
      if (F === 'MG' && n <= 9) return NA('Multigrado no lleva Ciencias de 2.º a 9.º');
      if (n <= 2) return [cie, ia].map(([label, test]) => pick(label, test)); // 2.º en F2 y F3: Ciencias Grado 2 + IA 2-3
      const L = n <= 9 ? [cie, ia] : [ia, ...sci];
      return L.map(([label, test]) => pick(label, test));
    }
    if (subjRe && /refuerzo/.test(tipo)) {
      if (low && n >= 3 && !(F === 'F1' && n >= 10)) return NA(`En ${lowTxt} no se asigna Refuerzo de 3.º a 9.º`);
      return [pick('', t => /refuerzo/.test(t) && subjRe.test(t) && !/remedia|pensamiento/.test(t))];
    }
    if (subjRe) {
      if (low && n >= 3 && !(F === 'F1' && n >= 10)) return NA(`En ${lowTxt}, de 3.º a 9.º solo se asigna Remediación (no lleva ${sk})`);
      return [pick('', t => subjRe.test(t) && !/refuerzo|remedia|pensamiento|desarrollo/.test(t) && !/^qa\b/.test(t))];
    }
    return [{ label: '', ...simPickCourse(cat, p, suf) }];
  }
  // Índice por lista de clases (nombre normalizado y clave grado|track|sección|turno|materia|tipo), se arma una sola vez por lista
  const SIM_IDX = new WeakMap();
  const simPartsC = c => c.__sp || (c.__sp = simParts(c.name));
  // Clave completa: además del track, el subtrack (bachillerato: «11 TÉCNICO VOCACIONAL CONTADOR A» ≠ «… SOFTWARE A»)
  const simSubT = p => norm(p.subtrack).replace(/^-$/, '');
  const simKeyFull = p => simKeyOf(p) + '|' + simSubT(p);
  const simIdx = cls => { let I = SIM_IDX.get(cls); if (!I) { I = { name: new Map(), key: new Map(), full: new Map() };
      for (const c of cls) { const n = norm(c.name), q = simPartsC(c); if (!I.name.has(n)) I.name.set(n, c);
        for (const [M, k] of [[I.key, simKeyOf(q)], [I.full, simKeyFull(q)]]) { if (!M.has(k)) M.set(k, []); M.get(k).push(c); } }
      SIM_IDX.set(cls, I); } return I; };
  // 1) mismo nombre · 2) misma clave con subtrack (empata «Ciencia»/«Ciencias», «Matemática»/«Matemáticas») · 3) clave sin subtrack si es única
  // · 4) si hay varias, la que más se parece en el subtrack (palabras en común)
  const simMatch = (cls, x) => { const I = simIdx(cls), byName = I.name.get(norm(x.cls)); if (byName) return byName;
    const p = x.p || simParts(x.cls), f = I.full.get(simKeyFull(p)) || []; if (f.length === 1) return f[0];
    const m = I.key.get(simKeyOf(p)) || []; if (m.length === 1) return m[0]; if (m.length < 2) return null;
    const W = new Set(simSubT(p).split(/\s+/).filter(w => w.length > 2)); if (!W.size) return null;
    const sc = m.map(c => ({ c, n: simSubT(simPartsC(c)).split(/\s+/).filter(w => W.has(w)).length })).sort((a, b) => b.n - a.n);
    return sc[0].n > 0 && sc[0].n > sc[1].n ? sc[0].c : null; };
  // Qué escuela usar si el código está repetido: 1) la organización elegida arriba, 2) «Solo con código», 3) donde existe el ClassName, 4) la que solo tiene Regular
  function simAuto(per) {
    if (per.length === 1) return '0';
    let idx = per.map((o, i) => i);
    if (ORGPREF.org) { const f = idx.filter(i => per[i].org === ORGPREF.org); if (f.length) idx = f; }
    if (ORGPREF.soloCodigo) { const f = idx.filter(i => realCode(per[i].s)); if (f.length) idx = f; }
    if (idx.length > 1) { const best = Math.max(...idx.map(i => per[i].hits)); idx = idx.filter(i => per[i].hits === best); }
    if (idx.length > 1) { const f = idx.filter(i => per[i].onlyReg); if (f.length) idx = f; }
    return idx.length === 1 ? String(idx[0]) : 'all';
  }
  async function simEval(g) {
    const use = g.choice === 'all' ? g.per : [g.per[+g.choice]], cls = use.flatMap(o => o.cls);
    // Si la clase no está en la copia elegida, se busca en las demás copias del mismo código (respetando la organización de arriba)
    const pref = ORGPREF.org && g.per.some(o => o.org === ORGPREF.org) ? g.per.filter(o => o.org === ORGPREF.org) : g.per, allCls = pref.flatMap(o => o.cls);
    for (const x of g.R) { x.p = simParts(x.cls); x.kc = simMatch(cls, x) || simMatch(allCls, x); const where = x.kc ? g.per.filter(o => o.cls.includes(x.kc)) : use;
      x.school = [...new Set(where.map(o => o.s.name))].join(' / '); x.org = [...new Set(where.map(o => o.org).filter(Boolean))].join(' / '); }
    // Respaldo: si no se encontró en las copias, se busca por nombre en todo Kira (como el buscador de la página Clases),
    // filtrando por el código de la escuela; así aparece aunque esté en una copia o región que no salió al buscar la escuela
    // Clases ARCHIVADAS de las copias (una sola lectura por código): si la clase está ahí, se avisa que está archivada
    if (g.R.some(x => !x.kc) && !g.arch) { g.arch = []; for (const o of g.per) { let cur = null; for (let i = 0; i < 20; i++) { const d = await apiGet(`/org/${ORG}/classes/picker`, [['schoolIds[]', o.s.schoolId], ['archivedFilter', 'ARCHIVED'], ['limit', '100']].concat(cur ? [['cursor', cur]] : [])); g.arch.push(...((d && d.items) || [])); if (!d || !d.hasMore || !d.nextCursor) break; cur = d.nextCursor; } } }
    for (const x of g.R) { if (x.kc) continue; x.hint = '';
      if (g.arch && simMatch(g.arch, x)) { x.archivedOnly = true; x.hint = 'La clase existe pero está ARCHIVADA en Kira'; continue; }
      { const all = g.per.flatMap(o => o.cls), pk = simParts(x.cls), gk = norm(pk.grado).replace(/\D/g, ''), sk = simSubjKey(pk.asig);
        const par = all.filter(c => { const q = simPartsC(c); return norm(q.grado).replace(/\D/g, '') === gk && simSubjKey(q.asig) === sk; }).map(c => c.name);
        if (par.length) { x.hint = 'En Kira hay: ' + [...new Set(par)].join(' | '); continue; } // nombre distinto: no hace falta buscar en todo Kira
        const sub = all.filter(c => simSubjKey(simPartsC(c).asig) === sk);
        if (sub.length) { x.hint = `En Kira esta escuela no tiene ${sk} de ${gk}°; sí tiene de: ` + [...new Set(sub.map(c => simPartsC(c).grado + '°'))].sort((a, b) => parseInt(a) - parseInt(b)).join(', '); continue; }
        // La escuela no tiene ninguna clase de esa materia: se busca en todo Kira, UNA sola vez por código y materia
        g.gs ||= new Set(); if (g.gs.has(sk)) { x.hint = `En Kira esta escuela no tiene clases activas de ${sk}`; continue; } g.gs.add(sk); }
      try { const d = await apiGet(`/org/${ORG}/classes/picker`, [['searchTerm', x.cls], ['archivedFilter', 'ALL'], ['limit', '100']]);
        const same = ((d && d.items) || []).filter(c => norm(c.name) === norm(x.cls) && (String(c.schoolCode || '').trim() === g.code || new RegExp('(^|\\D)' + g.code + '(\\D|$)').test(c.schoolName || '')));
        const act = same.find(c => !c.archived);
        if (act) { x.kc = act; x.school = act.schoolName || x.school; x.org = act.parentOrgName || act.orgName || x.org; }
        else if (same.length) { x.archivedOnly = true; x.hint = 'La clase existe pero está ARCHIVADA en Kira'; }
      } catch (e) {}
      if (!x.kc && !x.hint) { // Pista: clases de la escuela con el mismo grado y materia (para ver cómo están escritas en Kira)
        const all = g.per.flatMap(o => o.cls), pk = simParts(x.cls), gk = norm(pk.grado).replace(/\D/g, ''), sk = simSubjKey(pk.asig);
        const par = all.filter(c => { const q = simPartsC(c); return norm(q.grado).replace(/\D/g, '') === gk && simSubjKey(q.asig) === sk; }).map(c => c.name);
        x.hint = par.length ? 'En Kira hay: ' + [...new Set(par)].join(' | ') : `En Kira esta escuela no tiene clases activas de ${sk} de ${gk}° (${all.length} clases leídas en ${g.per.length} copia(s))`; } }
    const ids = [...new Set(g.R.filter(x => x.kc && (x.kc.assignmentsCount ?? 0) > 0).map(x => x.kc.classId))];
    const asg = ids.length ? await getAssigned(ids) : {};
    for (const x of g.R) { x.items = x.kc ? (asg[x.kc.classId] || []) : [];
      if (x.fasemal) { x.st = 'fasemal'; continue; }
      if (x.f1sci) { x.st = x.kc ? 'f1archivar' : x.archivedOnly ? 'f1ok' : 'f1nada'; continue; }
      if (x.na) { x.st = 'noaplica'; continue; }
      if (!x.course) { x.st = x.cands.length > 1 ? 'varios' : 'nodisp'; continue; }
      const n = x.items.filter(it => it.rid === x.course.id || norm(it.title) === norm(x.course.title)).length;
      x.st = n >= 2 ? 'dup' : n === 1 ? 'tiene' : x.kc ? 'asignar' : x.archivedOnly ? 'archivada' : 'simulada'; }
  }
  const SIMST = { fasemal: ['Escribiste mal la clase: la fase no coincide con la hoja', 'p-bad'], noaplica: ['No se asigna (regla 2027)', 'p-gray'], nodisp: ['Aún no disponible en Kira', 'p-info'], f1archivar: ['Fase 1 / Multigrado no lleva Ciencias: se recomienda ARCHIVAR', 'p-bad'], f1ok: ['Fase 1 / Multigrado: ya está archivada (correcto)', 'p-gray'], f1nada: ['Fase 1 / Multigrado: no lleva Ciencias', 'p-gray'], f1archivada: ['Archivada ahora (Fase 1)', 'p-ok'], asignar: ['Por asignar', 'p-warn'], asignado: ['Asignado en Kira', 'p-ok'], fallo: ['Error al asignar', 'p-bad'], simulada: ['Clase no encontrada en Kira: no se puede asignar', 'p-info'], archivada: ['Clase archivada en Kira: no se asigna', 'p-gray'], tiene: ['Ya tiene el curso: se omite', 'p-gray'], dup: ['Ya lo tiene 2+ veces (duplicado)', 'p-bad'], nocurso: ['Sin curso en el catálogo', 'p-warn'], varios: ['Varios cursos posibles: revisar', 'p-warn'], noce: ['El CE no existe en Kira', 'p-bad'], formato: ['Línea con formato no reconocido', 'p-bad'], error: ['Error al leer Kira', 'p-bad'] };
  const simLines = () => $('#codes').value.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const simIsSimInput = () => !$('#t-paste').classList.contains('hidden') && simLines().some(l => simParseLine(l));
  async function simRun() {
    const lines = simLines(), MT = meter(); let items = lines.map(l => simParseLine(l) || { raw: l, bad: true }); SIM.nLines = lines.length;
    $('#res').classList.add('hidden'); $('#run').disabled = true; const bar = $('#bar'), fill = bar.querySelector('i'); bar.classList.remove('hidden'); fill.style.width = '0';
    let cat;
    try { await headers(true); msg($('#rmsg'), 'Leyendo el catálogo de cursos de Kira…'); cat = Object.values(await loadCatalog()); SIM.faltan = simOficialFaltan(cat); }
    catch (e) { $('#run').disabled = false; return msg($('#rmsg'), e.message, 'bad'); }
    // Una fila por cada curso que le toca a la línea (en bachillerato, Ciencias da 4: Ciencia y Tecnología, Biología, Química y Física)
    // Fase de cada escuela: el sufijo de la línea (F1…) o la hoja de fases de Google Sheets
    const link = ($('#simsheet').value || '').trim(); if (!SIM.faseAt || SIM.faseLink !== link || Date.now() - SIM.faseAt > 10 * 60 * 1000) SIM.fase = new Map();
    if (link && !SIM.fase.size) { try { const id = (link.match(/\/d\/([\w-]+)/) || [])[1] || link, gid = (link.match(/[#&?]gid=(\d+)/) || [])[1];
        msg($('#rmsg'), 'Leyendo la hoja de fases…'); const r = await fetch(`https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/gviz/tq?tqx=out:csv${gid ? '&gid=' + gid : ''}`, { credentials: 'omit' }); const t = await r.text();
        if (!r.ok || t.trim().startsWith('<')) throw new Error('La hoja no es accesible: compártela como «Cualquier persona con el enlace puede ver».');
        const T = parseCSV(t.replace(/^\ufeff/, '')), H = (T[0] || []).map(cn), ci = H.findIndex(h => /codigo/.test(h)), fi = H.findIndex(h => /^fase$/.test(h));
        if (ci < 0 || fi < 0) throw new Error('La hoja necesita las columnas «Código de Escuela» y «Fase».');
        T.slice(1).forEach(r2 => { const c = (String(r2[ci] || '').match(/\d{4,6}/) || [''])[0]; if (c) { const v = String(r2[fi] || '').trim(); SIM.fase.set(c, simFz(v) || v.toUpperCase()); } });
        SIM.faseAt = Date.now(); SIM.faseLink = link;
      } catch (e) { $('#run').disabled = false; return msg($('#rmsg'), 'Hoja de fases: ' + e.message, 'bad'); } }
    // Primero el código → se busca su fase en la hoja; si el sufijo de la línea dice otra fase, la línea está mal escrita
    const fz = simFz;
    items.forEach(x => { if (x.bad) return; const hoja = SIM.fase.get(x.code) || ''; x.faseHoja = hoja;
      const mg = fz(x.suf) === 'MG'; // Multigrado: el sufijo MG manda (la hoja solo tiene F1/F2/F3)
      x.fasemal = !mg && !!(x.suf && hoja && fz(x.suf) !== fz(hoja)); x.fase = mg ? 'MG' : fz(hoja || x.suf || ''); x.noHoja = !!SIM.fase.size && !hoja;
      const gr = +(String(simParts(x.cls).grado).replace(/\D/g, '') || 0);
      // Fase 1 no lleva Ciencias de 2.º a 9.º (esas clases se archivan); bachillerato de F1 (10.º y 11.º) SÍ lleva (Trimestre 1 2027)
      x.f1sci = false; }); // Ciencias de F1 ya no se oculta ni se recomienda archivar aquí: sale «No se asigna» // Multigrado: por ahora queda «Aún no disponible»
    items = items.flatMap(x => x.bad || x.f1sci || x.fasemal ? [{ ...x, course: null, cands: [], label: '' }] : simPickCourses(cat, simParts(x.cls), x.suf, x.fase).map(pc => ({ ...x, course: pc.course, cands: pc.cands, label: pc.label, na: pc.na || '', nd: !!pc.nd, ndTxt: pc.ndTxt || '' })));
    const byCode = new Map(); items.filter(x => !x.bad).forEach(x => { if (!byCode.has(x.code)) byCode.set(x.code, []); byCode.get(x.code).push(x); });
    const codes = [...byCode.keys()]; let k = 0, done = 0; SIM.groups.clear(); SIM.cat = cat; SIM.page = 0;
    // 1) Escuelas: con muchos códigos se baja una sola vez la lista de escuelas (igual que la revisión normal)
    await prep(codes, $('#rmsg'), false);
    const SCH = new Map(); let k0 = 0;
    await Promise.all(Array.from({ length: nW() }, async () => { while (k0 < codes.length) { const c = codes[k0++]; try { SCH.set(c, await findSchoolsAll(c)); } catch (e) { if (e.fatal) throw e; SCH.set(c, e); } } }));
    // 2) Clases ACTIVAS, frescas (sin caché), leídas en lotes de escuelas (~400 clases o 25 escuelas por consulta), varios lotes a la vez
    const allS = [...new Map([...SCH.values()].filter(Array.isArray).flat().map(x => [x.schoolId, x])).values()].sort((a, b) => (+b.classesCount || 0) - (+a.classesCount || 0));
    const lots = []; let cur = [], cnt = 0; for (const x of allS) { const n = Math.max(1, +x.classesCount || 0); if (cur.length && (cnt + n > 400 || cur.length >= 25)) { lots.push(cur); cur = []; cnt = 0; } cur.push(x.schoolId); cnt += n; } if (cur.length) lots.push(cur);
    const CLSOF = new Map(allS.map(x => [x.schoolId, []])); let k1 = 0, d1 = 0;
    await Promise.all(Array.from({ length: Math.min(nW(), lots.length || 1) }, async () => { while (k1 < lots.length) { const ids = lots[k1++]; let c2 = null;
      for (let i = 0; i < 100; i++) { const d = await apiGet(`/org/${ORG}/classes/picker`, ids.map(id => ['schoolIds[]', id]).concat([['archivedFilter', 'ACTIVE'], ['sortField', 'CREATED_AT'], ['sortDirection', 'DESC'], ['limit', '100']], c2 ? [['cursor', c2]] : []));
        for (const it of (d && d.items) || []) { if (CLSOF.has(it.schoolId)) CLSOF.get(it.schoolId).push(it); } if (!d || !d.hasMore || !d.nextCursor) break; c2 = d.nextCursor; }
      d1++; fill.style.width = (50 * d1 / lots.length) + '%'; msg($('#rmsg'), `Leyendo clases en lotes… ${d1}/${lots.length} (${allS.length} escuelas)`); } }));
    const work = async () => { while (k < codes.length) { const code = codes[k++], R = byCode.get(code);
      try { const sc = SCH.get(code); if (sc instanceof Error) throw sc;
        if (!sc.length) R.forEach(x => x.st = 'noce');
        else { const per = sc.map(s => ({ s, org: s.parentOrgName || '', cls: CLSOF.get(s.schoolId) || [] }));
          R.forEach(x => x.p = simParts(x.cls));
          per.forEach(o => { o.hits = R.filter(x => simMatch(o.cls, x)).length; o.onlyReg = o.cls.length > 0 && o.cls.every(c => norm(simParts(c.name).tipo) === 'regular'); if (o.org) ORGS.add(o.org); });
          const auto = simAuto(per), g = { code, per, R, choice: auto, auto }; SIM.groups.set(code, g); await simEval(g); }
      } catch (e) { if (e.fatal) throw e; R.forEach(x => { x.st = 'error'; x.err = e.message; }); }
      done++; fill.style.width = (50 + 50 * done / codes.length) + '%'; msg($('#rmsg'), `Revisando cursos de cada clase… ${done}/${codes.length} escuelas`); } };
    try { await Promise.all(Array.from({ length: nW() }, work)); } catch (e) { msg($('#rmsg'), e.message, 'bad'); }
    items.filter(x => x.bad).forEach(x => x.st = 'formato'); items.filter(x => x.fasemal).forEach(x => x.st = 'fasemal');
    SIM.results = items; $('#run').disabled = false; if (orgUI) orgUI();
    msg($('#rmsg'), `Listo: ${items.length} línea(s) de ${codes.length} escuela(s). Revisa y presiona «Asignar en Kira…» (pide confirmación).` + MT(), 'ok');
    simRender();
  }
  // Cambiar la organización de arriba vuelve a elegir la escuela en los códigos repetidos (sin volver a leer clases)
  async function simPrefChanged() { if (!SIM.groups.size || $('#simres').classList.contains('hidden')) return;
    try { for (const g of SIM.groups.values()) { g.auto = simAuto(g.per); g.choice = g.auto; await simEval(g); } } catch (e) { msg($('#rmsg'), e.message, 'bad'); } simRender(); }
  // Tipo de la línea, para ver cómo se identificó (Refuerzo y Remediación usan reglas propias)
  function simTipoPill(name) {
    const p = simParts(String(name || '').replace(/-\s*F\s*[123]\s*$/i, '')), t = norm(p.tipo), sk = simSubjKey(p.asig);
    const [l, cl, tt] = sk === 'Pensamiento' ? ['Desarrollo del Pensamiento', 'p-info', 'Pensamiento crítico del bloque: Lenguaje y Matemáticas'] : /refuerzo/.test(t) ? ['Refuerzo', 'p-warn', 'Usa el mismo curso de la clase Regular (ej. «Lenguaje Grado 2»)'] : /remedia/.test(t) ? ['Remediación', 'p-warn', 'Usa «QA · Remediación» del bloque de su grado'] : /regular/.test(t) ? ['Regular', 'p-gray', ''] : /^clase$/.test(t) ? ['Clase', 'p-gray', ''] : [p.tipo || '—', 'p-gray', ''];
    return `<span class="pill ${cl}" ${tt ? `title="${esc(tt)}"` : ''}>${esc(l)}</span>`;
  }
  function simRender() {
    // Las clases ARCHIVADAS en Kira no se muestran (ni se cuentan en los totales); solo se informa cuántas son
    const RA = SIM.results, R = RA.filter(x => !x.archivedOnly), nArch = new Set(RA.filter(x => x.archivedOnly).map(x => x.raw)).size, c = k => R.filter(x => x.st === k).length; $('#simres').classList.remove('hidden');
    $('#simstats').innerHTML = [['Líneas pegadas (tu documento)', SIM.nLines ?? new Set(RA.map(x => x.raw)).size, 'Las líneas que pegaste'], ['Filas de resultado (1 por curso)', RA.length, 'Una clase puede llevar varios cursos y se muestra en una fila por cada curso: Ciencias 3.º–9.º = 2 filas (Ciencias + IA), Ciencias 10.º–11.º = 4 filas (IA, Química, Física, Biología), Desarrollo del Pensamiento = 2 filas (contexto lector y matemático). Las demás tarjetas cuentan filas.'], ['Archivadas en Kira (ocultas)', nArch], ['Fase mal escrita', c('fasemal')], ['Por asignar', c('asignar')], ['Asignados en Kira', c('asignado')], ['Clases no encontradas', c('simulada')], ['Error al asignar', c('fallo')], ['Ya tienen el curso', c('tiene')], ['Duplicadas', c('dup')], ['No se asigna (regla 2027)', c('noaplica')], ['Aún no disponible', c('nodisp')], ['Sin curso / revisar', c('nocurso') + c('varios')], ['CE no existe / error', c('noce') + c('error') + c('formato')]].map(([l, v, tt]) => `<div class="stat"${tt ? ` title="${esc(tt)}"` : ''}><b>${(+v || 0).toLocaleString()}</b><span>${l}</span></div>`).join('') + (RA.length > (SIM.nLines || 0) && SIM.nLines ? `<p class="hint" style="grid-column:1/-1;margin:4px 0 0">Tus <b>${SIM.nLines.toLocaleString()}</b> líneas generan <b>${RA.length.toLocaleString()}</b> filas porque algunas clases llevan varios cursos (Ciencias + IA; en bachillerato IA, Química, Física y Biología; Desarrollo del Pensamiento lector y matemático). Las tarjetas cuentan filas.</p>` : '');
    const F = SIM.faltan || [], hasR = t => { const rs = simRespaldoDe(t); return !!rs && (SIM.cat || []).some(x => norm(x.title) === norm(rs)); }, FR = F.filter(hasR), FN = F.filter(t => !hasR(t));
    // Cursos de Kira que se parecen al oficial (misma materia y grado, otra fase o sin fase) — solo informativo
    const parec = (t, usado) => { const b = norm(simSinFase(t)); return (SIM.cat || []).map(x => String(x.title).trim()).filter(x => { const n = norm(x); return (n === b || n.startsWith(b + ' ')) && n !== norm(t) && n !== norm(usado || ''); }); };
    $('#simofi').innerHTML = !F.length ? `<b style="color:#1f7a4d">Los ${SIM_OFICIAL.length} cursos de la lista oficial existen en Kira con su nombre correcto.</b>`
      : `<details${FN.length ? ' open' : ''}><summary><b>${F.length} de ${SIM_OFICIAL.length} cursos de la lista oficial no están en Kira con su nombre</b> · <span style="color:#1f7a4d">${FR.length} se asignan con el mismo curso sin fase</span>${FN.length ? ` · <b style="color:var(--bad)">${FN.length} salen «Aún no disponible»</b>` : ''}</summary>
      <table data-nocf="1" style="margin-top:6px;font-size:12.5px"><thead><tr><th>No encontrado (nombre oficial)</th><th>Se usa en su lugar</th><th>Parecidos en Kira (no se usan)</th></tr></thead><tbody>
      ${FR.concat(FN).map(t => { const r = hasR(t) ? simRespaldoDe(t) : '', par = parec(t, r); return `<tr><td>${esc(t)}</td><td>${r ? `<b style="color:#1f7a4d">${esc(r)}</b>` : '<span class="pill p-info">Aún no disponible</span>'}</td><td style="color:var(--muted)">${par.length ? par.map(esc).join('<br>') : '—'}</td></tr>`; }).join('')}</tbody></table></details>`;
    const showF1 = $('#simf1show').checked, f1 = RA.filter(x => x.f1sci), f1act = R.filter(x => x.st === 'f1archivar');
    $('#simf1info').innerHTML = f1.length ? `<b>${f1.length}</b> clase(s) de Ciencias de <b>Fase 1</b> de 2.º a 9.º (no llevan Ciencias; bachillerato sí)${showF1 ? '' : ' · ocultas en la tabla'}${f1act.length ? ` · <b style="color:var(--bad)">${f1act.length} siguen ACTIVAS en Kira: se recomienda archivarlas</b>` : ' · ninguna activa'}` : '';
    $('#simf1arch').classList.toggle('hidden', !f1act.length); $('#simf1arch').textContent = `Archivar Ciencias de Fase 1 / Multigrado (${f1act.length})`;
    const VIS = R.filter(x => showF1 || !x.f1sci), PS = 200, pages = Math.max(1, Math.ceil(VIS.length / PS)); SIM.page = Math.min(SIM.page || 0, pages - 1);
    const a0 = SIM.page * PS; $('#simpag').textContent = VIS.length ? `Mostrando ${a0 + 1}-${Math.min(a0 + PS, VIS.length)} de ${VIS.length.toLocaleString()} filas` : '';
    $('#simprev').disabled = SIM.page === 0; $('#simnext').disabled = SIM.page >= pages - 1; $('#simnav').classList.toggle('hidden', pages <= 1);
    $('#simtb').innerHTML = VIS.slice(a0, a0 + PS).map(x => { const [t, cl] = SIMST[x.st] || ['', 'p-gray'];
      return `<tr><td class="mono">${esc(x.code || '')}</td><td>${esc(x.school || '')}</td><td>${esc(x.org || '')}</td><td>${esc(x.cls || x.raw)}</td><td>${simTipoPill(x.cls || x.raw)}</td><td>${x.fasemal ? `<span class="pill p-bad" title="La línea dice ${esc(x.suf)} pero en la hoja el ${esc(x.code)} es ${esc(x.faseHoja)}">${esc(x.suf)} ✗ → ${esc(x.faseHoja)}</span>` : esc(x.fase || '')}${x.noHoja ? '<div class="hint" style="margin:0;font-size:11px">no está en la hoja</div>' : ''}</td>
        <td>${x.kc ? esc(x.kc.name) + `<div class="hint" style="margin:0">${x.kc.studentsCount ?? 0} est. · ${x.kc.assignmentsCount ?? 0} tareas</div>` : x.code && x.st !== 'noce' ? `<span class="pill ${x.archivedOnly ? 'p-gray' : 'p-info'}">${x.archivedOnly ? 'Archivada en Kira' : 'Clase no encontrada'}</span>${x.hint ? `<div class="hint" style="margin:2px 0 0;font-size:11.5px">${esc(x.hint)}</div>` : ''}` : ''}</td>
        <td>${(x.items || []).map(i => esc(i.title)).join('<br>') || '<span class="hint" style="margin:0">—</span>'}</td>
        <td>${x.label ? `<span class="hint" style="margin:0">${esc(x.label)}:</span> ` : ''}${x.course ? '<b>' + esc(x.course.title) + '</b>' : x.cands && x.cands.length > 1 ? x.cands.map(c2 => esc(c2.title)).join('<br>') : x.na ? `<span class="hint" style="margin:0">${esc(x.na)}</span>` : x.nd ? `<span class="hint" style="margin:0"><i>${esc(x.ndTxt || 'Aún no disponible')}</i></span>` : '<span class="hint" style="margin:0">—</span>'}</td>
        <td><span class="pill ${cl}" ${x.err ? `title="${esc(x.err)}"` : ''}>${t}</span>${x.fasemal ? `<div class="hint" style="margin:2px 0 0;font-size:11.5px">Escribiste «${esc(x.suf)}», pero según la hoja el ${esc(x.code)} es <b>${esc(x.faseHoja)}</b>. Corrige la línea y vuelve a revisar.</div>` : ''}</td></tr>`; }).join('');
  }
  const simPlan = () => { const g = {}; for (const x of SIM.results) if (x.st === 'asignar') (g[x.course.id] ||= { course: x.course, rows: [] }).rows.push(x); return Object.values(g); };
  $('#simgo').onclick = () => {
    const plan = simPlan(), n = plan.reduce((a, g) => a + g.rows.length, 0);
    const nsim = SIM.results.filter(x => x.st === 'simulada').length;
    $('#simdo').textContent = `Asignar ${plan.length} curso(s) a ${n} clase(s)`; $('#simdo').disabled = !n; $('#simdo').classList.remove('hidden');
    $('#simdlgC').innerHTML = `<div class="simalert" style="background:var(--warn-bg);color:var(--warn)"><b>Esto asigna cursos reales en Kira.</b> Los maestros los verán como tareas. Revisa la lista antes de confirmar.</div>
      <p><b>${plan.length}</b> curso(s) → <b>${n}</b> clase(s) en <b>${new Set(plan.flatMap(g => g.rows.map(r => r.code))).size}</b> CE.</p>
      <p class="hint">Solo se incluyen clases que existen en Kira y no tienen ya ese curso.${nsim ? ` ${nsim} línea(s) no existen en Kira y no se asignan.` : ''} Antes de enviar se vuelve a revisar en Kira para no duplicar.</p>
      ${plan.length ? `<table data-nocf="1"><thead><tr><th>Curso</th><th>Organización</th><th>Código</th><th>Escuela</th><th>Clase</th><th>Estado</th></tr></thead><tbody>
      ${plan.map(g => g.rows.map((r, i) => `<tr>${i ? '<td></td>' : `<td><b>${esc(g.course.title)}</b></td>`}<td>${esc(r.org || '—')}</td><td class="mono">${esc(r.code)}</td><td>${esc(r.school || '')}</td><td>${esc(r.kc ? r.kc.name : r.cls)}${r.suf ? ` <span class="hint" style="margin:0">(${esc(r.suf)})</span>` : ''}</td><td class="simst2" data-k="${esc(r.kc.classId + '|' + g.course.id)}"><span class="pill p-warn">Por asignar</span></td></tr>`).join('')).join('')}</tbody></table>` : '<p>No hay clases pendientes de asignar.</p>'}`;
    $('#simdlg').classList.remove('hidden'); };
  $('#simdlgX').onclick = () => { $('#simdlg').classList.add('hidden'); $('#simdlgX').textContent = 'Cancelar'; };
  $('#simcsv').onclick = () => arSave([['Línea pegada', 'Código', 'Escuela', 'Organización', 'ClassName pegado', 'Sufijo', 'Fase (hoja)', 'Clase en Kira', 'classId', 'Cursos que ya tiene', 'Curso que le toca', 'courseId', 'Resultado']]
    .concat(SIM.results.map(x => [x.raw, x.code || '', x.school || '', x.org || '', x.cls || '', x.suf || '', x.faseHoja || (x.noHoja ? '(no está en la hoja)' : ''), x.kc ? x.kc.name : (x.code && x.st !== 'noce' ? (x.archivedOnly ? '(archivada en Kira)' : '(no encontrada) ' + (x.hint || '')) : ''), x.kc ? x.kc.classId : '', (x.items || []).map(i => i.title).join(' | '), x.course ? x.course.title : (x.cands || []).map(c2 => c2.title).join(' | '), x.course ? x.course.id : '', (SIMST[x.st] || [''])[0] + (x.fasemal ? ` (escribiste ${x.suf}, la hoja dice ${x.faseHoja})` : '') + (x.err ? ': ' + x.err : '')])), 'asignacion_por_clase');
  $('#simdlgCsv').onclick = () => arSave([['Curso', 'courseId', 'Organización', 'Código', 'Escuela', 'Clase', 'classId', 'Sufijo']]
    .concat(simPlan().flatMap(g => g.rows.map(r => [g.course.title, g.course.id, r.org || '', r.code, r.school, r.kc.name, r.kc.classId, r.suf]))), 'plan_asignacion_kira');
  // Asignar de verdad: se vuelve a leer lo que ya tiene cada clase (no duplicar) y se usa el mismo POST que «Asignar» del revisor
  const SIMLOG = [];
  $('#simf1show').onchange = () => { SIM.page = 0; if (SIM.results.length) simRender(); };
  $('#simprev').onclick = () => { SIM.page = Math.max(0, (SIM.page || 0) - 1); simRender(); };
  $('#simnext').onclick = () => { SIM.page = (SIM.page || 0) + 1; simRender(); };
  $('#simf1arch').onclick = async () => {
    const L = SIM.results.filter(x => x.st === 'f1archivar' && x.kc); if (!L.length) return;
    if (!confirm(`Se van a ARCHIVAR ${L.length} clase(s) de Ciencias de básica (2° a 9°) de escuelas de Fase 1 (no llevan Ciencias; bachillerato no se toca).\n\n${L.slice(0, 3).map(x => '• ' + x.code + ' · ' + x.kc.name).join('\n')}${L.length > 3 ? '\n…' : ''}\n\nEsto modifica Kira. ¿Continuar?`)) return;
    const b = $('#simf1arch'); b.disabled = true; let ok = 0, bad = 0;
    for (const x of L) { try { await apiSend('POST', '/class/archiveClass', { classId: x.kc.classId, archive: true }); x.st = 'f1archivada'; ok++; SIMLOG.push([new Date().toLocaleString('es-SV'), x.code, x.school || '', x.org || '', x.kc.name, x.kc.classId, '(archivar Ciencias Fase 1)', 'Archivada']); }
      catch (e) { bad++; x.err = e.message; SIMLOG.push([new Date().toLocaleString('es-SV'), x.code, x.school || '', x.org || '', x.kc.name, x.kc.classId, '(archivar Ciencias Fase 1)', 'Error: ' + e.message]); }
      msg($('#rmsg'), `Archivando… ${ok + bad}/${L.length}`); }
    b.disabled = false; $('#simlog').classList.remove('hidden'); simRender();
    msg($('#rmsg'), `Archivadas: ${ok} clase(s) de Ciencias de Fase 1` + (bad ? ` · ${bad} con error` : '') + '. Descarga el «Registro (CSV)».', bad ? 'warn' : 'ok'); };
  $('#simdo').onclick = async () => {
    const plan = simPlan(), n = plan.reduce((a, g) => a + g.rows.length, 0); if (!n) return;
    if (!confirm(`Se van a asignar ${plan.length} curso(s) a ${n} clase(s) en Kira.\n\nEsto modifica Kira. ¿Continuar?`)) return;
    const btn = $('#simdo'); btn.disabled = true; $('#simdlgX').disabled = true; let ok = 0, bad = 0, skip = 0;
    const st2 = (x, cid, h) => { const td = root.querySelector(`.simst2[data-k="${CSS.escape(x.kc.classId + '|' + cid)}"]`); if (td) td.innerHTML = h; };
    try { const now = await getAssigned([...new Set(plan.flatMap(g => g.rows.map(r => r.kc.classId)))]);
      for (const g of plan) {
        const rows = g.rows.filter(r => { const has = (now[r.kc.classId] || []).some(it => it.rid === g.course.id || norm(it.title) === norm(g.course.title)); if (has) { r.st = 'tiene'; skip++; st2(r, g.course.id, '<span class="pill p-gray">Ya lo tenía: se omitió</span>'); } return !has; });
        const ids = [...new Set(rows.map(r => r.kc.classId))];
        for (let i = 0; i < ids.length; i += 25) { const part = ids.slice(i, i + 25), pr = rows.filter(r => part.includes(r.kc.classId));
          pr.forEach(r => st2(r, g.course.id, '<span class="hint" style="margin:0">Asignando…</span>'));
          try { await apiSend('POST', '/kira-assignment/v2/bulk-assign', assignBody(g.course, part)); ok += pr.length;
            pr.forEach(r => { r.st = 'asignado'; (r.items ||= []).push({ rid: g.course.id, title: g.course.title }); st2(r, g.course.id, '<span class="pill p-ok">Asignado</span>'); SIMLOG.push([new Date().toLocaleString('es-SV'), r.code, r.school || '', r.org || '', r.kc.name, r.kc.classId, g.course.title, 'Asignado']); });
          } catch (e) { const ex = errExplain(e); bad += pr.length; pr.forEach(r => { r.st = 'fallo'; r.err = ex.text; st2(r, g.course.id, `<span class="pill p-bad" title="${esc(ex.text)}">Error</span>`); SIMLOG.push([new Date().toLocaleString('es-SV'), r.code, r.school || '', r.org || '', r.kc.name, r.kc.classId, g.course.title, 'Error: ' + ex.text]); }); }
          msg($('#rmsg'), `Asignando… ${ok + bad}/${n}`); } }
    } catch (e) { msg($('#rmsg'), 'Error: ' + e.message, 'bad'); }
    $('#simdlgX').disabled = false; $('#simdlgX').textContent = 'Cerrar'; btn.classList.add('hidden');
    $('#simlog').classList.remove('hidden'); simRender();
    msg($('#rmsg'), `Asignados: ${ok}` + (skip ? ` · ${skip} ya lo tenían (se omitieron)` : '') + (bad ? ` · ${bad} con error` : '') + '. Descarga el «Registro (CSV)» como respaldo.', bad ? 'warn' : 'ok'); };
  // ---------- Desasignar contenido: quita de las clases encontradas los cursos que TÚ marques (misma acción que «Desasignar» de Kira) ----------
  let SIMUN = null;
  $('#simun').onclick = async () => {
    const R = (SIM.results || []).filter(x => x.kc && !x.archivedOnly), cls = new Map(); R.forEach(x => { if (!cls.has(x.kc.classId)) cls.set(x.kc.classId, x); });
    if (!cls.size) return msg($('#rmsg'), 'Primero presiona «Revisar en Kira»: no hay clases encontradas para desasignar.', 'bad');
    $('#simudlg').classList.remove('hidden'); $('#simundo').disabled = true; $('#simudlgX').textContent = 'Cancelar'; $('#simundo').classList.remove('hidden');
    $('#simudlgC').innerHTML = `<p class="hint" style="margin:0">Leyendo en Kira los cursos asignados a ${cls.size.toLocaleString()} clase(s)…</p>`;
    let now; try { now = await getAssigned([...cls.keys()]); } catch (e) { $('#simudlgC').innerHTML = `<p class="hint" style="color:var(--bad)">Error al leer Kira: ${esc(e.message)}</p>`; return; }
    const by = new Map(); // título → [{ classId, atc, x }]
    for (const [cid, x] of cls) for (const it of now[cid] || []) { const atc = it.rawItem && it.rawItem.assignmentToClassId; if (!atc || String(it.type || '').toUpperCase() !== 'COURSE') continue; const t = it.title || '(sin título)'; if (!by.has(t)) by.set(t, []); by.get(t).push({ classId: cid, atc, x }); }
    SIMUN = by; const T = [...by.keys()].sort((a, b) => a.localeCompare(b, 'es', { numeric: true }));
    $('#simudlgC').innerHTML = !T.length ? '<p class="hint" style="margin:0">Estas clases no tienen cursos asignados en Kira.</p>' : `<div class="simalert" style="background:var(--warn-bg);color:var(--warn)"><b>Esto quita cursos reales en Kira.</b> Los estudiantes dejan de ver ese curso en esas clases. Marca solo los cursos que quieres quitar.</div>
      <p class="hint">Cursos asignados hoy en las ${cls.size.toLocaleString()} clase(s) encontradas (leído ahora en Kira). Marca los que quieres desasignar:</p>
      <label style="display:flex;gap:6px;font-size:13px;margin:4px 0"><input type="checkbox" id="simuall"> <b>Marcar todos</b></label>
      ${T.map((t, i) => `<label style="display:flex;gap:8px;font-size:13px;padding:3px 0;align-items:center"><input type="checkbox" class="simuc" data-i="${i}"> ${esc(t)} <span class="pill p-gray">${by.get(t).length} clase(s)</span></label>`).join('')}`;
    const upd = () => { const sel = $$('.simuc').filter(c => c.checked), n = sel.reduce((a, c) => a + by.get(T[+c.dataset.i]).length, 0); $('#simundo').disabled = !n; $('#simundo').textContent = n ? `Desasignar ${sel.length} curso(s) de ${n} clase(s)` : 'Desasignar seleccionados'; };
    $$('.simuc').forEach(c => c.onchange = upd); const all = $('#simuall'); if (all) all.onchange = e => { $$('.simuc').forEach(c => c.checked = e.target.checked); upd(); };
    $('#simundo').onclick = async () => {
      const pick = $$('.simuc').filter(c => c.checked).map(c => T[+c.dataset.i]), n = pick.reduce((a, t) => a + by.get(t).length, 0); if (!n) return;
      if (!confirm(`Se van a DESASIGNAR ${pick.length} curso(s) de ${n} clase(s) en Kira:\n\n${pick.slice(0, 6).map(t => '• ' + t).join('\n')}${pick.length > 6 ? '\n…' : ''}\n\nEsto modifica Kira. ¿Continuar?`)) return;
      const b = $('#simundo'); b.disabled = true; $('#simudlgX').disabled = true; let ok = 0, bad = 0;
      for (const t of pick) { const L = by.get(t);
        for (let i = 0; i < L.length; i += 25) { const part = L.slice(i, i + 25);
          try { await apiSend('POST', '/kira-assignment/v2/bulk-unassign', { organizationId: ORG, assignmentToClassIds: part.map(o => o.atc), classIds: [...new Set(part.map(o => o.classId))], selectAllMatchingClasses: false });
            ok += part.length; part.forEach(o => { o.x.items = (o.x.items || []).filter(it => norm(it.title) !== norm(t)); SIMLOG.push([new Date().toLocaleString('es-SV'), o.x.code, o.x.school || '', o.x.org || '', o.x.kc.name, o.classId, t, 'Desasignado']); }); }
          catch (e) { const ex = errExplain(e); bad += part.length; part.forEach(o => SIMLOG.push([new Date().toLocaleString('es-SV'), o.x.code, o.x.school || '', o.x.org || '', o.x.kc.name, o.classId, t, 'Error al desasignar: ' + ex.text])); }
          msg($('#rmsg'), `Desasignando… ${ok + bad}/${n}`); } }
      // Las clases a las que se les quitó el curso que les toca vuelven a quedar «Por asignar»
      for (const x of SIM.results || []) if (x.kc && x.course && (x.st === 'tiene' || x.st === 'asignado' || x.st === 'dup') && !(x.items || []).some(it => norm(it.title) === norm(x.course.title))) x.st = 'asignar';
      $('#simudlgX').disabled = false; $('#simudlgX').textContent = 'Cerrar'; b.classList.add('hidden'); $('#simlog').classList.remove('hidden'); simRender();
      $('#simudlgC').insertAdjacentHTML('beforeend', `<p style="margin-top:10px"><b>Listo:</b> ${ok} desasignado(s)${bad ? ` · <span style="color:var(--bad)">${bad} con error</span>` : ''}. Kira procesa la desasignación en segundo plano; puede tardar unos segundos en verse.</p>`);
      msg($('#rmsg'), `Desasignados: ${ok}` + (bad ? ` · ${bad} con error` : '') + '. Descarga el «Registro (CSV)» como respaldo.', bad ? 'warn' : 'ok'); };
  };
  $('#simudlgX').onclick = () => $('#simudlg').classList.add('hidden');
  $('#simlog').onclick = () => arSave([['Fecha', 'Código', 'Escuela', 'Organización', 'Clase', 'classId', 'Curso', 'Resultado']].concat(SIMLOG), 'registro_asignacion_por_clase');
  // ---------- Validar turnos: turno de la carga vs. nombre y «Bloque de programación» de la clase en Kira (solo lectura) ----------
  const TUR = t => { const x = cn(t); return /vesp|tarde/.test(x) ? 'Vespertino' : /matut|manana/.test(x) ? 'Matutino' : /noct/.test(x) ? 'Nocturno' : /sabat/.test(x) ? 'Sabatino' : String(t || '').trim(); };
  const renameTurno = (name, nuevo) => String(name).replace(/\b(Matutino|Vespertino|Nocturno|Sabatino)\b/i, nuevo);
  $('#vtgo').onclick = async () => {
    const f = $('#vtfile').files && $('#vtfile').files[0];
    const pasted = [...new Set($('#vtcodes').value.match(/\b\d{4,6}\b/g) || [])];
    if (!f && !pasted.length) return msg($('#vtmsg'), 'Sube el CSV de la carga o pega códigos de escuela.', 'bad');
    const MT = meter(); const btn = $('#vtgo'); btn.disabled = true; ['#vtdl'].forEach(q => $(q).classList.add('hidden')); $('#vtview').innerHTML = '';
    const T = f ? parseCSV((await f.text()).replace(/^\ufeff/, '')).filter(r => r.some(c => String(c).trim())) : [['codigo_ce', 'grado', 'seccion', 'turno', 'asignatura']];
    const H = (T[0] || []).map(cn), col = re => H.findIndex(h => re.test(h));
    const c = { code: col(/^codigo_ce$|^codigo ce$|^codigo$|^code$/), g27: col(/grado.?2027|^grade.?2027/), gr: col(/^grado$|^grade$/), tr: col(/^track$/), st: col(/^subtrack$/), sec: col(/^seccion$|^section$/), tu: col(/^turno$/), as: col(/^asignatura$|^subject$/) };
    const gcol = c.g27 >= 0 ? c.g27 : c.gr;
    if (f && (c.code < 0 || gcol < 0 || c.sec < 0 || c.tu < 0 || c.as < 0)) { btn.disabled = false; return msg($('#vtmsg'), 'El CSV necesita CODIGO_CE, grado (o «Grado 2027»), SECCION, TURNO y ASIGNATURA.', 'bad'); }
    const g = (r, i) => i >= 0 ? String(r[i] || '').trim() : '';
    // Secciones esperadas: código + grado + track + sección + materia → turnos de la carga
    const exp = new Map(), bySchool = new Map();
    for (const r of T.slice(1)) { const code = g(r, c.code).replace(/^'/, ''); if (!code) continue;
      const k = [code, cn(g(r, gcol)).replace(/\D/g, ''), cn(g(r, c.tr)).replace(/^-$/, ''), cn(g(r, c.sec)), cmSubj('x - - A M T ' + g(r, c.as))].join('|');
      if (!exp.has(k)) exp.set(k, { code, grado: g(r, gcol), track: g(r, c.tr) || '-', sub: g(r, c.st) || '-', sec: g(r, c.sec), asig: g(r, c.as), turnos: new Set() });
      exp.get(k).turnos.add(TUR(g(r, c.tu))); if (!bySchool.has(code)) bySchool.set(code, []); if (!bySchool.get(code).includes(k)) bySchool.get(code).push(k); }
    const notIn = f && pasted.length ? pasted.filter(cd => !bySchool.has(cd)) : [];
    const codes = f ? (pasted.length ? pasted.filter(cd => bySchool.has(cd)) : [...bySchool.keys()]) : pasted; if (!f) codes.forEach(cd => bySchool.set(cd, []));
    if (!codes.length) { btn.disabled = false; return msg($('#vtmsg'), f && pasted.length ? 'Ninguno de los códigos pegados está en el archivo de la carga.' : `No se leyó ningún código del archivo (${T.length - 1} filas). Revisa que tenga la columna CODIGO_CE o «code» con datos.`, 'bad'); }
    try { await headers(true); } catch (e) { btn.disabled = false; return msg($('#vtmsg'), e.message, 'bad'); }
    await prep(codes, $('#vtmsg'), true);
    const all = $('#vtall').checked, sci = $('#vtsci') ? $('#vtsci').checked : true;
    const out = [], miss = notIn.map(code => ({ code, motivo: 'El código no está en el archivo de la carga' })), S = { esc: 0, cls: 0, ok: 0, g1: 0, sci: 0, sciBad: 0 }; let k = 0, done = 0;
    const work = async () => { while (k < codes.length) { const code = codes[k++];
      try { const sc = await findSchools(code);
        if (!sc.length) { miss.push({ code, motivo: 'El CE no existe en Kira' }); }
        else for (const sch of sc) { S.esc++; const org = sch.parentOrgName || ''; const rawC = await getClasses([sch.schoolId]);
          if (!rawC.length) { miss.push({ code, motivo: `Escuela sin clases en Kira: ${sch.name || ''}${org ? ' · ' + org : ''}` }); continue; }
          const cls = rawC.filter(x => cmTipo(x.name) === 'Regular');
          const keyOf = x => { const q = partsOfClass(x); return [code, cn(q.grado).replace(/\D/g, ''), cn(q.track).replace(/^-$/, ''), cn(q.seccion), cmSubj(x.name)].join('|'); };
          const byK = new Map(); cls.forEach(x => { const kk = keyOf(x); if (!byK.has(kk)) byK.set(kk, []); byK.get(kk).push(x); });
          const seen = new Set();
          // Sin «Grado 2027»: el grado del archivo puede ser el actual (Kira usa el de 2027 = +1). Se usa el que más coincide en esta escuela
          const shift = (kk, d) => { const a = kk.split('|'); if (/^\d+$/.test(a[1])) a[1] = String(+a[1] + d); return a.join('|'); };
          let dg = 0; if (f && c.g27 < 0) { const K = bySchool.get(code); const h0 = K.filter(kk => byK.has(kk)).length, h1 = K.filter(kk => byK.has(shift(kk, 1))).length; if (h1 > h0) { dg = 1; S.g1++; } }
          for (const kk0 of bySchool.get(code)) { const kk = shift(kk0, dg), E = exp.get(kk0), L = byK.get(kk) || [];
            if (!L.length) { miss.push({ code, motivo: `No hay clase en Kira para ${dg ? (+E.grado + dg) + ' (archivo: ' + E.grado + ')' : E.grado} ${E.track} ${E.sec} ${E.asig}${sc.length > 1 ? ' en ' + (sch.name || '') + (org ? ' · ' + org : '') : ''}` }); continue; }
            for (const x of L) { seen.add(x.classId); S.cls++;
              const tn = TUR(partsOfClass(x).turno), tb = TUR(x.scheduleBlock || ''), ok = E.turnos.has(tn) && E.turnos.has(tb);
              if (ok) { S.ok++; continue; }
              const nuevo = E.turnos.size === 1 ? [...E.turnos][0] : (E.turnos.has(tb) ? tb : E.turnos.has(tn) ? tn : '');
              out.push({ code, school: sch.name || '', org, classId: x.classId, name: x.name, tn, tb, esperado: [...E.turnos].join(' / '), nuevo, newName: nuevo ? renameTurno(x.name, nuevo) : '', fuente: 'carga',
                motivo: !E.turnos.has(tn) && !E.turnos.has(tb) ? 'Nombre y bloque con otro turno' : !E.turnos.has(tn) ? 'El nombre tiene otro turno' : 'El bloque tiene otro turno' }); } }
          // Ciencias no viene en la carga: su turno esperado es el de Lenguaje y Matemática de la misma sección (código + grado + track + sección)
          if (f && sci) { const secT = new Map(); for (const kk0 of bySchool.get(code)) { const sk = shift(kk0, dg).split('|').slice(0, 4).join('|'); if (!secT.has(sk)) secT.set(sk, new Set()); exp.get(kk0).turnos.forEach(t => secT.get(sk).add(t)); }
            for (const x of cls) { if (seen.has(x.classId) || cmSubj(x.name) !== 'Ciencias') continue; const T2 = secT.get(keyOf(x).split('|').slice(0, 4).join('|')); if (!T2) continue;
              seen.add(x.classId); S.cls++; S.sci++; const tn = TUR(partsOfClass(x).turno), tb = TUR(x.scheduleBlock || '');
              if (T2.has(tn) && T2.has(tb)) { S.ok++; continue; }
              S.sciBad++; const nuevo = T2.size === 1 ? [...T2][0] : (T2.has(tb) ? tb : T2.has(tn) ? tn : '');
              out.push({ code, school: sch.name || '', org, classId: x.classId, name: x.name, tn, tb, esperado: [...T2].join(' / ') + ' (según Lenguaje y Matemática)', nuevo, newName: nuevo ? renameTurno(x.name, nuevo) : '', fuente: 'carga',
                motivo: !T2.has(tn) && !T2.has(tb) ? 'Nombre y bloque con otro turno' : !T2.has(tn) ? 'El nombre tiene otro turno' : 'El bloque tiene otro turno' }); } }
          // Sin archivo: el turno de cada sección es el que tiene la mayoría de sus clases (nombre y bloque)
          if (!f) { const secK = x => { const q = partsOfClass(x); return [cn(q.grado).replace(/\D/g, ''), cn(q.track).replace(/^-$/, ''), cn(q.subtrack).replace(/^-$/, ''), cn(q.seccion)].join('|'); };
            const groups = new Map(); cls.forEach(x => { const kk = secK(x); if (!groups.has(kk)) groups.set(kk, []); groups.get(kk).push(x); });
            for (const L of groups.values()) { const votes = new Map(); for (const x of L) for (const t of [TUR(partsOfClass(x).turno), TUR(x.scheduleBlock || '')]) if (t) votes.set(t, (votes.get(t) || 0) + 1);
              const ord = [...votes.entries()].sort((a, b) => b[1] - a[1]); const tie = ord.length > 1 && ord[0][1] === ord[1][1]; const may = ord.length && !tie ? ord[0][0] : '';
              for (const x of L) { seen.add(x.classId); S.cls++; const tn = TUR(partsOfClass(x).turno), tb = TUR(x.scheduleBlock || '');
                if (may ? (tn === may && (!tb || tb === may)) : (!tb || tn === tb)) { S.ok++; continue; }
                out.push({ code, school: sch.name || '', org, classId: x.classId, name: x.name, tn, tb, esperado: may ? may + ' (mayoría de la sección)' : 'Sección con turnos mezclados', nuevo: may, newName: may ? renameTurno(x.name, may) : '', fuente: 'carga',
                  motivo: !may ? 'Revisar: la sección tiene turnos mezclados' : tn !== may && tb && tb !== may ? 'Nombre y bloque distintos al resto de la sección' : tn !== may ? 'El nombre tiene otro turno' : 'El bloque tiene otro turno' }); } } }
          // Opcional: en todas las clases regulares, que el nombre coincida con el bloque
          if (all) for (const x of cls) { if (seen.has(x.classId)) continue; const tn = TUR(partsOfClass(x).turno), tb = TUR(x.scheduleBlock || ''); if (!tb || tn === tb) continue; S.cls++;
            out.push({ code, school: sch.name || '', org, classId: x.classId, name: x.name, tn, tb, esperado: '(no está en la carga)', nuevo: '', newName: '', fuente: 'kira', motivo: 'El nombre no coincide con el bloque' }); }
        }
      } catch (e) { miss.push({ code, motivo: 'Error: ' + e.message }); }
      done++; msg($('#vtmsg'), `Revisando turnos… ${done}/${codes.length} CE`); } };
    await Promise.all(Array.from({ length: 10 }, work));
    btn.disabled = false;
    out.sort((a, b) => a.code.localeCompare(b.code) || a.name.localeCompare(b.name, 'es', { numeric: true }));
    out.forEach(o => { const t = cn(partsOfClass({ name: o.name }).tipo); o.tipo = t === 'clase' ? 'Clase' : t === 'regular' ? 'Regular' : 'Otro'; });
    const stat = (a, t, col) => `<div class="stat"><b${col ? ` style="color:${col}"` : ''}>${a}</b><span>${t}</span></div>`;
    $('#vtview').innerHTML = `<div class="stats">${stat(codes.length, f ? (pasted.length ? 'Códigos revisados contra la carga' : 'Códigos en la carga') : 'Códigos revisados')}${S.esc !== codes.length ? stat(S.esc, 'Escuelas en Kira (hay códigos en varias)', '#b26a00') : ''}${stat(S.cls.toLocaleString(), 'Clases revisadas')}${stat(S.ok.toLocaleString(), 'Con el turno correcto', '#1f7a4d')}${f && sci ? stat(`${S.sci.toLocaleString()} · ${S.sciBad} mal`, 'Ciencias revisadas (turno de L y M)', S.sciBad ? '#b3261e' : '') : ''}${stat(out.filter(o => o.fuente === 'carga').length, f ? 'Con turno distinto a la carga' : 'Con turno distinto a su sección o bloque', out.length ? '#b3261e' : '')}${all ? stat(out.filter(o => o.fuente === 'kira').length, 'Nombre ≠ bloque (fuera de la carga)', '#b26a00') : ''}${stat(miss.length, 'Secciones sin clase en Kira', miss.length ? '#b26a00' : '')}</div>
      ${out.length ? `<p class="hint" style="margin:4px 0">Marca las clases a corregir, elige el tipo de clase y presiona «Aplicar cambios en Kira» (cambia el nombre y el bloque de programación; pide confirmación).</p>
      <div class="row" style="margin:6px 0;align-items:center"><div class="s"><b style="font-size:13px">Tipo de clase:</b></div>
        <div class="s"><button class="vtf on" data-t="">Todas (${out.length})</button></div>
        <div class="s"><button class="vtf" data-t="Regular">«Regular» (${out.filter(o => o.tipo === 'Regular').length})</button></div>
        <div class="s"><button class="vtf" data-t="Clase">«Clase» (${out.filter(o => o.tipo === 'Clase').length})</button></div>
        <div class="s"><button id="vtdlreg" title="Descarga solo las clases «Regular» que se tienen que corregir, con su materia">Descargar CSV de «Regular»</button></div>
        <div class="s"><button id="vtapply" class="p" title="Cambia el nombre y el bloque de programación de las clases visibles y marcadas (pide confirmación)">Aplicar cambios en Kira</button></div><div class="s"><button id="vtlog" class="hidden">Registro de cambios (CSV)</button></div><div class="s"><span id="vtsel" class="hint"></span></div></div>
      <div style="overflow:auto;max-height:60vh"><table><thead><tr><th><input type="checkbox" id="vtchkall" checked></th><th>Código</th><th>Escuela</th><th>Organización</th><th>Clase en Kira</th><th>Turno en el nombre</th><th>Bloque de programación</th><th>Turno esperado</th><th>Motivo</th><th>Nombre nuevo</th><th>Bloque nuevo</th><th>Estado</th></tr></thead><tbody>
      ${out.map((o, i) => `<tr class="vtrow" data-t="${o.tipo}"><td><input type="checkbox" class="vtchk" data-i="${i}" ${o.nuevo ? 'checked' : 'disabled'}></td><td class="mono">${esc(o.code)}</td><td>${esc(o.school)}</td><td>${esc(o.org || '')}</td><td>${esc(o.name)}</td><td>${esc(o.tn)}</td><td>${esc(o.tb || '—')}</td><td>${esc(o.esperado)}</td><td><span class="pill ${o.fuente === 'carga' ? 'p-bad' : 'p-warn'}">${esc(o.motivo)}</span></td><td>${esc(o.newName)}</td><td>${esc(o.nuevo)}</td><td class="vtst" data-i="${i}"></td></tr>`).join('')}</tbody></table></div>` : '<p><span class="pill p-ok">Todas las clases revisadas tienen el turno correcto</span></p>'}
      ${miss.length ? `<details style="margin-top:10px"><summary>${miss.length} sección(es) o CE sin clase en Kira</summary><ul>${miss.slice(0, 300).map(m => `<li class="mono">${esc(m.code)} · ${esc(m.motivo)}</li>`).join('')}</ul></details>` : ''}`;
    // Filtro por tipo de clase (la palabra del nombre: «Regular» o «Clase»); «Aplicar» solo toma las filas visibles y marcadas
    const vis = tr => !tr.dataset.xhide && tr.style.display !== 'none';
    const upd = () => { const sel = $$('.vtrow').filter(vis).filter(tr => { const c = tr.querySelector('.vtchk'); return c && c.checked && !c.disabled; }).length; const sp = $('#vtsel'); if (sp) sp.textContent = sel + ' clase(s) seleccionada(s) para cambiar'; const ap = $('#vtapply'); if (ap && !ap.dataset.busy) ap.textContent = `Aplicar cambios en Kira · ${sel}`; };
    $$('.vtf').forEach(b => b.onclick = () => { $$('.vtf').forEach(x => x.classList.toggle('on', x === b)); let tb = null;
      $$('.vtrow').forEach(tr => { const hide = !!b.dataset.t && tr.dataset.t !== b.dataset.t; if (hide) tr.dataset.xhide = '1'; else delete tr.dataset.xhide; tb = tb || tr.closest('table'); });
      if (tb && tb.__cfs) cfApply(tb); else $$('.vtrow').forEach(tr => tr.style.display = tr.dataset.xhide ? 'none' : ''); upd(); });
    $$('.vtchk').forEach(x => x.onchange = upd);
    // Aplicar: Kira guarda cada campo por separado (POST /class/updateClass con {classId, scheduleBlock} y {classId, name})
    const log = [];
    const ap = $('#vtapply'); if (ap) ap.onclick = async () => {
      const pick = $$('.vtrow').filter(vis).map(tr => tr.querySelector('.vtchk')).filter(c => c && c.checked && !c.disabled).map(c => +c.dataset.i).filter(i => !out[i].done);
      if (!pick.length) return msg($('#vtmsg'), 'No hay clases visibles marcadas para cambiar.', 'bad');
      const ej = pick.slice(0, 3).map(i => `• ${out[i].name}  →  ${out[i].newName} (bloque: ${out[i].nuevo})`).join('\n');
      const tipos = [...new Set(pick.map(i => out[i].tipo))].map(t => `«${t}» ${pick.filter(i => out[i].tipo === t).length}`).join(' · ');
      if (!confirm(`Se van a cambiar ${pick.length} clase(s) en Kira (${tipos}): el nombre y el «Bloque de programación».\n\n${ej}${pick.length > 3 ? '\n…' : ''}\n\nEsto modifica Kira. ¿Continuar?`)) return;
      ap.dataset.busy = '1'; ap.disabled = true; let k2 = 0, ok = 0, bad = 0, same = 0;
      const st = (i, html) => { const td = $(`.vtst[data-i="${i}"]`); if (td) td.innerHTML = html; };
      const w = async () => { while (k2 < pick.length) { const i = pick[k2++], o = out[i]; st(i, '<span class="hint">Cambiando…</span>');
        try { // Se vuelve a leer la clase para no cambiar algo que ya se movió
          const cur = await apiGet(`/class/${o.classId}`, []); const curName = (cur && cur.name) || o.name, curBlk = TUR((cur && cur.scheduleBlock) || '');
          const newName = renameTurno(curName, o.nuevo); const did = [];
          if (curBlk !== o.nuevo) { await apiSend('POST', '/class/updateClass', { classId: o.classId, scheduleBlock: o.nuevo }); did.push('bloque'); }
          if (newName !== curName) { await apiSend('POST', '/class/updateClass', { classId: o.classId, name: newName }); did.push('nombre'); }
          o.done = true; if (did.length) ok++; else same++;
          log.push([new Date().toLocaleString('es-SV'), o.code, o.school, o.org || '', o.classId, curName, newName, curBlk, o.nuevo, did.length ? 'Cambiado: ' + did.join(' y ') : 'Ya estaba correcto']);
          st(i, did.length ? `<span class="pill p-ok">Cambiado (${did.join(' y ')})</span>` : '<span class="pill p-gray">Ya estaba bien</span>');
          const c = $(`.vtchk[data-i="${i}"]`); if (c) { c.checked = false; c.disabled = true; }
        } catch (e) { bad++; log.push([new Date().toLocaleString('es-SV'), o.code, o.school, o.org || '', o.classId, o.name, o.newName, o.tb, o.nuevo, 'Error: ' + e.message]); st(i, `<span class="pill p-bad" title="${esc(e.message)}">Error</span>`); }
        msg($('#vtmsg'), `Aplicando cambios en Kira… ${ok + bad + same}/${pick.length}`); } };
      await Promise.all([w(), w(), w()]);
      CLS.clear(); ROS.clear(); delete ap.dataset.busy; ap.disabled = false; upd();
      $('#vtlog').classList.remove('hidden');
      msg($('#vtmsg'), `Cambios aplicados: ${ok} clase(s) cambiada(s)` + (same ? ` · ${same} ya estaban bien` : '') + (bad ? ` · ${bad} con error (puedes volver a intentar)` : '') + '. Vuelve a validar para confirmar.', bad ? 'warn' : 'ok');
    };
    const lg = $('#vtlog'); if (lg) lg.onclick = () => { const toCsv = L => '\ufeff' + L.map(l => l.map(v => { v = String(v ?? ''); return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }).join(',')).join('\r\n');
      const el = document.createElement('a'); el.href = URL.createObjectURL(new Blob([toCsv([['Fecha', 'Código_CE', 'Escuela', 'Organización', 'classId', 'Nombre anterior', 'Nombre nuevo', 'Bloque anterior', 'Bloque nuevo', 'Resultado']].concat(log))], { type: 'text/csv;charset=utf-8' })); el.download = 'cambios_turno_kira_' + ymdOf(new Date()) + '.csv'; root.appendChild(el); el.click(); el.remove(); };
    const ca = $('#vtchkall'); if (ca) ca.onchange = () => { $$('.vtrow').filter(vis).forEach(tr => { const x = tr.querySelector('.vtchk'); if (x && !x.disabled) x.checked = ca.checked; }); upd(); };
    upd();
    window.__vtCambios = out; // para el botón de aplicar (siguiente versión)
    const toCsv = L => '﻿' + L.map(l => l.map(v => { v = String(v ?? ''); return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }).join(',')).join('\r\n');
    const vtHead = ['Código_CE', 'Escuela', 'Organización', 'Clase en Kira', 'Materia', 'Turno en el nombre', 'Bloque de programación', 'Turno esperado', 'Motivo', 'Nombre nuevo', 'Bloque nuevo', 'Tipo de clase', 'classId'];
    const vtRow = o => [o.code, o.school, o.org || '', o.name, cmSubj(o.name), o.tn, o.tb, o.esperado, o.motivo, o.newName, o.nuevo, o.tipo, o.classId];
    const vtSave = (L, nm) => { const el = document.createElement('a'); el.href = URL.createObjectURL(new Blob([toCsv(L)], { type: 'text/csv;charset=utf-8' })); el.download = nm + '_' + ymdOf(new Date()) + '.csv'; root.appendChild(el); el.click(); el.remove(); };
    $('#vtdl').onclick = () => vtSave([vtHead].concat(out.map(vtRow), miss.map(m => [m.code, '', '', '', '', '', '', '', m.motivo, '', '', '', ''])), 'validacion_turnos');
    const dr = $('#vtdlreg'); if (dr) dr.onclick = () => { const R2 = out.filter(o => o.tipo === 'Regular'); if (!R2.length) return msg($('#vtmsg'), 'No hay clases «Regular» con el turno distinto.', 'bad'); vtSave([vtHead].concat(R2.map(vtRow)), 'turnos_regular_a_corregir'); };
    $('#vtdl').classList.remove('hidden');
    msg($('#vtmsg'), `Listo: ${S.cls.toLocaleString()} clases revisadas · ${S.ok.toLocaleString()} correctas · ${out.length} con turno distinto` + (miss.length ? ` · ${miss.length} sin clase en Kira` : '') + (S.g1 ? ` · en ${S.g1} CE el grado del archivo se tomó +1 (grado 2027)` : '') + MT(), out.length ? 'warn' : 'ok');
  };
  for (const k of ['avc', 'vca', 'cm', 'em']) $('#' + k + 'retry').onclick = () => $('#' + k + 'go').click();
  $('#csvreg').onclick = () => {
    // Formato simple, como la hoja de control: código, escuela y dos columnas de totales
    const L = [['Código de Escuela', 'Escuela', 'Cantidad de Estudiantes', 'Cantidad de Docentes']];
    for (const r of results) L.push([r.code, r.name, r.people ? r.people.sU : '', r.people ? r.people.tU : '']);
    const csv = '\ufeff' + L.map(l => l.map(v => { v = String(v ?? ''); return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = 'registro_centros_kira_' + new Date().toISOString().slice(0, 10) + '.csv';
    root.appendChild(a); a.click(); a.remove();
  };
  $('#csv2').onclick = () => {
    const L = [['Codigo', 'Centro', 'Organizacion', 'Estado CE', 'Clases', 'Clases pendientes', 'Clases duplicadas', 'Clases refuerzo', 'Docentes unicos', 'Docentes accedieron', '% docentes', 'Estudiantes unicos', 'Estudiantes accedieron', '% estudiantes', 'Estudiantes invitados']];
    for (const r of results) {
      const p = r.people || {};
      L.push([r.code, r.name, r.org || '', r.estado, r.rows.length, r.pend.length, r.dup.length, r.ref.length, p.tU ?? '', p.tA ?? '', r.people ? pct(p.tA, p.tU) : '', p.sU ?? '', p.sA ?? '', r.people ? pct(p.sA, p.sU) : '', p.sI ?? '']);
    }
    downloadCSV(L, 'resumen_escuelas_kira');
  };
  $('#csv').onclick = () => {
    const stTxt = { ok: 'Asignada', dup: 'Duplicada', pend: 'Pendiente', nocurso: 'Sin curso en catálogo', refuerzo: 'Refuerzo', otra: 'Otra materia', dominio: 'Dominio' };
    const L = [['Codigo', 'Centro', 'Organizacion', 'Estado CE', 'Clase', 'Grado', 'Materia', 'Seccion', 'Estudiantes', 'Tareas', 'Cursos asignados', 'Estado clase', 'Curso que le corresponde', 'Docentes unicos (CE)', 'Docentes accedieron (CE)', 'Estudiantes unicos (CE)', 'Estudiantes accedieron (CE)', 'Estudiantes invitados (CE)']];
    for (const r of results) {
      const pp = r.people ? [r.people.tU, r.people.tA, r.people.sU, r.people.sA, r.people.sI] : ['', '', '', '', ''];
      if (!r.rows.length) L.push([r.code, r.name, r.org || '', r.estado, '', '', '', '', '', '', '', '', '', ...pp]);
      for (const x of r.rows) L.push([r.code, r.name, r.org || '', r.estado, x.name, x.grade ?? '', x.subject, x.section, x.students ?? '', x.tareas, (x.items || []).map(i => i.title).join(' | '), stTxt[x.st] || '', x.target || '', ...pp]);
    }
    const csv = '\ufeff' + L.map(l => l.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = 'revision_kira_' + new Date().toISOString().slice(0, 10) + '.csv';
    root.appendChild(a); a.click(); a.remove();
  };
  // Al refrescar: restaurar lo escrito y repetir la última revisión
  if (!prev && window.__kiraRevisorPrev) { prev = window.__kiraRevisorPrev; }
  window.__kiraRevisorPrev = null;
  if (!prev) { try { const lt = localStorage.getItem('kiraRevisorTab'); if (lt && $$('.tabs button').some(x => x.dataset.tab === lt)) showTab(lt); } catch (e) {} }
  if (prev) {
    $('#codes').value = prev.codes || ''; $('#nq').value = prev.nq || '';
    showTab(prev.tab || 'paste');
    if (prev.last && prev.last.length) { forced = prev.last; $('#run').click(); }
  }
})();
