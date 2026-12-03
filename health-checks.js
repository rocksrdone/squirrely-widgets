/* health-checks.js — the data checks from the 2026-12-02 clean-up, run live.

   Read-only. Returns a list of findings for the Day Board's "Data health"
   panel; each says what's wrong, how many, a few examples, and where to fix
   it. Nothing here writes to Grist.

   Checks (worst first):
     - lots that don't add up (Made − to orders − On hand − Written off < 0),
       the same rule as Quick Log → Fix lots
     - lots listing more than they hold, or retail listing hank
     - order lines with more spools recorded than ordered (usually a double
       count), including cancelled lines that still have spools on them
     - closed orders with spools not marked packed
     - spools recorded with no lot; order lines whose order is gone
     - open order lines with no colourway linked
     - open orders still needing spools with no due date
     - open order lines one dye lot could fill right now (info — Stock Pull)

   Uses StockReserve (stock-reserve.js) for the last one when it's loaded.   */
(function (root) {
  const PACKED = /^packed$/i;
  function col(t, cands) {
    const keys = Object.keys(t || {});
    for (const c of cands) {
      const w = c.toLowerCase().replace(/[^a-z0-9]/g, '');
      const k = keys.find(x => x.toLowerCase().replace(/[^a-z0-9]/g, '') === w);
      if (k) return k;
    }
    return null;
  }
  const refId = v => (Array.isArray(v) ? (v[0] === 'R' ? v[1] : 0) : (Number(v) || 0));
  const num = v => Number(v) || 0;
  const examples = (arr, n = 4) => arr.slice(0, n).join(', ') + (arr.length > n ? `, +${arr.length - n} more` : '');

  async function run(docApi) {
    const [lots, al, wol, wo, rec] = await Promise.all(['Production_Lots', 'Lot_Allocations', 'Work_Order_Lines', 'Work_Orders', 'Recipes']
      .map(t => docApi.fetchTable(t)));
    const L = { num: col(lots, ['Lot_Number']), recipe: col(lots, ['Recipe']), made: col(lots, ['Spools_Made']),
      oh: col(lots, ['On_Hand_Spools']), hank: col(lots, ['Hank_Est_Spools']), ven: col(lots, ['Vendor_Stock_Spools']),
      store: col(lots, ['Store_Stock_Spools']), broken: col(lots, ['Broken_Spools']),
      yards: col(lots, ['Total_Yards_Made']), fiber: col(lots, ['Fiber']) };
    const A = { lot: col(al, ['Lot']), qty: col(al, ['Qty_Spools']), status: col(al, ['Status']), line: col(al, ['Work_Order_Line']) };
    const WL = { wo: col(wol, ['Work_Order']), qty: col(wol, ['Qty_Needed']), recipe: col(wol, ['Recipe']), sku: col(wol, ['SKU']), queue: col(wol, ['Queue_Status']) };
    const WO = { num: col(wo, ['Order_Number']), status: col(wo, ['Status']), due: col(wo, ['Due_Date']), cust: col(wo, ['Customer_Name']) };
    const R = { name: col(rec, ['Recipe_Name']) };
    const g = (t, c, i) => (c && t[c] ? t[c][i] : null);

    const orderIdx = {}; (wo.id || []).forEach((id, i) => { orderIdx[id] = i; });
    const orderName = id => { const i = orderIdx[id]; return i == null ? '?' : (g(wo, WO.num, i) || `order ${id}`); };
    const orderStatus = id => { const i = orderIdx[id]; return i == null ? null : String(g(wo, WO.status, i) || ''); };
    const recName = {}; (rec.id || []).forEach((id, i) => { recName[id] = g(rec, R.name, i) || ''; });
    const lineIdx = {}; (wol.id || []).forEach((id, i) => { lineIdx[id] = i; });
    const lineLabel = id => {
      const i = lineIdx[id]; if (i == null) return `line ${id}`;
      return `${orderName(refId(g(wol, WL.wo, i)))} ${recName[refId(g(wol, WL.recipe, i))] || g(wol, WL.sku, i) || ''}`.trim();
    };

    // allocations per lot / per line
    const allocLot = {}, allocLine = {};
    const noLot = [], closedUnpacked = {};
    (al.id || []).forEach((id, i) => {
      const q = num(g(al, A.qty, i)), lot = refId(g(al, A.lot, i)), ln = refId(g(al, A.line, i));
      if (lot) allocLot[lot] = (allocLot[lot] || 0) + q; else noLot.push(id);
      if (ln) allocLine[ln] = (allocLine[ln] || 0) + q;
      const li = lineIdx[ln];
      if (li != null) {
        const w = refId(g(wol, WL.wo, li));
        if (/closed/i.test(orderStatus(w) || '') && !PACKED.test(String(g(al, A.status, i) || ''))) {
          closedUnpacked[w] = (closedUnpacked[w] || 0) + q;
        }
      }
    });

    const out = [];
    const add = (level, count, title, detail, where) => { if (count) out.push({ level, count, title, detail, where }); };

    // lots
    const unbalanced = [], overListed = [];
    (lots.id || []).forEach((id, i) => {
      // Same as Quick Log: a lot with no Spools_Made (and no hank) counts its
      // dyed yardage instead — 100 yd a spool, 150 for E nylon.
      let made = num(g(lots, L.made, i));
      if (!made && !num(g(lots, L.hank, i)) && L.yards) made = Math.round(num(g(lots, L.yards, i)) / (/^(EN|E\s*NYLON)$/i.test(String(g(lots, L.fiber, i) || '').trim()) ? 150 : 100));
      const oh = num(g(lots, L.oh, i)), hank = num(g(lots, L.hank, i)),
        ven = num(g(lots, L.ven, i)), store = num(g(lots, L.store, i)), brk = num(g(lots, L.broken, i));
      const name = `${recName[refId(g(lots, L.recipe, i))] || ''} ${g(lots, L.num, i) || ''}`.trim();
      if (made - (allocLot[id] || 0) - oh - brk < 0) unbalanced.push(name);
      if (oh + hank - ven - store < 0 || store > oh) overListed.push(name);
    });
    add('bad', unbalanced.length, `${unbalanced.length} lot${unbalanced.length === 1 ? '' : 's'} don't add up`,
      examples(unbalanced), 'Quick Log → Fix lots. Check for a double-counted order first (below) — raising Made is often the wrong fix.');
    add('bad', overListed.length, `${overListed.length} lot${overListed.length === 1 ? ' lists' : 's list'} more than ${overListed.length === 1 ? 'it holds' : 'they hold'}`,
      examples(overListed), 'Lot Desk — fix the lot\'s counts.');

    // lines
    const doubled = [], unlinked = [], orphan = [];
    const shortByOrder = {};
    (wol.id || []).forEach((id, i) => {
      const w = refId(g(wol, WL.wo, i)), need = num(g(wol, WL.qty, i)), got = allocLine[id] || 0;
      const cancelled = /cancel/i.test(String(g(wol, WL.queue, i) || ''));
      if (orderIdx[w] == null) { orphan.push(id); return; }
      if (got > (cancelled ? 0 : need)) doubled.push(`${lineLabel(id)} (${got} for ${cancelled ? 0 : need})`);
      const active = /^active$/i.test(orderStatus(w) || '');
      if (active && !cancelled && need > 0) {
        if (!refId(g(wol, WL.recipe, i))) unlinked.push(`${orderName(w)} ${g(wol, WL.sku, i) || ''}`.trim());
        if (got < need) shortByOrder[w] = true;
      }
    });
    add('bad', doubled.length, `${doubled.length} order line${doubled.length === 1 ? ' has' : 's have'} more spools than ordered`,
      examples(doubled, 3), 'Usually the same spools logged twice — remove the extra entry rather than changing the lot.');
    const cu = Object.keys(closedUnpacked);
    add('bad', cu.length, `${cu.length} closed order${cu.length === 1 ? ' has' : 's have'} spools not marked packed`,
      examples(cu.map(w => `${orderName(Number(w))} (${closedUnpacked[w]})`)), 'Reopen and use Close order → Mark packed & close, or ask Claude.');
    add('bad', noLot.length + orphan.length, `${noLot.length + orphan.length} loose record${noLot.length + orphan.length === 1 ? '' : 's'}`,
      [noLot.length ? `${noLot.length} spool entr${noLot.length === 1 ? 'y' : 'ies'} with no lot` : '', orphan.length ? `${orphan.length} order line${orphan.length === 1 ? '' : 's'} with no order` : ''].filter(Boolean).join(' · '),
      'Safe to delete if the order shipped.');
    add('warn', unlinked.length, `${unlinked.length} open line${unlinked.length === 1 ? '' : 's'} with no colourway`,
      examples(unlinked), 'Quick Log → link the recipe. A renamed colourway usually means the Shopify listing still has the old name/SKU.');

    // undated orders still needing spools
    const undated = Object.keys(shortByOrder).map(Number).filter(w => !g(wo, WO.due, orderIdx[w]));
    add('warn', undated.length, `${undated.length} open order${undated.length === 1 ? '' : 's'} with no due date`,
      examples(undated.map(orderName)), 'Order Dashboard → set a due date (new orders default to two weeks).');

    // reservable now
    if (root.StockReserve && root.StockOps) {
      try {
        const st = await root.StockReserve.loadState(docApi);
        const { rows } = root.StockReserve.planPulls(st);
        const sp = rows.reduce((a, r) => a + r.qty, 0);
        add('info', rows.length, `${rows.length} open line${rows.length === 1 ? '' : 's'} could be filled from stock now (${sp} spools)`,
          examples(rows.map(r => `${(r.recipe && r.recipe.name) || '?'} ${r.qty} → ${r.order.number}`), 3), 'Stock Pull → "→ Jobs" to reserve.');
      } catch (e) { /* optional */ }
    }
    return out;
  }

  root.HealthChecks = { run };
})(window);
