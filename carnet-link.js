/* Liaison avec le « Carnet de bord EPS » (uniquement quand l'application est ouverte dans le carnet).
   - La classe du carnet est créée (ou retrouvée) automatiquement dans l'application.
   - Les résultats scannés (800 m, 3×500, laser run, barème perso) sont envoyés seuls dans la fiche
     de chaque élève, puis mis à jour à chaque nouveau scan.
   Hors du carnet, ce fichier ne fait rien. */
(() => {
  if (!window.Carnet || !window.Carnet.embedded || typeof db === 'undefined') return;

  const SYNC_DELAY = 700;
  let ctx = null;
  let timer = null;
  let lastStatus = null;

  /* ---------- Noms ---------- */
  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const nameKey = s => norm(s).split(' ').filter(Boolean).sort().join(' ');

  function carnetIdFor(student, byKey) {
    if (student.carnetId && ctx.students.some(c => c.id === student.carnetId)) return student.carnetId;
    const key = nameKey((student.last || '') + ' ' + (student.first || ''));
    if (!key) return null;
    let found = byKey.get(key);
    if (!found) { // noms composés / ordre différent : un seul élève du carnet dont les mots sont inclus
      const mine = key.split(' ');
      const near = ctx.students.filter(c => {
        const theirs = nameKey(c.name).split(' ');
        return theirs.every(t => mine.includes(t)) || mine.every(t => theirs.includes(t));
      });
      if (near.length === 1) found = near[0];
    }
    if (found) student.carnetId = found.id;
    return found ? found.id : null;
  }

  /* ---------- Classe automatique ---------- */
  function ensureGroup() {
    const live = db.groups;
    let group = live.find(g => g.carnetClassId === ctx.class.id)
      || live.find(g => !g.carnetClassId && !g.archived && norm(g.name) === norm(ctx.class.name));
    if (!group) {
      group = {
        id: uid(), name: ctx.class.name, classroom: String(ctx.class.name).toUpperCase(),
        archived: false, students: [], sessions: [], carnetClassId: ctx.class.id
      };
      db.groups.push(group);
    }
    group.carnetClassId = ctx.class.id;
    if (group.archived) group.archived = false;
    db.activeGroupId = group.id;
    return group;
  }

  /* ---------- Mise en forme des résultats ---------- */
  const day = ms => {
    const d = new Date(ms), p = n => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  };
  const fmt = ms => {
    ms = Number(ms);
    if (!isFinite(ms) || ms <= 0) return '—';
    const min = Math.floor(ms / 60000), sec = Math.floor((ms % 60000) / 1000), cs = Math.floor((ms % 1000) / 10);
    return min + ':' + String(sec).padStart(2, '0') + '.' + String(cs).padStart(2, '0');
  };
  const round1 = n => Math.round(Number(n) * 10) / 10;
  const cut = (s, n) => String(s == null ? '' : s).slice(0, n);

  function collect(entry, student, label, type) {
    const group = cut(label, 40);
    const add = (l, v) => entry.details.push({ group, label: cut(l, 80), value: cut(v, 300) });
    const parts = [];

    const races = student.races || {};
    const times = [];
    [1, 2].forEach(n => {
      const r = races[n];
      if (!r) return;
      if (r.status === 'medical_stop') {
        add('800 m n°' + n, 'Inapte / arrêt médical' + (r.splits?.length ? ' · ' + r.splits.length + ' passages' : ''));
        times.push('arrêt médical');
      } else {
        add('800 m n°' + n, fmt(r.totalMs) + (r.project ? ' · projet ' + r.project : '') + (r.splits?.length ? ' · ' + r.splits.length + ' passages' : ''));
        times.push(fmt(r.totalMs));
      }
    });
    if (times.length) {
      parts.push('800 m ' + times.join(' / '));
      try {
        const sc = typeof score === 'function' ? score(student) : null;
        if (sc && isFinite(sc.total)) {
          add('Barème 800 m', 'Performance ' + round1(sc.pp) + ' + régularité ' + round1(sc.rp) + ' = ' + round1(sc.total) + ' pts');
          entry.badges.push(round1(sc.total) + ' pts');
        }
      } catch (e) { /* barème indisponible : on garde les temps */ }
    }

    const e5 = student.exam500;
    if (e5 && Array.isArray(e5.races)) {
      e5.races.forEach(r => add('500 m n°' + r.race, fmt(r.total500Ms) + (r.split250Ms ? ' · 250 m ' + fmt(r.split250Ms) : '') + (r.project ? ' · projet ' + r.project : '')));
      parts.push('3×500 : ' + e5.races.map(r => fmt(r.total500Ms)).join(' / '));
    }

    const lr = student.laserRun;
    if (lr) {
      add('Laser run', fmt(lr.totalMs) + (lr.efficiency != null ? ' · efficacité ' + lr.efficiency : ''));
      if (lr.hits != null && lr.attempts != null) add('Tir', lr.hits + '/' + lr.attempts + ' cibles' + (lr.shootMs ? ' · ' + fmt(lr.shootMs) : ''));
      if (lr.runMs) add('Course', fmt(lr.runMs) + (lr.laps ? ' · ' + lr.laps + ' tours' : ''));
      parts.push('Laser run ' + fmt(lr.totalMs));
    }

    const cu = student.custom;
    if (cu) {
      const values = cu.values && typeof cu.values === 'object' ? cu.values : {};
      Object.keys(values).slice(0, 12).forEach(k => add(k, values[k]));
      parts.push(cu.name || 'Barème perso');
    }

    if (parts.length) { const text = parts.join(' · '); entry.summary.push(label && !text.startsWith(label) ? label + ' : ' + text : text); }
  }

  function buildSession() {
    const byKey = new Map(ctx.students.map(c => [nameKey(c.name), c]));
    const per = new Map();
    db.groups.filter(g => g.carnetClassId === ctx.class.id).forEach(g => {
      (g.sessions || []).forEach(ex => {
        if ((ex.lessonDate || day(ex.createdAt || Date.now())) !== ctx.date) return;
        const label = ex.label || ex.lessonLabel || 'Relevé';
        (ex.students || []).forEach(st => {
          const id = carnetIdFor(st, byKey);
          if (!id) return;
          const entry = per.get(id) || { studentId: id, summary: [], badges: [], details: [] };
          collect(entry, st, label, ex.type);
          per.set(id, entry);
        });
      });
    });
    const entries = [...per.values()].filter(e => e.details.length).map(e => ({
      studentId: e.studentId,
      summary: cut(e.summary.join(' | '), 300),
      badges: [...new Set(e.badges)].slice(0, 6),
      details: e.details.slice(0, 40)
    }));
    return { id: 'demifond-' + ctx.date, title: 'Demi-fond', activity: ctx.activity || 'Demi-fond', date: ctx.date, entries };
  }

  /* ---------- Envoi automatique ---------- */
  function setStatus(text, error) {
    lastStatus = { text, error: !!error };
    const el = document.getElementById('carnetStatus');
    if (el) { el.textContent = text; el.className = 'carnet-status' + (error ? ' carnet-status-error' : ''); }
  }

  async function syncNow() {
    if (!ctx) return;
    const session = buildSession();
    if (!session.entries.length) { setStatus('Carnet : en attente de résultats scannés (' + presents() + ' présents)'); return; }
    try {
      await window.Carnet.saveSession(session);
      const t = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
      setStatus('✓ Carnet à jour · ' + session.entries.length + ' élève' + (session.entries.length > 1 ? 's' : '') + ' · ' + t);
    } catch (error) {
      setStatus('Carnet : envoi impossible (' + error.message + '). Nouvel essai au prochain relevé.', true);
    }
  }

  function scheduleSync() {
    if (!ctx) return;
    clearTimeout(timer);
    timer = setTimeout(syncNow, SYNC_DELAY);
  }

  const presents = () => ctx ? ctx.students.filter(s => s.present).length : 0;

  /* ---------- Barre carnet ---------- */
  function renderBar() {
    let bar = document.getElementById('carnetBar');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'carnetBar';
      bar.innerHTML = '<button type="button" id="carnetBack">← Retour au carnet</button><span id="carnetInfo"></span>' +
        '<span id="carnetStatus" class="carnet-status" role="status"></span>' +
        '<button type="button" id="carnetRefresh">↻ Actualiser l’appel</button><button type="button" id="carnetResend">Renvoyer</button>';
      const style = document.createElement('style');
      style.textContent = '#carnetBar{position:fixed;left:0;right:0;bottom:0;z-index:9999;display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:8px 12px;background:#0f172a;color:#e2e8f0;font:14px system-ui,sans-serif}' +
        '#carnetBar button{padding:6px 10px;border:1px solid #475569;border-radius:8px;background:#1e293b;color:#fff;font:inherit}' +
        '#carnetBar .carnet-status{flex:1;min-width:160px}.carnet-status-error{color:#fca5a5}body{padding-bottom:64px}';
      document.head.appendChild(style);
      document.body.appendChild(bar);
      document.getElementById('carnetBack').onclick = () => window.Carnet.close();
      document.getElementById('carnetRefresh').onclick = () => loadContext(true);
      document.getElementById('carnetResend').onclick = syncNow;
    }
    document.getElementById('carnetInfo').textContent = ctx
      ? ctx.class.name + ' · ' + new Date(ctx.date + 'T12:00:00').toLocaleDateString('fr-FR') + ' · ' + presents() + ' présent' + (presents() > 1 ? 's' : '') +
        (ctx.attendanceSaved ? '' : ' (appel non enregistré : tous comptés présents)')
      : 'Carnet de bord';
    if (lastStatus) setStatus(lastStatus.text, lastStatus.error);
  }

  /* ---------- Démarrage ---------- */
  async function loadContext(manual) {
    try {
      ctx = await window.Carnet.context();
    } catch (error) {
      setStatus('Carnet : ' + error.message, true);
      renderBar();
      return;
    }
    const before = db.groups.length;
    ensureGroup();
    if (db.groups.length !== before || manual) { save(); if (typeof render === 'function') render(); }
    renderBar();
    syncNow(); // envoie aussi ce qui est déjà scanné pour la date du jour
  }

  // Chaque enregistrement de l'application (scan, remplacement, saisie manuelle…) déclenche l'envoi.
  const previousSave = save;
  save = function (...args) {
    const result = previousSave.apply(this, args);
    scheduleSync();
    return result;
  };

  document.addEventListener('visibilitychange', () => { if (!document.hidden && ctx) loadContext(false); });
  const start = () => { renderBar(); loadContext(false); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
