/* powder-boxes.js — where a dye's POWDER lives on the powder shelf.

   The powder shelf is boxes by the FIRST LETTER of the dye name, split by
   company where a letter has a lot of dyes ("C · CC", "C · Pro" …) and one
   box for every company where it doesn't ("L · all"). Each box has a number,
   in shelf order (top shelf left to right, then the next shelf down), so a
   sheet can say "box 9 — C · Pro" and the numbers run in the order you walk.

   Each box also has a Grist code in Dye Powder's DP- format — the letters,
   plus 1, 2 … where a letter is split: DP-C1 … DP-C4, DP-HI, DP-QR2. That is
   what Dye_Powder.Box stores.

   This list IS the shelf. When a box is relabelled or split, change it here
   and every sheet follows. Companies on the labels: CC (Country Classics),
   Dh (Dharma), Pro (PRO Chemical), Jaq (Jacquard — "J" in Grist).
   PF has no box of its own and is filed with Pro. A company not on a split
   letter's labels (a Jacquard D, say) goes to that letter's first box and is
   flagged "check", so nobody is sent to a box that doesn't exist.
   U has no box on the shelf; it is filed with V ("U–V · all").

   Shared by Print Day (powder pull sheet) and Dye Powder. */
(function (root) {
  // [number, letters, companies or null for "all"]
  const BOXES = [
    [1, 'A', ['CC', 'Dh']], [2, 'A', ['Pro', 'Jaq']],
    [3, 'B', ['CC']], [4, 'B', ['Dh']], [5, 'B', ['Pro']], [6, 'B', ['Jaq']],
    [7, 'C', ['CC']], [8, 'C', ['Dh']], [9, 'C', ['Pro']], [10, 'C', ['Jaq']],
    [11, 'D', ['CC', 'Dh']], [12, 'D', ['Pro']],
    [13, 'E', ['Jaq']], [14, 'E', ['CC', 'Dh', 'Pro']],
    [15, 'F', ['Dh']], [16, 'F', ['Jaq']], [17, 'F', ['CC', 'Pro']],
    [18, 'G', ['CC', 'Dh', 'Pro']], [19, 'G', ['Jaq']],
    [20, 'HI', null], [21, 'JK', null], [22, 'L', null],
    [23, 'M', ['CC', 'Pro']], [24, 'M', ['Dh', 'Jaq']],
    [25, 'N', null], [26, 'O', null],
    [27, 'P', ['CC', 'Pro']], [28, 'P', ['Dh']], [29, 'P', ['Jaq']],
    [30, 'QR', ['CC', 'Pro']], [31, 'QR', ['Dh', 'Jaq']],
    [32, 'S', ['CC']], [33, 'S', ['Pro']], [34, 'S', ['Dh']], [35, 'S', ['Jaq']],
    [36, 'T', ['CC', 'Pro']], [37, 'T', ['Dh']], [38, 'T', ['Jaq']],
    [39, 'UV', null]  /* box is labelled "V all" — U dyes go in it too */, [40, 'WXYZ', null],
  ];
  const COMPANY = { CC: 'CC', DH: 'Dh', PRO: 'Pro', J: 'Jaq', JAQ: 'Jaq', JACQUARD: 'Jaq', PF: 'Pro' };

  /* Same rule as Dye Powder's dyeLetter(): a name that still starts with its
     brand ("Pro 370 Rhodamine Red WF") files under the colour, not P. */
  const BRAND_TOKEN = /^(pro|cc|dh|pf|j|x)\b[\s.\-]*\d*[a-z]?[\s.\-]*/i;
  function firstLetter(name) {
    const s = String(name || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim()
      .replace(BRAND_TOKEN, '').replace(/^[^A-Za-z]+/, '').toUpperCase();
    return /^[A-Z]/.test(s) ? s[0] : '';
  }

  const codeOf = {}, byCode = {};
  BOXES.forEach(b => {
    const same = BOXES.filter(x => x[1] === b[1]);
    codeOf[b[0]] = 'DP-' + b[1] + (same.length > 1 ? String(same.indexOf(b) + 1) : '');
    byCode[codeOf[b[0]]] = b;
  });
  const CODES = BOXES.map(b => codeOf[b[0]]);

  function lettersLabel(l) { return l.length > 2 ? l[0] + '–' + l[l.length - 1] : l.split('').join('–'); }
  function boxLabel(b) { return `${lettersLabel(b[1])} · ${b[2] ? b[2].join('/') : 'all'}`; }

  /* → { num, label, code, check } or null when the name has no letter. */
  function powderBox(dyeName, brand) {
    const L = firstLetter(dyeName);
    if (!L) return null;
    const co = COMPANY[String(brand || '').trim().toUpperCase()] || String(brand || '').trim();
    const forLetter = BOXES.filter(b => b[1].includes(L));
    if (!forLetter.length) return null;
    let hit = forLetter.find(b => !b[2] || b[2].includes(co));
    let check = false;
    if (!hit) { hit = forLetter[0]; check = true; }
    return { num: hit[0], label: boxLabel(hit), code: codeOf[hit[0]], check };
  }
  /* For a stored code (DP-C3): its number and painted label, or null. */
  function describe(code) {
    const b = byCode[String(code || '').trim().toUpperCase()];
    return b ? { num: b[0], label: boxLabel(b), code: codeOf[b[0]] } : null;
  }

  root.PowderBoxes = { BOXES, CODES, powderBox, describe, boxLabel, firstLetter };
})(typeof window !== 'undefined' ? window : globalThis);
