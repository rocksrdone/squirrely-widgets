/* prep-bins.js — which prep bin holds which pot, and where every dye is.

   The prep station is 3 rows x 4 bins, each with a front and a back half:
   P-A1 front … P-C4 front, then P-A1 back … P-C4 back. Fronts fill first.

   Bins are SAVED, not worked out. Prep_Bins has one row per pot that owns a
   bin (State Planned -> Prepped -> Done). Re-running Set Workday keeps every
   pot's bin and gives a new or pulled-forward pot the next EMPTY bin, so
   nothing already on the shelf moves. A bin is free again once its row is
   Done (or removed while still only Planned).

   Dyes: every pot needs some jars and/or powders. One jar, one powder tub —
   each sits in ONE bin at a time. Prep_Bin_Items records where a container
   was actually put (one row per dye+kind, pointing at the bin holding it).
   Until it is put somewhere, it belongs in the first bin (in running order)
   that needs it. When that pot is done, the container moves on to the next
   bin that needs it, or goes back to the shelf.

   Shared by Set Workday (batch-planner), Print Day, Batch Assignment, the
   Recipe Card and the Prep Bins tablet page. */
(function (root) {
  'use strict';

  const ROWS = 'ABC', COLS = 4, SIDES = ['front', 'back'];
  const ORDER = [];
  SIDES.forEach(s => { for (const r of ROWS) for (let c = 1; c <= COLS; c++) ORDER.push(`P-${r}${c} ${s}`); });
  const RANK = {}; ORDER.forEach((c, i) => { RANK[c] = i; });

  const refId = v => (typeof v === 'number' ? v || null : Array.isArray(v) ? (v[0] === 'R' ? v[1] : null) : null);
  const refList = v => (Array.isArray(v) && v[0] === 'L' ? v.slice(1) : []);
  const arr = (t, c) => (t && Array.isArray(t[c]) ? t[c] : []);
  const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const nowSec = () => Math.floor(Date.now() / 1000);
  function todaySec() { const d = new Date(); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 1000; }

  function normCode(raw) {
    const m = String(raw || '').trim().toUpperCase().match(/^P-?\s*([A-C])\s*([1-4])\s*(F|FRONT|B|BACK)?$/);
    if (!m) return String(raw || '').trim();
    return `P-${m[1]}${m[2]} ${m[3] && m[3][0] === 'B' ? 'back' : 'front'}`;
  }

  async function load(docApi, opts) {
    opts = opts || {};
    const get = t => docApi.fetchTable(t).catch(() => null);
    const [pb, pbi, rec, comp, dyes, stk, lines, wos, custs] = await Promise.all([
      get('Prep_Bins'), get('Prep_Bin_Items'), get('Recipes'), get('Recipe_Dye_Components'),
      get('Dyes'), get('Dye_Stock'), get('Work_Order_Lines'), get('Work_Orders'), get('Customers'),
    ]);
    if (!pb) throw new Error('Prep_Bins table not found');
    const mix = opts.mix || (root.DyeMix ? await root.DyeMix.load(docApi) : null);

    const S = { bins: [], byId: {}, items: [], recipes: {}, comps: {}, dyes: {}, jars: {}, mix,
                lineInfo: {}, ok: true };

    (rec && rec.id || []).forEach((id, i) => {
      S.recipes[id] = {
        id, name: String(arr(rec, 'Recipe_Name')[i] || ''), sku: String(arr(rec, 'SKU_Base')[i] || ''),
        photo: String(arr(rec, 'Photo_Finished')[i] || ''), fiber: String(arr(rec, 'Fiber_Type')[i] || ''),
      };
    });
    (dyes && dyes.id || []).forEach((id, i) => {
      S.dyes[id] = {
        id, name: String(arr(dyes, 'Dye_Name')[i] || ''), brand: String(arr(dyes, 'Brand')[i] || ''),
        hex: String(arr(dyes, 'Swatch_Hex')[i] || ''), shelf: num(arr(dyes, 'Shelf_Life_days_')[i]),
      };
    });
    (stk && stk.id || []).forEach((id, i) => {
      const d = refId(arr(stk, 'Dye')[i]);
      if (!d) return;
      const j = { id, qty: num(arr(stk, 'Quantity_mL')[i]), mixed: num(arr(stk, 'Mixed_Date')[i]),
                  bin: String(arr(stk, 'Bin_Location')[i] || '').trim() };
      const cur = S.jars[d];
      // One jar per dye is the rule; if two rows exist, the newest with dye in it wins.
      if (j.qty > 0 && (!cur || j.mixed > cur.mixed)) S.jars[d] = j;
    });
    (comp && comp.id || []).forEach((id, i) => {
      const r = refId(arr(comp, 'Recipe')[i]);
      const d = refId(arr(comp, 'Dye_Name')[i]);
      if (!r || !d) return;
      (S.comps[r] = S.comps[r] || []).push({
        dyeId: d, isPowder: !!arr(comp, 'Is_Powder')[i], mode: String(arr(comp, 'Measure_Mode')[i] || ''),
        step: num(arr(comp, 'Step_Number')[i]),
      });
    });
    Object.values(S.comps).forEach(a => a.sort((x, y) => (x.step || 99) - (y.step || 99)));

    const custCode = {};
    (custs && custs.id || []).forEach((id, i) => { custCode[id] = String(arr(custs, 'Code')[i] || ''); });
    const woInfo = {};
    (wos && wos.id || []).forEach((id, i) => {
      woInfo[id] = { num: String(arr(wos, 'Order_Number')[i] || ''), cust: custCode[refId(arr(wos, 'Customer')[i])] || '',
                     custName: String(arr(wos, 'Customer_Name')[i] || '') };
    });
    (lines && lines.id || []).forEach((id, i) => {
      const wo = woInfo[refId(arr(lines, 'Work_Order')[i])] || {};
      S.lineInfo[id] = { order: wo.num || '', cust: wo.cust || '', custName: wo.custName || '',
                         qty: num(arr(lines, 'Qty_Needed')[i]) };
    });

    (pb.id || []).forEach((id, i) => {
      const b = {
        id, bin: normCode(arr(pb, 'Bin')[i]), recipeId: refId(arr(pb, 'Recipe')[i]),
        lines: refList(arr(pb, 'Lines')[i]), spools: num(arr(pb, 'Spools')[i]),
        planDate: num(arr(pb, 'Plan_Date')[i]), seq: num(arr(pb, 'Sequence')[i]),
        state: String(arr(pb, 'State')[i] || 'Planned'), created: num(arr(pb, 'Created_At')[i]),
        prepped: num(arr(pb, 'Prepped_At')[i]), done: num(arr(pb, 'Done_At')[i]),
        note: String(arr(pb, 'Note')[i] || ''),
      };
      S.bins.push(b); S.byId[id] = b;
    });
    (pbi && pbi.id || []).forEach((id, i) => {
      S.items.push({ id, binRowId: refId(arr(pbi, 'Prep_Bin')[i]), dyeId: refId(arr(pbi, 'Dye')[i]),
                     kind: String(arr(pbi, 'Kind')[i] || 'Jar'), placedAt: num(arr(pbi, 'Placed_At')[i]) });
    });
    index(S);
    return S;
  }

  function index(S) {
    S.active = S.bins.filter(b => b.state !== 'Done')
      .sort((a, b) => (a.planDate - b.planDate) || (a.seq - b.seq) || (a.id - b.id));
    S.byRecipe = {}; S.byCode = {};
    S.active.forEach(b => {
      if (b.recipeId && !S.byRecipe[b.recipeId]) S.byRecipe[b.recipeId] = b;
      if (b.bin) S.byCode[b.bin] = b;
    });
  }

  /* What a pot needs to have with it: [{dyeId, kind:'Jar'|'Powder', why}]. */
  function needsFor(S, recipeId) {
    const out = [], seen = new Set();
    const add = (dyeId, kind, why) => {
      const k = dyeId + '|' + kind;
      if (!dyeId || seen.has(k) || !S.dyes[dyeId]) return;
      seen.add(k); out.push({ dyeId, kind, why: why || '' });
    };
    const jar = id => S.jars[id];
    const expired = id => {
      const j = jar(id), d = S.dyes[id];
      return !!(j && d && d.shelf > 0 && j.mixed && (nowSec() - j.mixed) / 86400 > d.shelf);
    };
    (S.comps[recipeId] || []).forEach(c => {
      const id = c.dyeId;
      if (c.isPowder || /powder/i.test(c.mode)) { add(id, 'Powder', 'recipe uses powder'); return; }
      const isMix = S.mix && root.DyeMix && root.DyeMix.isMix(S.mix, id);
      if (isMix) {
        if (jar(id)) add(id, 'Jar');
        root.DyeMix.expand(S.mix, id).forEach(p => {
          if (p.isMix) return;
          const info = S.mix.mixInfo[p.parentMix] || {};
          if (jar(p.dyeId)) add(p.dyeId, 'Jar', 'for a custom mix');
          if (info.alwaysPowder !== false || info.form === 'Dry' || !jar(p.dyeId)) add(p.dyeId, 'Powder', 'for a custom mix');
        });
        return;
      }
      if (jar(id)) {
        add(id, 'Jar');
        if (expired(id)) add(id, 'Powder', 'jar past shelf life — remake');
      } else add(id, 'Powder', 'no jar — mix fresh');
    });
    return out;
  }

  /* Where each container is, and what each active bin holds or waits for. */
  function layout(S) {
    const activeIds = new Set(S.active.map(b => b.id));
    const placed = {};                         // key -> {binRow, itemId, at}
    S.items.forEach(it => {
      if (!activeIds.has(it.binRowId)) return; // left in a finished bin: stale
      placed[it.dyeId + '|' + it.kind] = { bin: S.byId[it.binRowId], itemId: it.id, at: it.placedAt };
    });
    const containers = {};                     // key -> {dyeId, kind, owner, placed, users:[bin]}
    const perBin = {};
    S.active.forEach(b => {
      const needs = needsFor(S, b.recipeId);
      perBin[b.id] = needs.map(n => {
        const k = n.dyeId + '|' + n.kind;
        let c = containers[k];
        if (!c) {
          c = containers[k] = { key: k, dyeId: n.dyeId, kind: n.kind, why: n.why, users: [],
                                placed: placed[k] || null, owner: placed[k] ? placed[k].bin : b };
        }
        c.users.push(b);
        return { ...n, key: k, c };
      });
    });
    return { containers, perBin };
  }

  /* One line for "where is it" — used everywhere so the wording matches. */
  function describe(S, need, bin) {
    const c = need.c, d = S.dyes[need.dyeId] || {};
    const home = need.kind === 'Jar' ? ((S.jars[need.dyeId] || {}).bin || 'jar with no shelf bin') : powderBoxOf(d);
    if (c.placed) {
      if (c.placed.bin === bin) return { state: 'here', text: `in this bin`, home };
      return { state: 'elsewhere', text: `already in ${c.placed.bin.bin || 'a bin'}`, where: c.placed.bin, home };
    }
    if (c.owner === bin) return { state: 'todo', text: `to put here — from ${home}`, home };
    return { state: 'shared', text: `goes in ${c.owner.bin || '?'} first — shared`, where: c.owner, home };
  }

  function powderBoxOf(d) {
    if (root.PowderBoxes && d && d.name) {
      const bx = root.PowderBoxes.powderBox(d.name, d.brand);
      if (bx) return `powder box ${bx.num}`;
    }
    return 'powder shelf';
  }

  function nextFree(S, taken) {
    const used = new Set(S.active.map(b => b.bin).filter(Boolean));
    (taken || []).forEach(c => used.add(c));
    return ORDER.find(c => !used.has(c)) || '';
  }

  /* Set Workday. jobs: [{recipeId, lineIds, spools}] in running order.
     stillQueued: Set of recipe ids that still have dyeing left at all (any day).
     Returns { actions, binByRecipe, kept, added, freed, held }. */
  function planActions(S, jobs, planDate, stillQueued) {
    const actions = [], binByRecipe = {}, taken = [];
    const inPlan = new Set();
    let kept = 0, added = 0, freed = 0, held = 0, full = 0;
    const now = nowSec();

    jobs.forEach((j, idx) => {
      inPlan.add(j.recipeId);
      const row = S.byRecipe[j.recipeId];
      const fields = { Plan_Date: planDate, Sequence: idx + 1, Spools: j.spools || 0,
                       Lines: ['L'].concat(j.lineIds || []) };
      if (row) {
        actions.push(['UpdateRecord', 'Prep_Bins', row.id, fields]);
        binByRecipe[j.recipeId] = row.bin; kept++;
        return;
      }
      const code = nextFree(S, taken);
      if (!code) full++;
      taken.push(code);
      actions.push(['AddRecord', 'Prep_Bins', null, Object.assign({ Bin: code, Recipe: j.recipeId, State: 'Planned', Created_At: now }, fields)]);
      binByRecipe[j.recipeId] = code; added++;
    });

    S.active.forEach(b => {
      if (inPlan.has(b.recipeId)) return;
      const hasItems = S.items.some(it => it.binRowId === b.id);
      if (stillQueued && b.recipeId && !stillQueued.has(b.recipeId)) {
        // Nothing left to dye for it — the pot was done. Free the bin properly.
        actions.push(...finishActions(S, b.id).actions); freed++;
      } else if (b.state === 'Planned' && !hasItems) {
        actions.push(['RemoveRecord', 'Prep_Bins', b.id]); freed++;
      } else held++;                           // physically prepped: leave it be
    });
    return { actions, binByRecipe, kept, added, freed, held, full };
  }

  /* Pot done: free the bin, pass its jars/powders on to the next bin that
     needs them, and list what goes back to the shelf. */
  function finishActions(S, binRowId) {
    const b = S.byId[binRowId];
    const actions = [['UpdateRecord', 'Prep_Bins', binRowId, { State: 'Done', Done_At: nowSec() }]];
    const moved = [], back = [];
    if (!b) return { actions, moved, back };
    const later = S.active.filter(x => x.id !== b.id);
    S.items.filter(it => it.binRowId === b.id).forEach(it => {
      const nxt = later.find(x => needsFor(S, x.recipeId).some(n => n.dyeId === it.dyeId && n.kind === it.kind));
      if (nxt) { actions.push(['UpdateRecord', 'Prep_Bin_Items', it.id, { Prep_Bin: nxt.id }]); moved.push({ it, to: nxt }); }
      else { actions.push(['RemoveRecord', 'Prep_Bin_Items', it.id]); back.push(it); }
    });
    return { actions, moved, back };
  }

  function placeAction(binRowId, dyeId, kind) {
    return ['AddRecord', 'Prep_Bin_Items', null, { Prep_Bin: binRowId, Dye: dyeId, Kind: kind, Placed_At: nowSec() }];
  }

  /* Recipe card / Batch Assignment: this recipe's bin and where its dyes are. */
  function forRecipe(S, recipeId) {
    const bin = S.byRecipe[recipeId] || null;
    if (!bin) return null;
    const L = layout(S);
    const needs = (L.perBin[bin.id] || []).map(n => ({ ...n, where: describe(S, n, bin), dye: S.dyes[n.dyeId] }));
    return { bin, needs };
  }

  /* After this recipe's pot, where should a container go? (next active bin needing it) */
  function nextHolder(S, recipeId, dyeId, kind) {
    const me = S.byRecipe[recipeId];
    const after = me ? S.active.slice(S.active.indexOf(me) + 1) : S.active;
    return after.find(x => needsFor(S, x.recipeId).some(n => n.dyeId === dyeId && (!kind || n.kind === kind))) || null;
  }

  root.PrepBins = { ORDER, RANK, normCode, load, index, needsFor, layout, describe, powderBoxOf, nextFree,
                    planActions, finishActions, placeAction, forRecipe, nextHolder, todaySec, nowSec };
})(typeof window !== 'undefined' ? window : globalThis);
