/* stock-reserve.js — fill order lines from stock, one dye lot per line.

   Shared by Stock Pull (the screen), Order Picker (auto-reserve right after
   "Refresh from Shopify" brings in new orders) and Day Board (the count of
   lines that could be filled now). One copy of the rules, so the three never
   disagree:

     - a line is only offered stock when ONE lot covers the whole shortfall —
       spools from two dye lots can differ in colour, so a line stock can only
       partly fill is left to be dyed fresh, all together;
     - within that lot, back stock (held, not listed) goes before vendor-listed
       stock; retail-listed spools are never offered;
     - hank counts as well as wound (it's wound for the order on the way —
       Wind & Box lists it); wound spools are taken first, as stockMove does;
     - stock is shared out soonest-due first, oldest lot first;
     - a line marked Make_Fresh is never offered stock.

   Needs stock-ops.js (StockOps) loaded first.                               */
(function (root) {
  const SO = () => root.StockOps;

  function col(t, cands) {
    const keys = Object.keys(t || {});
    for (const c of cands) {
      const w = c.toLowerCase().replace(/[^a-z0-9]/g, '');
      const k = keys.find(x => x.toLowerCase().replace(/[^a-z0-9]/g, '') === w);
      if (k) return k;
    }
    return null;
  }

  /* Everything planning and reserving need, read once. */
  async function loadState(docApi) {
    const [data, allocT, lotsT, wolT] = await Promise.all([
      SO().load(docApi), docApi.fetchTable('Lot_Allocations'), docApi.fetchTable('Production_Lots'),
      docApi.fetchTable('Work_Order_Lines'),
    ]);
    const A = {
      lot: col(allocT, ['Lot']), qty: col(allocT, ['Qty_Spools']), status: col(allocT, ['Status']),
      line: col(allocT, ['Work_Order_Line']), customer: col(allocT, ['Customer']),
      bin: col(allocT, ['Order_Bin']), source: col(allocT, ['Stock_Source']),
    };
    const C2 = SO().stock2Cols(lotsT);
    const lotRow = {};
    (lotsT.id || []).forEach((id, i) => { lotRow[id] = SO().stock2Row(lotsT, C2, i); });
    const seen = new Set((allocT[A.status] || []).map(String));
    const woundStatus = ['Wound - Needs Labels', 'Wound'].find(v => seen.has(v)) || SO().ORDER_STATUS_WOUND;
    return { data, allocT, lotsT, wolT, A, C2, lotRow, woundStatus };
  }

  /* Pull plan for every line still short. Returns { rows, noStock } where each
     row is { kind:'pull', src, key, line, order, recipe, take:[...], qty,
     short, hankQty }. `onlyLines` (a Set of line ids) limits the plan to those
     lines but still shares stock out in the same order, so an older line that
     is due sooner keeps its claim. */
  function planPulls(st, onlyLines) {
    const D = st.data, rows = [];
    let noStock = 0;
    const pool = {};
    D.lots.forEach(l => {
      const r = st.lotRow[l.id]; if (!r || !l.recipe || !l.recipe.id) return;
      const held = r.onHand + r.hank;
      pool[l.id] = { lot: l, wound: r.onHand, gen: Math.max(0, held - r.vendor - r.store), ven: Math.max(0, Math.min(r.vendor, held)) };
    });
    const lotsFor = {};
    Object.values(pool).forEach(x => { if (x.gen + x.ven > 0) (lotsFor[x.lot.recipe.id] = lotsFor[x.lot.recipe.id] || []).push(x); });
    Object.values(lotsFor).forEach(a => a.sort((x, y) => (x.lot.date || 0) - (y.lot.date || 0) || x.lot.id - y.lot.id));
    Object.entries(D.linesByRecipe).forEach(([rid, list]) => {
      const lots = lotsFor[rid] || [];
      list.forEach(line => {
        if (line.makeFresh) return;
        const want = line.short;
        const x = lots.find(c => c.gen + c.ven >= want);
        if (!x) { if (!onlyLines || onlyLines.has(line.lineId)) noStock++; return; }
        const g = Math.min(want, x.gen), v = want - g;
        x.gen -= g; x.ven -= v;
        if (onlyLines && !onlyLines.has(line.lineId)) {   // still claims its stock, just isn't returned
          x.wound -= Math.min(x.wound, want);
          return;
        }
        const take = [];
        [['general', g], ['vendor', v]].forEach(([src, n]) => {
          if (!n) return;
          const w = Math.min(n, x.wound); x.wound -= w;
          const base = { lotId: x.lot.id, lotNumber: x.lot.lotNumber, bin: x.lot.binCode || '', src };
          if (w) take.push(Object.assign({}, base, { qty: w, hank: false }));
          if (n - w) take.push(Object.assign({}, base, { qty: n - w, hank: true }));
        });
        rows.push({ kind: 'pull', src: v ? 'vendor' : 'general', key: 'p' + line.lineId, line, order: line.order,
          recipe: D.recipes[rid], take, qty: want, short: want,
          hankQty: take.filter(t => t.hank).reduce((a, t) => a + t.qty, 0) });
      });
    });
    return { rows, noStock };
  }

  /* Grist actions for a set of pull rows. toJobs = reserve without boxing
     (the Jobs list shows them to pull); otherwise they go straight into the
     order's box. Returns { acts, lotDelta, names, spools } — the lot stock
     moves are added by reserve(), after the stale-lot check. */
  function pullActions(st, rows, toJobs) {
    const A = st.A, acts = [], lotDelta = {}, names = {};
    let spools = 0;
    rows.forEach(r => {
      if (r.kind !== 'pull') return;
      const code = SO().orderBinCode(r.order.customerCode, r.order.number);
      let want = r.qty;
      for (const t of r.take) {
        if (want <= 0) break;
        const n = Math.min(want, t.qty);
        const f = { [A.lot]: t.lotId, [A.qty]: n, [A.line]: r.line.lineId };
        if (A.status) f[A.status] = t.hank ? SO().ORDER_STATUS_HANK : st.woundStatus;
        if (A.customer && r.order.customerId) f[A.customer] = r.order.customerId;
        if (A.source) f[A.source] = t.src === 'vendor' ? 'Vendor' : 'General';
        if (A.bin && code && !toJobs) f[A.bin] = code;
        acts.push(['AddRecord', 'Lot_Allocations', null, f]);
        const d = lotDelta[t.lotId] = lotDelta[t.lotId] || { general: 0, vendor: 0 };
        d[t.src === 'vendor' ? 'vendor' : 'general'] += n;
        names[t.lotId] = t.lotNumber;
        want -= n; spools += n;
      }
    });
    return { acts, lotDelta, names, spools };
  }

  /* Check the lots haven't moved since loading, add the stock moves, write.
     `extraActs` go in the same write (Stock Pull's box-only updates).
     Returns { ok, spools, stale:[lot numbers] }. */
  async function reserve(docApi, st, rows, toJobs, extraActs) {
    const p = pullActions(st, rows, toJobs);
    const acts = (extraActs || []).concat(p.acts);
    if (!acts.length) return { ok: true, spools: 0, stale: [] };
    const lotIds = Object.keys(p.lotDelta).map(Number);
    if (lotIds.length) {
      const before = {}; lotIds.forEach(id => { before[id] = st.lotRow[id]; });
      const stale = await SO().staleLots(docApi, st.C2, lotIds, before, p.names);
      if (stale.length) return { ok: false, spools: 0, stale };
      lotIds.forEach(id => {
        const row = Object.assign({}, st.lotRow[id]), fields = {};
        ['vendor', 'general'].forEach(w => { if (p.lotDelta[id][w]) Object.assign(fields, SO().stockMove(row, st.C2, w, -p.lotDelta[id][w]).fields); });
        acts.push(['UpdateRecord', 'Production_Lots', id, fields]);
      });
    }
    await docApi.applyUserActions(acts);
    return { ok: true, spools: p.spools, stale: [] };
  }

  root.StockReserve = { loadState, planPulls, pullActions, reserve };
})(window);
