// Builds the same data object as update.py, live in the browser, from ESPN's public API.
window.loadNBA = async function (onProgress) {
  const S = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba';
  const W = 'https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba';
  const TEAMS = { LAL: { slug: 'lal', star: '3945274', starName: "לוקה דונצ'יץ'", he: 'לייקרס' },
                  POR: { slug: 'por', star: '4683021', starName: 'דני אבדיה', he: 'בלייזרס' } };
  const WINDOW = 8;
  let done = 0, total = 0;
  const get = async (u) => {
    total++;
    try { const r = await fetch(u, { cache: 'no-store' }); if (!r.ok) throw new Error(r.status); return await r.json(); }
    finally { done++; onProgress && onProgress(done, total); }
  };
  const safe = async (p, d = null) => { try { return await p; } catch (e) { console.warn(e); return d; } };
  const brief = t => ({ abbr: t.abbreviation, name: t.displayName, short: t.shortDisplayName || t.name,
    color: '#' + (t.color || '666666') });

  const ev = e => {
    const c = e.competitions[0], st = c.status.type;
    const sides = c.competitors.map(x => {
      let sc = x.score; if (sc && typeof sc === 'object') sc = sc.displayValue;
      return { ...brief(x.team), home: x.homeAway === 'home', score: sc, winner: x.winner };
    });
    let tv = [];
    for (const b of c.broadcasts || []) tv = tv.concat(b.names || (b.media ? [b.media.shortName] : []));
    const note = (c.notes || []).map(n => n.headline).filter(Boolean).join(' · ');
    return { id: e.id, date: e.date, state: st.state, completed: st.completed, status: st.shortDetail || st.detail,
      sides, venue: (c.venue || {}).fullName, tv: [...new Set(tv)].sort(), note };
  };

  const ymd = d => d.getUTCFullYear() + String(d.getUTCMonth() + 1).padStart(2, '0') + String(d.getUTCDate()).padStart(2, '0');
  const days = []; for (let i = -WINDOW; i <= WINDOW; i++) days.push(ymd(new Date(Date.now() + i * 864e5)));

  const [boards, scheds, standingsRaw, leadersRaw, futures, byAthlete, players] = await Promise.all([
    Promise.all(days.map(d => safe(get(`${S}/scoreboard?dates=${d}`), {}))),
    Promise.all(Object.values(TEAMS).map(t => safe(get(`${S}/teams/${t.slug}/schedule`), {}))),
    safe(get('https://site.api.espn.com/apis/v2/sports/basketball/nba/standings')),
    safe(get('https://site.api.espn.com/apis/site/v3/sports/basketball/nba/leaders')),
    safe(get(`https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba/seasons/${new Date().getMonth() >= 7 ? new Date().getFullYear() + 1 : new Date().getFullYear()}/futures?lang=en&region=us&limit=100`)),
    safe(get(`${W}/statistics/byathlete?isqualified=true&limit=1000&sort=offensive.avgPoints%3Adesc&seasontype=2`)),
    Promise.all(Object.values(TEAMS).map(t => safe(player(t.star), {}))),
  ]);

  async function player(pid) {
    const [ov, gl] = await Promise.all([get(`${W}/athletes/${pid}/overview`), get(`${W}/athletes/${pid}/gamelog`)]);
    const st = ov.statistics || {}, lab = st.labels || [];
    const splits = {}; for (const sp of st.splits || []) splits[sp.displayName] = Object.fromEntries(lab.map((l, i) => [l, sp.stats[i]]));
    const gl_l = gl.labels || [], log = [];
    for (const stype of (gl.seasonTypes || []).slice(0, 1))
      for (const cat of stype.categories || [])
        for (const e of cat.events || []) {
          const m = gl.events[e.eventId] || {};
          log.push({ id: e.eventId, date: m.gameDate, at: m.atVs, opp: (m.opponent || {}).abbreviation, res: m.gameResult,
            score: m.score, s: Object.fromEntries(gl_l.map((l, i) => [l, e.stats[i]])) });
        }
    log.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    const news = (ov.news || []).slice(0, 4).filter(n => n.headline).map(n => ({ t: n.headline, u: ((n.links || {}).web || {}).href }));
    return { season: splits['Regular Season'], career: splits['Career'], log, news };
  }

  const games = {};
  for (const src of [...scheds, ...boards])
    for (const e of (src || {}).events || []) {
      const ab = e.competitions[0].competitors.map(x => x.team.abbreviation);
      if (ab.some(a => TEAMS[a])) { try { games[e.id] = ev(e); } catch (err) { console.warn(err); } }
    }
  const all = Object.values(games).sort((a, b) => a.date.localeCompare(b.date));
  const now = new Date().toISOString();

  const detail = async gid => {
    const s = await get(`${S}/summary?event=${gid}`);
    const out = { box: [], videos: [], recap: null, quarters: [], link: `https://www.espn.com/nba/game/_/gameId/${gid}` };
    for (const p of (s.boxscore || {}).players || []) {
      const blk = p.statistics[0], labels = blk.labels;
      out.box.push({ abbr: p.team.abbreviation, rows: blk.athletes.map(a => (a.didNotPlay || !a.stats || !a.stats.length)
        ? { name: a.athlete.displayName, id: a.athlete.id, starter: a.starter, dnp: a.reason || 'DNP' }
        : { name: a.athlete.displayName, id: a.athlete.id, starter: a.starter, s: Object.fromEntries(labels.map((l, i) => [l, a.stats[i]])) }) });
    }
    for (const x of s.header.competitions[0].competitors)
      out.quarters.push({ abbr: x.team.abbreviation, q: (x.linescores || []).map(l => l.displayValue) });
    for (const v of s.videos || []) { const h = ((v.links || {}).web || {}).href; if (h) out.videos.push({ t: v.headline, d: v.duration, u: h }); }
    out.videos.sort((a, b) => (/highlight/i.test(a.t) ? 0 : 1) - (/highlight/i.test(b.t) ? 0 : 1));
    if ((s.article || {}).headline) out.recap = { t: s.article.headline, d: s.article.description };
    return out;
  };
  const injuries = async (gid, abbr) => {
    const s = await get(`${S}/summary?event=${gid}`), res = [];
    for (const t of s.injuries || []) if (t.team.abbreviation === abbr)
      for (const i of t.injuries || []) {
        const d = i.details || {};
        res.push({ name: i.athlete.displayName, status: i.status,
          detail: [d.side && d.side !== 'Not Specified' ? d.side : '', d.type || ''].filter(Boolean).join(' '), ret: d.returnDate });
      }
    return res;
  };

  const data = { updated: now, live: true, teams: {}, players: {} };
  await Promise.all(Object.entries(TEAMS).map(async ([ab, cfg], i) => {
    const mine = all.filter(g => g.sides.some(s => s.abbr === ab));
    const fin = mine.filter(g => g.completed), live = mine.filter(g => g.state === 'in'),
      up = mine.filter(g => g.state === 'pre' && g.date > now);
    const tinfo = (scheds[i] || {}).team || {};
    const last = fin[fin.length - 1] || null;
    const injGame = up[0] || last;
    const lv = live[0] || null;
    const [det, inj, ldet] = await Promise.all([last ? safe(detail(last.id)) : null, injGame ? safe(injuries(injGame.id, ab), []) : [],
      lv ? safe(detail(lv.id)) : null]);
    data.teams[ab] = { he: cfg.he, name: tinfo.displayName, record: tinfo.recordSummary, standing: tinfo.standingSummary,
      last, detail: det, live: lv, liveDetail: ldet, next: up.slice(0, 4),
      form: fin.slice(-10).map(g => ({ id: g.id, date: g.date, sides: g.sides })), injuries: inj || [] };
    data.players[cfg.star] = { team: ab, he: cfg.starName, ...(players[i] || {}) };
  }));

  data.standings = [];
  for (const c of (standingsRaw || {}).children || []) {
    const rows = c.standings.entries.map(e => {
      const s = {}; for (const x of e.stats) { s[x.name] = x.displayValue; if (x.summary) s[x.type || x.name] = x.summary; }
      return { abbr: e.team.abbreviation, seed: parseInt(s.playoffSeed || 99), w: s.wins, l: s.losses, pct: s.winPercent,
        gb: s.gamesBehind, strk: s.streak, l10: s['Last Ten Games'] || s.lasttengames, diff: s.differential };
    }).sort((a, b) => a.seed - b.seed);
    data.standings.push({ name: /East/.test(c.name) ? 'מזרח' : 'מערב', rows });
  }
  const CATS = [['pointsPerGame', 'נקודות'], ['reboundsPerGame', 'ריבאונדים'], ['assistsPerGame', 'אסיסטים'], ['stealsPerGame', 'חטיפות'],
    ['blocksPerGame', 'חסימות'], ['3PointsMadePerGame', 'שלשות למשחק'], ['fieldGoalPercentage', '% מהשדה']];
  const cats = {}; for (const c of ((leadersRaw || {}).leaders || {}).categories || []) cats[c.name] = c;
  data.leaders = CATS.filter(([k]) => cats[k]).map(([k, he]) => ({ key: k, he,
    list: cats[k].leaders.map((l, i) => ({ rank: i + 1, name: l.athlete.displayName, id: l.athlete.id,
      team: (l.team || l.athlete.team || {}).abbreviation, v: l.displayValue })) }));
  // MVP race from the betting odds ESPN publishes (lower odds = higher place; equal odds share a place).
  data.mvp = null;
  const mvpF = ((futures || {}).items || []).find(f => /Regular Season MVP/i.test(f.name || ''));
  const book = mvpF && (mvpF.futures || [])[0];
  if (book && book.books && book.books.length) {
    const prob = v => { v = parseInt(v, 10); return v > 0 ? 100 / (v + 100) : -v / (-v + 100); };
    const rows = book.books.map(b => ({ id: ((b.athlete || {}).$ref || '').match(/athletes\/(\d+)/)?.[1], odds: b.value, p: prob(b.value),
      ref: ((b.athlete || {}).$ref || '').replace('http://', 'https://') })).filter(r => r.id && !isNaN(r.p)).sort((a, b) => b.p - a.p);
    rows.forEach(r => { r.rank = 1 + rows.filter(x => x.p > r.p).length; });
    const want = rows.filter((r, i) => i < 5 || Object.values(TEAMS).some(t => t.star === r.id));
    await Promise.all(want.map(async r => { const a = await safe(get(r.ref)); r.name = a ? a.displayName : r.id; }));
    data.mvp = { n: rows.length, book: (book.provider || {}).name, list: want.map(({ ref, ...r }) => r) };
  }
  // Every qualified player's season averages, so the page can rank anyone in any stat.
  const RK = { PTS: 'offensive.avgPoints', REB: 'general.avgRebounds', AST: 'offensive.avgAssists', STL: 'defensive.avgSteals',
    BLK: 'defensive.avgBlocks', 'FG%': 'offensive.fieldGoalPct', '3P%': 'offensive.threePointFieldGoalPct',
    'FT%': 'offensive.freeThrowPct', MIN: 'general.avgMinutes', '3PM': 'offensive.avgThreePointFieldGoalsMade', TO: 'offensive.avgTurnovers',
    fgm: 'offensive.avgFieldGoalsMade', ftm: 'offensive.avgFreeThrowsMade' };
  data.pool = [];
  if (byAthlete && byAthlete.athletes) {
    const idx = {}; for (const c of byAthlete.categories || []) idx[c.name] = c.names;
    const val = (a, path) => { const [cat, nm] = path.split('.'); const c = a.categories.find(x => x.name === cat);
      const i = (idx[cat] || []).indexOf(nm); return c && i >= 0 ? parseFloat(c.totals[i]) : NaN; };
    data.pool = byAthlete.athletes.map(a => {
      const r = { id: a.athlete.id, n: a.athlete.displayName, t: a.athlete.teamShortName };
      for (const [k, path] of Object.entries(RK)) r[k] = val(a, path);
      return r;
    });
  }
  data.ranks = {};
  for (const cfg of Object.values(TEAMS)) {
    const r = { n: data.pool.length };
    for (const k of window.NBA_STATS) { const b = window.nbaBoard(data.pool, k); const me = b.list.find(x => x.id === cfg.star); if (me) r[k] = me.rank; }
    data.ranks[cfg.star] = r;
  }
  return data;
};

// Stats that can be ranked, and the NBA's minimums for the percentages (per game, over a full season).
window.NBA_STATS = ['PTS', 'REB', 'AST', 'STL', 'BLK', 'FG%', '3P%', 'FT%', 'MIN', '3PM', 'TO'];
window.NBA_MIN = { 'FG%': ['fgm', 300 / 82], '3P%': ['3PM', 82 / 82], 'FT%': ['ftm', 125 / 82] };
// Sorted board for one stat: highest first, equal values share a place.
window.nbaBoard = function (pool, k) {
  const m = window.NBA_MIN[k];
  const list = pool.filter(p => !isNaN(p[k]) && (!m || p[m[0]] >= m[1])).sort((a, b) => b[k] - a[k]);
  list.forEach((p, i) => { p = list[i]; list[i] = { ...p, rank: i && p[k] === list[i - 1][k] ? list[i - 1].rank : i + 1 }; });
  return { list, min: m };
};
