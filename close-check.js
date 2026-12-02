/* close-check.js — "is this order really finished?" before it gets closed.

   Shared by Order Picker and Quick Log (the two places with a Close order
   button). Closing an order still writes only Work_Orders.Status; this file
   just reads the order first and shows what is left undone:

     - spools on the order that aren't recorded as packed yet
       (wound waiting for labels, or still in hank / bagged)
     - lines that were never filled (ordered more than was allocated)
     - lines with no colourway linked
     - payment not recorded (Unpaid / Invoiced / blank)
     - no shipment recorded (no shipped date, tracking or fulfilment)

   The only fix it offers is the safe one: mark the unpacked spools Packed in
   the same write that closes the order. Everything else is a heads-up —
   "Close anyway" is always there, because hand-made or short-shipped orders
   are real.

   Usage:
     const r = await OrderCloseCheck.prompt(workOrderId, 'SV#1105 — DWK');
     r.choice  -> 'cancel' | 'close' | 'pack-close'
     r.packIds -> Lot_Allocations ids to set Packed when choice is 'pack-close'
     r.packedStatus -> the status word to write ('Packed')

   No confirm()/alert(): a native dialog can freeze a Grist widget iframe.   */
(function () {
  const PACKED = 'Packed';
  const UNPAID = /^(|unpaid|invoiced|pending|partially paid|authorized)$/i;
  const SHIPPED = /fulfil|transit|deliver|shipped|out for/i;

  const refId = v => (Array.isArray(v) ? (v[0] === 'R' ? v[1] : 0) : (Number(v) || 0));
  const col = (t, name) => (t && Object.prototype.hasOwnProperty.call(t, name) ? t[name] : null);
  const escH = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  async function safeFetch(name) {
    try { return await grist.docApi.fetchTable(name); } catch (e) { return null; }
  }

  async function check(woId) {
    const [wo, wol, al, rec] = await Promise.all([
      safeFetch('Work_Orders'), safeFetch('Work_Order_Lines'), safeFetch('Lot_Allocations'), safeFetch('Recipes')]);
    const issues = [];
    let packIds = [];
    if (!wo || !wol) return { issues, packIds, error: 'Could not read the order tables.' };

    // --- the order row
    const oi = wo.id.indexOf(woId);
    const get = (name) => { const c = col(wo, name); return c && oi >= 0 ? c[oi] : null; };

    // --- lines on this order (cancelled lines don't count)
    const lineIds = [], needBy = {}, nameBy = {}, noRecipe = [];
    const recName = {};
    if (rec) (rec.id || []).forEach((id, i) => { recName[id] = (col(rec, 'Recipe_Name') || [])[i] || ''; });
    (wol.id || []).forEach((id, i) => {
      if (refId(col(wol, 'Work_Order')[i]) !== woId) return;
      const qs = String((col(wol, 'Queue_Status') || [])[i] || '');
      if (/cancel/i.test(qs)) return;
      const need = Number((col(wol, 'Qty_Needed') || [])[i]) || 0;
      if (need <= 0) return;
      const rid = refId((col(wol, 'Recipe') || [])[i]);
      const sku = (col(wol, 'SKU') || [])[i] || '';
      lineIds.push(id); needBy[id] = need;
      nameBy[id] = (col(wol, 'Display_Name') || [])[i] || recName[rid] || sku || `line ${id}`;
      if (!rid) noRecipe.push(sku || `line ${id}`);
    });
    const lineSet = new Set(lineIds);

    // --- allocations on those lines
    const gotBy = {}, unpacked = { qty: 0, wound: 0, hank: 0, names: new Set() };
    if (al) (al.id || []).forEach((id, i) => {
      const ln = refId(col(al, 'Work_Order_Line')[i]);
      if (!lineSet.has(ln)) return;
      const q = Number(col(al, 'Qty_Spools')[i]) || 0;
      gotBy[ln] = (gotBy[ln] || 0) + q;
      const st = String(col(al, 'Status')[i] || '');
      if (st !== PACKED) {
        packIds.push(id); unpacked.qty += q; unpacked.names.add(nameBy[ln]);
        if (/unwound|hank|bagged|in bin|to wind/i.test(st)) unpacked.hank += q; else unpacked.wound += q;
      }
    });

    if (!lineIds.length) issues.push({ kind: 'warn', text: 'This order has no line items with a quantity.' });

    if (unpacked.qty) {
      const bits = [];
      if (unpacked.wound) bits.push(`${unpacked.wound} wound, waiting for labels / box`);
      if (unpacked.hank) bits.push(`${unpacked.hank} still in hank or bagged`);
      issues.push({ kind: 'fix', text: `<b>${unpacked.qty} spool(s) not marked packed</b> — ${bits.join(', ')}. ` +
        `<span class="cc-names">${escH([...unpacked.names].slice(0, 8).join(', '))}${unpacked.names.size > 8 ? '…' : ''}</span>` });
    }

    let short = 0; const shortNames = [];
    lineIds.forEach(id => { const s = needBy[id] - (gotBy[id] || 0); if (s > 0) { short += s; shortNames.push(`${nameBy[id]} ${s}`); } });
    if (short) issues.push({ kind: 'warn', text: `<b>${short} spool(s) never filled</b> — ordered but nothing allocated. ` +
      `<span class="cc-names">${escH(shortNames.slice(0, 8).join(', '))}${shortNames.length > 8 ? '…' : ''}</span>` });

    if (noRecipe.length) issues.push({ kind: 'warn', text: `<b>${noRecipe.length} line(s) with no colourway linked</b> — ${escH(noRecipe.slice(0, 5).join(', '))}` });

    if (col(wo, 'Payment_Status')) {
      const pay = String(get('Payment_Status') || '');
      if (UNPAID.test(pay.trim())) issues.push({ kind: 'warn', text: `<b>Payment: ${escH(pay || 'not recorded')}</b> — set it on the order (or Refresh from Shopify) if it's been paid.` });
    }

    const shippedDate = get('Shipped_Date'), tracking = get('Tracking_Number'), ful = String(get('Fulfillment_Status') || '');
    if (!shippedDate && !tracking && !SHIPPED.test(ful)) issues.push({ kind: 'warn', text: '<b>No shipment recorded</b> — no shipped date, tracking number or fulfilment status.' });

    return { issues, packIds, packQty: unpacked.qty };
  }

  function injectStyle() {
    if (document.getElementById('cc-style')) return;
    const s = document.createElement('style'); s.id = 'cc-style';
    s.textContent = `
.cc-back{position:fixed;inset:0;background:rgba(0,0,0,.35);z-index:9999;display:flex;align-items:flex-start;justify-content:center;padding:40px 12px;overflow:auto}
.cc-box{background:#fff;color:#222;max-width:520px;width:100%;border-radius:10px;box-shadow:0 10px 40px rgba(0,0,0,.3);padding:16px 18px;font:14px/1.45 system-ui,-apple-system,Segoe UI,sans-serif}
.cc-box h3{margin:0 0 8px;font-size:16px}
.cc-box ul{margin:8px 0 12px;padding-left:0;list-style:none}
.cc-box li{padding:7px 10px;border-radius:6px;margin-bottom:6px;background:#fff7e6;border-left:4px solid #e0a030}
.cc-box li.fix{background:#eef5ff;border-left-color:#3b7dd8}
.cc-box .cc-names{color:#666;font-size:12.5px}
.cc-box .cc-ok{padding:8px 10px;background:#eaf7ee;border-left:4px solid #3a9a5b;border-radius:6px;margin:8px 0 12px}
.cc-btns{display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end}
.cc-btns button{font:inherit;padding:7px 12px;border-radius:6px;border:1px solid #bbb;background:#f6f6f6;cursor:pointer}
.cc-btns button.cc-primary{background:#3b7dd8;border-color:#3b7dd8;color:#fff}
.cc-btns button.cc-danger{background:#fff;border-color:#c0392b;color:#c0392b}
@media (prefers-color-scheme:dark){.cc-box{background:#222;color:#eee}.cc-box li{background:#3a2f1a}.cc-box li.fix{background:#1c2a3d}.cc-box .cc-ok{background:#1d3324}.cc-btns button{background:#333;color:#eee;border-color:#555}.cc-box .cc-names{color:#aaa}}`;
    document.head.appendChild(s);
  }

  async function prompt(woId, label) {
    injectStyle();
    const back = document.createElement('div'); back.className = 'cc-back';
    back.innerHTML = `<div class="cc-box"><h3>Close ${escH(label || 'this order')}?</h3><div>Checking what's left…</div></div>`;
    document.body.appendChild(back);
    const res = await check(woId);
    return new Promise(resolve => {
      const done = (choice) => { back.remove(); resolve({ choice, packIds: choice === 'pack-close' ? res.packIds : [], packedStatus: PACKED }); };
      const box = back.querySelector('.cc-box');
      const list = res.issues.length
        ? `<div>Before closing, this isn't finished:</div><ul>${res.issues.map(x => `<li class="${x.kind}">${x.text}</li>`).join('')}</ul>`
        : `<div class="cc-ok">Everything is packed, filled, paid and shipped. Good to close.</div>`;
      const btns = [];
      btns.push(`<button data-cc="cancel">Cancel</button>`);
      if (res.packIds.length) {
        btns.push(`<button data-cc="close" class="cc-danger">Close anyway</button>`);
        btns.push(`<button data-cc="pack-close" class="cc-primary">Mark ${res.packQty} packed &amp; close</button>`);
      } else {
        btns.push(`<button data-cc="close" class="${res.issues.length ? 'cc-danger' : 'cc-primary'}">${res.issues.length ? 'Close anyway' : 'Close order'}</button>`);
      }
      box.innerHTML = `<h3>Close ${escH(label || 'this order')}?</h3>${res.error ? `<div>${escH(res.error)}</div>` : list}
        <div style="font-size:12.5px;color:#888;margin-bottom:10px">Closing only changes the order's Status. You can reopen it from Order Picker.</div>
        <div class="cc-btns">${btns.join('')}</div>`;
      box.querySelectorAll('[data-cc]').forEach(b => b.addEventListener('click', () => done(b.dataset.cc)));
      back.addEventListener('click', e => { if (e.target === back) done('cancel'); });
    });
  }

  window.OrderCloseCheck = { check, prompt };
})();
