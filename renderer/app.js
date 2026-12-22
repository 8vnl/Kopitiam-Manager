const $ = (s) => document.querySelector(s);
const uid = () => Math.random().toString(36).slice(2, 9);
const idr = (n) => "Rp " + Math.round(n).toLocaleString("id-ID");
const paymentLabel = (method) =>
  method === "qr"
    ? "QR payment"
    : method === "cash"
      ? "Cash"
      : method === "mixed"
        ? "Mixed payment"
        : "Not recorded";
const esc = (s) =>
  String(s).replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );
const SWATCH = [
  "#e53935",
  "#fb8c00",
  "#fdd835",
  "#43a047",
  "#00897b",
  "#1e88e5",
  "#3949ab",
  "#8e24aa",
  "#d81b60",
  "#6d4c41",
  "#212121",
  "#ffffff",
];
const ICON = {
  home: '<path d="m3 10 9-7 9 7"/><path d="M5 9v11h14V9M9 20v-6h6v6"/>',
  layout:
    '<rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="8" rx="2"/><rect x="3" y="13" width="8" height="8" rx="2"/><rect x="13" y="13" width="8" height="8" rx="2"/>',
  orders: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
  takeaway: '<path d="M6 8h12l1 12H5z"/><path d="M9 8a3 3 0 016 0"/>',
  menu: '<path d="M5 4h11a3 3 0 013 3v13H8a3 3 0 01-3-3z"/><path d="M5 17a3 3 0 013-3h11"/>',
  history: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  monthly: '<path d="M4 19V5m0 14h16"/><path d="m7 14 4-4 3 3 5-6"/>',
  cashier:
    '<rect x="3" y="6" width="18" height="13" rx="3"/><path d="M3 10h18"/><circle cx="16.5" cy="14.5" r="1"/>',
  entertainment:
    '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m10 9 5 3-5 3z"/>',
};
const TABS = {
  home: "Home",
  layout: "Floor plan",
  orders: "Orders",
  takeaway: "Takeaway",
  menu: "Menu",
  cashier: "Cashier",
  history: "History",
  monthly: "Monthly",
  entertainment: "Entertainment",
};

let S,
  view = "layout",
  renderedView = null,
  selT = null,
  selS = null,
  ordCat = null,
  payMode = "table",
  orderSearch = "",
  selTa = null;
const scrollPositions = {};
let reminderAudioContext = null,
  reminderBeepTimer = null,
  reminderSoundEnabled = false,
  remindersCollapsed = false,
  themeMode = "light";

const applyTheme = () => {
  document.documentElement.classList.toggle("dark", themeMode === "dark");
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", themeMode === "dark" ? "#111714" : "#f4f7f5");
};

const loadTheme = () => {
  try {
    themeMode =
      localStorage.getItem("resto-manager-theme") ||
      (window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light");
  } catch {
    themeMode = "light";
  }
  applyTheme();
};

const lineTotal = (l) => (l.price + (l.extra || 0)) * l.qty;
const seatTotal = (s) => s.orders.reduce((a, l) => a + lineTotal(l), 0);
const tableTotal = (t) => t.seats.reduce((a, s) => a + seatTotal(s), 0);
const menuOrder = (a, b) =>
  a.name.localeCompare(b.name, "id", { sensitivity: "base" });
const sortedCategories = () => [...S.categories].sort(menuOrder);
const sortedItems = (category) => [...category.items].sort(menuOrder);
const save = () =>
  window.api.save(S).catch((error) => {
    console.error("Failed to save restaurant data:", error);
    const reason = error && error.message ? `\n\n${error.message}` : "";
    const message = error?.message?.startsWith("Restaurant data was saved, but")
      ? `Your changes were saved, but the live CSV exports could not be updated.${reason}`
      : `Could not save your changes. They may be lost when the app closes.${reason}`;
    return window.api
      .notify(message, "error")
      .catch((dialogError) =>
        console.error("Failed to show the save error dialog:", dialogError),
      );
  });
const catOf = (id) => {
  const c = S.categories.find((x) => x.items.some((i) => i.id === id));
  return c ? { name: c.name, color: c.color } : null;
};
function propagateMenuItemEdit(item, oldName, category) {
  const matches = (line) =>
    line.itemId === item.id ||
    (!line.itemId &&
      line.name === oldName &&
      (!line.cat || line.cat.name === category.name));
  const updateLine = (line) => {
    if (!matches(line)) return false;
    line.name = item.name;
    line.price = item.price;
    if (line.cat) line.cat = { name: category.name, color: category.color };
    return true;
  };
  for (const table of S.tables)
    for (const seat of table.seats) seat.orders.forEach(updateLine);
  for (const order of S.takeaways) order.orders.forEach(updateLine);
  for (const bill of S.sales) {
    let changed = false;
    for (const seat of bill.seats)
      for (const line of seat.orders) changed = updateLine(line) || changed;
    if (changed)
      bill.total = bill.seats.reduce(
        (sum, seat) =>
          sum +
          seat.orders.reduce((subtotal, line) => subtotal + lineTotal(line), 0),
        0,
      );
  }
}
const mkSeat = () => ({ id: uid(), color: "", orders: [] });
const find = (id) => {
  for (const t of S.tables)
    for (const s of t.seats) if (s.id === id) return { t, s };
  return null;
};
const short = (n) =>
  n >= 1000 ? (n / 1000).toString().replace(".", ",") + "k" : String(n);
function salesChart(values, labels, labelEvery, ariaLabel) {
  const width = 720,
    height = 220,
    left = 58,
    right = 12,
    top = 14,
    bottom = 34,
    plotWidth = width - left - right,
    plotHeight = height - top - bottom,
    maxValue = Math.max(...values, 0),
    magnitude = 10 ** Math.floor(Math.log10(maxValue || 1)),
    ratio = maxValue / magnitude,
    max = (ratio <= 1 ? 1 : ratio <= 2 ? 2 : ratio <= 5 ? 5 : 10) * magnitude,
    slot = plotWidth / values.length;
  const chartMax = max || 1;
  const grid = [0, 1 / 3, 2 / 3, 1]
    .map((fraction) => {
      const y = top + plotHeight * (1 - fraction);
      return `<line class="chart-gridline" x1="${left}" y1="${y}" x2="${width - right}" y2="${y}"/><text class="chart-axis-label" x="${left - 8}" y="${y + 4}" text-anchor="end">Rp ${short(Math.round(chartMax * fraction))}</text>`;
    })
    .join("");
  const bars = values
    .map((value, index) => {
      const amount = Math.max(0, Number(value) || 0);
      const barWidth = Math.min(20, slot * 0.62);
      const barHeight = (amount / chartMax) * plotHeight;
      const x = left + index * slot + (slot - barWidth) / 2;
      const y = top + plotHeight - barHeight;
      const tick =
        index % labelEvery === 0 || index === values.length - 1
          ? `<text class="chart-x-label" x="${left + (index + 0.5) * slot}" y="${height - 8}" text-anchor="middle">${esc(labels[index])}</text>`
          : "";
      return `<g class="chart-bar"><title>${esc(labels[index])}: ${idr(amount)}</title><rect x="${x}" y="${y}" width="${barWidth}" height="${barHeight}" rx="3"/></g>${tick}`;
    })
    .join("");
  return `<div class="chart-scroll"><svg class="sales-chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(ariaLabel)}">${grid}${bars}</svg></div>`;
}
const lum = (c) => {
  const n = parseInt(c.slice(1), 16);
  return (n >> 16) * 0.3 + ((n >> 8) & 255) * 0.6 + (n & 255) * 0.1;
};

function defaults() {
  return {
    canvas: { w: 1000, h: 640 },
    tables: [],
    categories: [
      {
        id: uid(),
        name: "Makanan",
        color: "#e0553d",
        items: [
          { id: uid(), name: "Nasi Goreng", price: 25000 },
          { id: uid(), name: "Mie Ayam", price: 20000 },
        ],
      },
      {
        id: uid(),
        name: "Minuman",
        color: "#1e88e5",
        items: [
          { id: uid(), name: "Es Teh", price: 8000 },
          { id: uid(), name: "Jeruk Panas", price: 10000 },
        ],
      },
    ],
  };
}

/* ---------- floor ---------- */
function seatPos(t, i) {
  const n = t.seats.length,
    rx = t.w / 2,
    ry = t.h / 2,
    cx = t.x + rx,
    cy = t.y + ry,
    c = t.seats[i].pos;
  if (c) {
    const l = Math.hypot(c.x, c.y) || 1;
    return {
      x: cx + c.x,
      y: cy + c.y,
      ox: c.x / l,
      oy: c.y / l,
      rot: (Math.atan2(-c.y, -c.x) * 180) / Math.PI,
    };
  }
  if (t.shape === "round" || t.shape === "oval") {
    const a = (2 * Math.PI * i) / n - Math.PI / 2,
      ox = Math.cos(a),
      oy = Math.sin(a);
    return {
      x: cx + (rx + 26) * ox,
      y: cy + (ry + 26) * oy,
      ox,
      oy,
      rot: (a * 180) / Math.PI + 180,
    };
  }
  if (t.shape === "square") {
    const side = i % 4,
      k = Math.floor(i / 4),
      f = (k + 0.5) / Math.ceil((n - side) / 4);
    return [
      { x: t.x + f * t.w, y: t.y - 26, ox: 0, oy: -1, rot: 90 },
      { x: t.x + t.w + 26, y: t.y + f * t.h, ox: 1, oy: 0, rot: 180 },
      { x: t.x + (1 - f) * t.w, y: t.y + t.h + 26, ox: 0, oy: 1, rot: -90 },
      { x: t.x - 26, y: t.y + (1 - f) * t.h, ox: -1, oy: 0, rot: 0 },
    ][side];
  }
  const a = Math.ceil(n / 2),
    b = n - a;
  if (t.h > t.w)
    return i < a
      ? { x: t.x - 26, y: t.y + ((i + 0.5) * t.h) / a, ox: -1, oy: 0, rot: 0 }
      : {
          x: t.x + t.w + 26,
          y: t.y + ((i - a + 0.5) * t.h) / b,
          ox: 1,
          oy: 0,
          rot: 180,
        };
  return i < a
    ? { x: t.x + ((i + 0.5) * t.w) / a, y: t.y - 26, ox: 0, oy: -1, rot: 90 }
    : {
        x: t.x + ((i - a + 0.5) * t.w) / b,
        y: t.y + t.h + 26,
        ox: 0,
        oy: 1,
        rot: -90,
      };
}

const DEFS = `<defs>
 <pattern id="tile" width="50" height="50" patternUnits="userSpaceOnUse"><rect width="50" height="50" fill="#f3f6f4"/><path d="M50 0H0V50" fill="none" stroke="#e1e8e5" stroke-width="1.5"/></pattern>
 <linearGradient id="wood" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c58a50"/><stop offset="1" stop-color="#8d5a2c"/></linearGradient>
 <filter id="sh" x="-30%" y="-30%" width="160%" height="170%"><feDropShadow dx="0" dy="4" stdDeviation="4" flood-color="#123b36" flood-opacity=".28"/></filter></defs>`;

/* keeps text upright inside a rotated table group */
const up = (x, y, r) => (r ? ` transform="rotate(${-r} ${x} ${y})"` : "");

function chair(s, p, i, mode, tr) {
  const on = mode === "orders" && s.id === selS,
    fill = s.color || "#ffffff";
  const numCol = s.color && lum(s.color) < 150 ? "#fff" : "#17302c";
  const tot = seatTotal(s),
    qx = p.x + p.ox * 38,
    qy = p.y + p.oy * 30;
  return `<g ${mode === "orders" ? `data-act="pickSeat" data-seat="${s.id}" style="cursor:pointer"` : mode === "layout" ? `data-chair="${s.id}" style="cursor:grab"` : ""}>
    ${on ? `<circle cx="${p.x}" cy="${p.y}" r="24" fill="#f4a81d" opacity=".45"/>` : ""}
    <g transform="translate(${p.x} ${p.y}) rotate(${p.rot})" filter="url(#sh)">
      <rect x="-17" y="-13" width="8" height="26" rx="4" fill="${fill}" stroke="#17302c" stroke-width="1.4"/>
      <rect x="-17" y="-13" width="8" height="26" rx="4" fill="#000" opacity=".22"/>
      <rect x="-12" y="-13" width="26" height="26" rx="8" fill="${fill}" stroke="#17302c" stroke-width="1.4"/></g>
    <text x="${p.x}" y="${p.y + 4}" text-anchor="middle" font-size="12" font-weight="700" fill="${numCol}" pointer-events="none"${up(p.x, p.y, tr)}>${i + 1}</text>
    ${
      mode === "orders" && tot
        ? `<g pointer-events="none"${up(qx, qy, tr)}><rect x="${qx - 20}" y="${qy - 9}" width="40" height="18" rx="9" fill="#123b36"/>
      <text x="${qx}" y="${qy + 4}" text-anchor="middle" font-size="11" font-weight="600" fill="#fff">${short(tot)}</text></g>`
        : ""
    }</g>`;
}

function floor(mode) {
  const W = S.canvas.w,
    H = S.canvas.h,
    edit = mode === "layout";
  let o = `<svg id="floor" ${edit ? `width="${W}" height="${H}" ` : ""}viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">${DEFS}<rect width="${W}" height="${H}" fill="url(#tile)"/>`;
  if (!S.tables.length)
    o += `<text x="${W / 2}" y="${H / 2 - 4}" text-anchor="middle" fill="#667a76" font-size="20" font-weight="600">Your floor is empty</text><text x="${W / 2}" y="${H / 2 + 24}" text-anchor="middle" fill="#667a76" font-size="15">Add a table to start drawing the room</text>`;
  for (const t of S.tables) {
    const r = t.rot || 0,
      sel = t.id === selT && edit,
      cx = t.x + t.w / 2,
      cy = t.y + t.h / 2,
      ell = t.shape === "round" || t.shape === "oval";
    o += `<g data-table="${t.id}" transform="rotate(${r} ${cx} ${cy})" style="cursor:${edit ? "grab" : "default"}">`;
    o += ell
      ? `<ellipse cx="${cx}" cy="${cy}" rx="${t.w / 2}" ry="${t.h / 2}" fill="url(#wood)" filter="url(#sh)"/><ellipse cx="${cx}" cy="${cy}" rx="${t.w / 2 - 7}" ry="${t.h / 2 - 7}" fill="none" stroke="#fff" opacity=".22" stroke-width="2"/>${sel ? `<ellipse cx="${cx}" cy="${cy}" rx="${t.w / 2 + 5}" ry="${t.h / 2 + 5}" fill="none" stroke="#f4a81d" stroke-width="4"/>` : ""}`
      : `<rect x="${t.x}" y="${t.y}" width="${t.w}" height="${t.h}" rx="12" fill="url(#wood)" filter="url(#sh)"/><rect x="${t.x + 7}" y="${t.y + 7}" width="${t.w - 14}" height="${t.h - 14}" rx="8" fill="none" stroke="#fff" opacity=".22" stroke-width="2"/>${sel ? `<rect x="${t.x - 5}" y="${t.y - 5}" width="${t.w + 10}" height="${t.h + 10}" rx="15" fill="none" stroke="#f4a81d" stroke-width="4"/>` : ""}`;
    const tot = tableTotal(t),
      show = !edit && tot,
      ty = cy + (show ? -7 : 5);
    o += `<text x="${cx}" y="${ty}" text-anchor="middle" fill="#fff" font-weight="700" font-size="16" pointer-events="none"${up(cx, ty, r)}>${esc(t.name)}</text>`;
    if (show) {
      const lab = tot.toLocaleString("id-ID"),
        pw = lab.length * 7.6 + 20,
        py = cy + 4;
      o += `<g pointer-events="none"${up(cx, py + 11, r)}><rect x="${cx - pw / 2}" y="${py}" width="${pw}" height="23" rx="11.5" fill="#123b36" stroke="#fff" stroke-opacity=".85" stroke-width="1.5"/>
        <text x="${cx}" y="${py + 16}" text-anchor="middle" font-size="13" font-weight="700" fill="#fff">${lab}</text></g>`;
    }
    t.seats.forEach((s, i) => (o += chair(s, seatPos(t, i), i, mode, r)));
    if (sel) {
      const hy = t.y - 70;
      o += `<line x1="${cx}" y1="${t.y - 46}" x2="${cx}" y2="${hy + 11}" stroke="#f4a81d" stroke-width="3" pointer-events="none"/>
        <g data-rot="1" style="cursor:grab"><circle cx="${cx}" cy="${hy}" r="12" fill="#f4a81d" stroke="#fff" stroke-width="3"/>
        <text x="${cx}" y="${hy + 5}" text-anchor="middle" font-size="15" font-weight="700" fill="#3a2800" pointer-events="none"${up(cx, hy, r)}>↻</text></g>`;
    }
    o += `</g>`;
  }
  if (edit)
    o += `<rect data-canvas="x" x="${W - 9}" y="${H / 2 - 32}" width="9" height="64" rx="4.5" fill="#f4a81d" style="cursor:ew-resize"/>
    <rect data-canvas="y" x="${W / 2 - 32}" y="${H - 9}" width="64" height="9" rx="4.5" fill="#f4a81d" style="cursor:ns-resize"/>
    <g data-canvas="xy" style="cursor:nwse-resize"><rect x="${W - 28}" y="${H - 28}" width="28" height="28" rx="8" fill="#f4a81d"/>
    <path d="M${W - 19} ${H - 9}L${W - 9} ${H - 19}M${W - 14} ${H - 9}L${W - 9} ${H - 14}" stroke="#3a2800" stroke-width="2" stroke-linecap="round"/></g>`;
  return o + `</svg>`;
}

/* ---------- views ---------- */
const head = (h, p, right = "") =>
  `<div class="head"><div><h1>${h}</h1><p>${p}</p></div><div>${right}</div></div>`;

function tablePanel(t) {
  const sq = t.shape === "round" || t.shape === "square",
    vert = t.h > t.w;
  const sh = (k, v) =>
    `<button class="${t.shape === k ? "on" : ""}" data-act="shape" data-s="${k}">${v}</button>`;
  const sl = (lab, k, min, max, val) =>
    `<h3>${lab}</h3><input type="range" min="${min}" max="${max}" step="5" value="${val}" data-act="dim" data-k="${k}">`;
  return `<h2>${esc(t.name)}</h2><p class="sub">Drag the table or any chair to move it. Use the gold handle to rotate the table.</p>
    <h3>Name</h3><input class="inp" data-act="tname" value="${esc(t.name)}">
    <h3>Shape</h3><div class="seg full">${sh("rect", "Rectangle")}${sh("square", "Square")}${sh("round", "Round")}${sh("oval", "Oval")}</div>
    ${sq ? "" : `<h3>Orientation</h3><div class="seg full"><button class="${vert ? "" : "on"}" data-act="orient" data-o="h">Horizontal</button><button class="${vert ? "on" : ""}" data-act="orient" data-o="v">Vertical</button></div>`}
    <h3>Rotation <b id="rotv">${t.rot || 0}°</b></h3><input type="range" min="0" max="355" step="5" value="${t.rot || 0}" data-act="rot">
    <div class="row"><button class="btn soft grow" data-act="rotBy" data-d="-15">−15°</button><button class="btn soft grow" data-act="rotBy" data-d="15">+15°</button><button class="btn soft grow" data-act="rotBy" data-d="0">Reset</button></div>
    ${sq ? sl("Size", "s", 60, 260, t.w) : sl("Width", "w", 60, 400, t.w) + sl("Length", "h", 50, 300, t.h)}
    <h3>Seats</h3><div class="stepper"><button data-act="seatDel">−</button><b>${t.seats.length}</b><button data-act="seatAdd">+</button></div>
    <button class="btn soft block" style="margin-top:8px" data-act="chairReset">Reset chair positions</button>
    <h3>Remove</h3><button class="btn danger block" data-act="delTable">Delete table</button>`;
}

function layoutView() {
  const t = S.tables.find((x) => x.id === selT);
  return `<section class="page">${head(
    "Floor plan",
    "Drag tables and chairs to move them, the gold handle to rotate a table, and the floor edges to enlarge the room.",
    `<button class="btn" data-act="addTable" data-shape="rect">+ Rectangle table</button> <button class="btn gold" data-act="addTable" data-shape="round">+ Round table</button>`,
  )}
  <div class="split"><div class="stage edit">${floor("layout")}</div><div class="panel">${
    t
      ? tablePanel(t)
      : `<h2>No table selected</h2><p class="sub">Click a table to change its shape, orientation, rotation, size and seats.</p>`
  }
    <h3>Canvas <b>${S.canvas.w} × ${S.canvas.h}</b></h3><p class="sub">Drag the gold handles on the floor's right and bottom edges to make the room bigger.</p></div></div></section>`;
}

function ordersView() {
  const f = selS && find(selS);
  if (!ordCat || !S.categories.some((c) => c.id === ordCat))
    ordCat = S.categories[0]?.id;
  const cat = S.categories.find((c) => c.id === ordCat);
  let p = `<h2>Pick a seat</h2><p class="sub">Click any chair on the floor to take that guest's order.</p>`;
  if (f) {
    p = `<h2>${esc(f.t.name)} · seat ${f.t.seats.indexOf(f.s) + 1}</h2><p class="sub">Seat total ${idr(seatTotal(f.s))}</p>
    <div class="order-menu"><h3>Add items</h3><div class="cats">${sortedCategories()
      .map(
        (c) =>
          `<button class="cat" data-act="ordCat" data-id="${c.id}" style="border-color:${c.color};${c.id === ordCat ? `background:${c.color};color:#fff` : ""}">${esc(c.name)}</button>`,
      )
      .join("")}</div>
    <div class="search-wrap"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6"/><path d="m16 16 4 4"/></svg><input class="inp search-input" id="order-search" data-act="orderSearch" value="${esc(orderSearch)}" placeholder="Search menu items" autocomplete="off"></div>
    <div class="items">${(cat ? sortedItems(cat) : []).map((i) => `<button class="item" data-act="addItem" data-id="${i.id}" data-item-name="${esc(i.name.toLowerCase())}" style="border-color:${cat.color}"><b>${esc(i.name)}</b><small>${idr(i.price)}</small></button>`).join("")}</div></div>
    <h3>Order date (entire table bill)</h3><input class="inp" type="date" data-act="tableOrderDay" value="${esc(f.t.orderDay || dayOf(Date.now()))}" required>
    <h3>Shirt colour</h3><div class="swatches">${SWATCH.map((c) => `<button class="sw ${f.s.color === c ? "on" : ""}" data-act="color" data-c="${c}" style="background:${c}" aria-label="${c}"></button>`).join("")}
      <input type="color" data-act="customColor" value="${f.s.color || "#888888"}" title="Custom colour"></div>
    <h3>Ordered</h3>
    ${
      f.s.orders
        .map(
          (
            l,
          ) => `<div class="line"><div class="top"><span>${esc(l.name)}</span><span>${idr(lineTotal(l))}</span></div>
      <div class="ctl"><button class="q" data-act="qty" data-l="${l.id}" data-d="-1">−</button><b>${l.qty}</b><button class="q" data-act="qty" data-l="${l.id}" data-d="1">+</button>
      <input class="inp" type="number" min="0" step="1000" placeholder="Extra Rp" data-act="extra" data-l="${l.id}" value="${l.extra || ""}"></div></div>`,
        )
        .join("") || '<div class="empty">Nothing ordered yet</div>'
    }
    <div class="sum"><span>Seat total</span><b>${idr(seatTotal(f.s))}</b></div>
    <div class="sum big"><span>${esc(f.t.name)} group</span><span>${idr(tableTotal(f.t))}</span></div>`;
  }
  return `<section class="page">${head("Orders", "Record what each guest ordered.")}<div class="split"><div class="stage fit">${floor("orders")}</div><div class="panel order-panel">${p}</div></div></section>`;
}

function menuView() {
  return `<section class="page">${head(
    "Menu",
    "Categories, items and their preset prices in IDR.",
    `<div class="toolbar"><div class="search-wrap compact"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6"/><path d="m16 16 4 4"/></svg><input class="inp search-input" id="menu-search" placeholder="Search menu" autocomplete="off"></div><input class="inp" id="nc" placeholder="New category name" style="width:180px"><input type="color" id="ncc" value="#43a047"><button class="btn gold" data-act="addCat">Add category</button></div>`,
  )}
  <div class="scroll"><div class="grid">${sortedCategories()
    .map(
      (c) => `<div class="card cat-card" style="border-color:${c.color}">
    <div class="row"><input class="inp grow" data-act="catName" data-id="${c.id}" value="${esc(c.name)}"><input type="color" data-act="catColor" data-id="${c.id}" value="${c.color}"></div>
    ${
      sortedItems(c)
        .map(
          (
            i,
          ) => `<div class="row menu-item" data-item-name="${esc(i.name.toLowerCase())}"><input class="inp grow" data-act="itemName" data-cat="${c.id}" data-id="${i.id}" value="${esc(i.name)}" aria-label="Item name"><label class="price"><span>Rp</span><input class="inp" type="number" min="0" data-act="price" data-cat="${c.id}" data-id="${i.id}" value="${i.price}" aria-label="Item price"></label>
      <button class="q" data-act="delItem" data-cat="${c.id}" data-id="${i.id}" aria-label="Delete item">×</button></div>`,
        )
        .join("") || '<div class="empty">No items yet</div>'
    }
    <div class="row"><input class="inp grow" id="in-${c.id}" placeholder="Item name"><input class="inp" type="number" id="ip-${c.id}" placeholder="Price" style="width:110px"><button class="btn" data-act="addMenuItem" data-id="${c.id}">Add</button></div>
    <button class="btn danger block" data-act="delCat" data-id="${c.id}">Delete category</button></div>`,
    )
    .join("")}</div></div></section>`;
}

const ordTotal = (ls) => ls.reduce((a, l) => a + lineTotal(l), 0);
function receiptHTML(list, mode) {
  const row = (l) =>
    `<div class="l2"><span>${l.qty} × ${esc(l.name)}${l.extra ? ` <i>(+${idr(l.extra)})</i>` : ""}</span><span>${idr(lineTotal(l))}</span></div>`;
  if (mode === "person")
    return list
      .filter((s) => s.orders.length)
      .map(
        (s) =>
          `<div class="person"><div class="h"><span><span class="dot" style="background:${s.color || "#fff"}"></span>Seat ${s.n}</span><span>${idr(ordTotal(s.orders))}</span></div>${s.orders.map(row).join("")}</div>`,
      )
      .join("");
  const m = {};
  list
    .flatMap((s) => s.orders)
    .forEach((l) => {
      const k = l.name + "|" + l.price + "|" + (l.extra || 0);
      (m[k] ||= { ...l, qty: 0 }).qty += l.qty;
    });
  return Object.values(m).map(row).join("");
}
const modeSeg = () =>
  `<div class="seg"><button class="${payMode === "table" ? "on" : ""}" data-act="payMode" data-m="table">Per table</button><button class="${payMode === "person" ? "on" : ""}" data-act="payMode" data-m="person">Per person</button></div>`;
const paymentMethodSeg = (method, owner, id) =>
  `<div class="seg full"><button class="${method === "cash" ? "on" : ""}" data-act="checkoutMethod" data-owner="${owner}" data-id="${id}" data-m="cash">Cash</button><button class="${method === "qr" ? "on" : ""}" data-act="checkoutMethod" data-owner="${owner}" data-id="${id}" data-m="qr">QR payment</button></div>`;

function cashierView() {
  const body =
    S.tables
      .filter((t) => tableTotal(t))
      .map((t) => {
        const seatHTML =
          payMode === "person"
            ? t.seats
                .map((seat, index) =>
                  seat.orders.length
                    ? `<div class="person">
          <div class="h"><span><span class="dot" style="background:${seat.color || "#fff"}"></span>Seat ${index + 1}</span><b>${idr(seatTotal(seat))}</b></div>
          ${seat.orders.map((line) => `<div class="l2"><span>${line.qty} × ${esc(line.name)}${line.extra ? ` <i>(+${idr(line.extra)})</i>` : ""}</span><span>${idr(lineTotal(line))}</span></div>`).join("")}
          <h3>Payment method</h3>${paymentMethodSeg(seat.paymentMethod || "cash", "seat", seat.id)}
          <button class="btn gold block" data-act="paidSeat" data-table="${t.id}" data-id="${seat.id}">Mark seat ${index + 1} paid</button>
        </div>`
                    : "",
                )
                .join("")
            : receiptHTML(
                t.seats.map((s, i) => ({
                  n: i + 1,
                  color: s.color,
                  orders: s.orders,
                })),
                "table",
              );
        return `<div class="card receipt"><h2>${esc(t.name)}</h2><p class="muted">Order date: ${dateOf(t.orderDay || dayOf(Date.now())).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}</p>
    ${seatHTML}
    <div class="sum big"><span>${payMode === "person" ? "Table remaining" : "Total"}</span><span>${idr(tableTotal(t))}</span></div>
    ${payMode === "table" ? `<h3>Payment method</h3>${paymentMethodSeg(t.paymentMethod || "cash", "table", t.id)}<button class="btn gold block" data-act="paid" data-id="${t.id}">Mark paid and clear</button>` : ""}</div>`;
      })
      .join("") ||
    '<div class="empty">No open bills. Add orders in the Orders tab.</div>';
  return `<section class="page">${head("Cashier", "Review each bill before the guests pay. Paid bills are saved to History.", modeSeg())}
  <div class="scroll"><div class="grid">${body}</div></div></section>`;
}

/* ---------- takeaway ---------- */
const taName = (o) => "#" + o.no + (o.name ? " · " + o.name : "");
const curLines = () =>
  view === "takeaway"
    ? S.takeaways.find((o) => o.id === selTa)?.orders
    : selS && find(selS)?.s.orders;

function takeawayView() {
  if (!ordCat || !S.categories.some((c) => c.id === ordCat))
    ordCat = S.categories[0]?.id;
  const cat = S.categories.find((c) => c.id === ordCat),
    cur = S.takeaways.find((o) => o.id === selTa);
  const time = (ts) =>
    new Date(ts).toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
    });
  const cards = S.takeaways
    .map((o) => {
      const n = o.orders.reduce((a, l) => a + l.qty, 0),
        date = dateOf(o.day || dayOf(o.ts)).toLocaleDateString("en-GB", {
          day: "numeric",
          month: "short",
          year: "numeric",
        });
      return `<div class="card tk ${o.id === selTa ? "on" : ""}" data-act="pickTa" data-id="${o.id}"><div class="row" style="margin-top:0"><h2 class="grow" style="margin:0">${esc(taName(o))}</h2>
      <span class="badge ${o.timing === "now" ? "now" : "later"}">${o.timing === "now" ? "Pay now" : "Pay at pickup"}</span></div>
      <div class="muted">${date} · ${time(o.ts)} · ${n} ${n === 1 ? "item" : "items"}</div><div class="sum big"><span>Total</span><span>${idr(ordTotal(o.orders))}</span></div></div>`;
    })
    .join("");
  let p = `<h2>No order selected</h2><p class="sub">Start a new takeaway with one of the buttons above, or pick an open order.</p>`;
  if (cur)
    p = `<h2>${esc(taName(cur))}</h2><p class="sub">Started at ${time(cur.ts)}</p>
    <div class="order-menu"><h3>Add items</h3><div class="cats">${sortedCategories()
      .map(
        (c) =>
          `<button class="cat" data-act="ordCat" data-id="${c.id}" style="border-color:${c.color};${c.id === ordCat ? `background:${c.color};color:#fff` : ""}">${esc(c.name)}</button>`,
      )
      .join("")}</div>
    <div class="search-wrap"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6"/><path d="m16 16 4 4"/></svg><input class="inp search-input" id="order-search" data-act="orderSearch" value="${esc(orderSearch)}" placeholder="Search menu items" autocomplete="off"></div>
    <div class="items">${(cat ? sortedItems(cat) : []).map((i) => `<button class="item" data-act="addItem" data-id="${i.id}" data-item-name="${esc(i.name.toLowerCase())}" style="border-color:${cat.color}"><b>${esc(i.name)}</b><small>${idr(i.price)}</small></button>`).join("")}</div></div>
    <h3>Order date</h3><input class="inp" type="date" data-act="taDay" value="${esc(cur.day || dayOf(cur.ts))}" required>
    <h3>Customer name (optional)</h3><input class="inp" data-act="taName" value="${esc(cur.name)}" placeholder="e.g. Budi">
    <h3>Payment timing</h3><div class="seg full"><button class="${cur.timing === "now" ? "on" : ""}" data-act="taTiming" data-t="now">Pay now</button><button class="${cur.timing === "pickup" ? "on" : ""}" data-act="taTiming" data-t="pickup">Pay at pickup</button></div>
    <h3>Payment method</h3>${paymentMethodSeg(cur.paymentMethod || "cash", "takeaway", cur.id)}
    <h3>Ordered</h3>
    ${
      cur.orders
        .map(
          (
            l,
          ) => `<div class="line"><div class="top"><span>${esc(l.name)}</span><span>${idr(lineTotal(l))}</span></div>
      <div class="ctl"><button class="q" data-act="qty" data-l="${l.id}" data-d="-1">−</button><b>${l.qty}</b><button class="q" data-act="qty" data-l="${l.id}" data-d="1">+</button>
      <input class="inp" type="number" min="0" step="1000" placeholder="Extra Rp" data-act="extra" data-l="${l.id}" value="${l.extra || ""}"></div></div>`,
        )
        .join("") || '<div class="empty">Nothing ordered yet</div>'
    }
    <div class="sum big"><span>Total</span><span>${idr(ordTotal(cur.orders))}</span></div>
    <button class="btn gold block" data-act="taPay">${cur.timing === "now" ? "Take payment" : "Mark paid at pickup"}</button>
    <button class="btn danger block" style="margin-top:8px" data-act="taCancel">Cancel order</button>`;
  return `<section class="page">${head(
    "Takeaway",
    "Orders without a table. Choose per order whether the customer pays now or at pickup.",
    `<button class="btn gold" data-act="newTa" data-t="now">+ New order, pay now</button> <button class="btn" data-act="newTa" data-t="pickup">+ New order, pay at pickup</button>`,
  )}
  <div class="split"><div class="scroll"><div class="grid">${cards || '<div class="empty">No open takeaway orders.</div>'}</div></div><div class="panel order-panel">${p}</div></div></section>`;
}

/* ---------- history ---------- */
const dayOf = (ts) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const dateOf = (k) => new Date(k + "T00:00:00");
const validDay = (value) =>
  typeof value === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  dayOf(dateOf(value).getTime()) === value;
function ensureOrderDates() {
  const today = dayOf(Date.now());
  for (const table of S.tables) {
    if (
      table.seats.some((seat) => seat.orders.length) &&
      !validDay(table.orderDay)
    )
      table.orderDay = today;
  }
  for (const order of S.takeaways) {
    if (!validDay(order.day))
      order.day = validDay(dayOf(order.ts)) ? dayOf(order.ts) : today;
  }
}
const isSelectedHistoryItem = (line) =>
  (histItem.itemId && line.itemId === histItem.itemId) ||
  ((!histItem.itemId || !line.itemId) && line.name === histItem.name);
const shiftDay = (k, n) => {
  const d = dateOf(k);
  d.setDate(d.getDate() + n);
  return dayOf(d.getTime());
};
let histDay = null,
  histFilter = "all",
  histScope = "day",
  histItem = null;
let statsMonth = null;
function catCard(list) {
  const m = {};
  let total = 0;
  list.forEach((b) =>
    b.seats.forEach((s) =>
      s.orders.forEach((l) => {
        let c = l.cat;
        if (!c) {
          const f = S.categories.find((x) =>
            x.items.some((i) => i.name === l.name),
          );
          c = f
            ? { name: f.name, color: f.color }
            : { name: "Uncategorized", color: "#9aa8a4" };
        }
        const o = (m[c.name] ||= { color: c.color, qty: 0, rev: 0 });
        o.qty += l.qty;
        o.rev += lineTotal(l);
        total += lineTotal(l);
      }),
    ),
  );
  const rows = Object.entries(m).sort((a, b) => b[1].rev - a[1].rev);
  return `<div class="card" style="margin-bottom:16px"><div class="row" style="margin-top:0"><h2 class="grow" style="margin:0">Sales by category</h2>
    <div class="seg"><button class="${histScope === "day" ? "on" : ""}" data-act="histScope" data-s="day">This day</button><button class="${histScope === "all" ? "on" : ""}" data-act="histScope" data-s="all">All days</button></div></div>
    ${
      rows
        .map(
          ([
            n,
            o,
          ]) => `<div class="catrow"><div class="t"><span><span class="dot" style="background:${o.color}"></span>${esc(n)} <i>${o.qty} sold · ${Math.round((o.rev / total) * 100)}%</i></span><b>${idr(o.rev)}</b></div>
      <div class="bar"><i style="width:${(o.rev / total) * 100}%;background:${o.color}"></i></div></div>`,
        )
        .join("") || '<div class="empty">No sales to show.</div>'
    }
    <div class="sum big"><span>Total</span><span>${idr(total)}</span></div></div>`;
}
const filterSeg = () =>
  `<div class="seg">${[
    ["all", "All"],
    ["dine", "Dine-in"],
    ["take", "Takeaway"],
  ]
    .map(
      ([k, v]) =>
        `<button class="${histFilter === k ? "on" : ""}" data-act="histFilter" data-f="${k}">${v}</button>`,
    )
    .join("")}</div>`;

function historyView() {
  histDay ||= dayOf(Date.now());
  const byDay = {};
  S.sales.forEach((b) => {
    const o = (byDay[b.day] ||= { total: 0, n: 0 });
    o.total += b.total;
    o.n++;
  });
  const days = Object.keys(byDay).sort().reverse();
  const bills = S.sales
    .filter((b) => b.day === histDay)
    .sort((a, b) => b.ts - a.ts);
  const rev = bills.reduce((a, b) => a + b.total, 0),
    guests = bills.reduce((a, b) => a + b.seats.length, 0),
    tk = bills
      .filter((b) => b.kind === "takeaway")
      .reduce((a, b) => a + b.total, 0);
  const shown = bills.filter(
    (b) =>
      histFilter === "all" ||
      (histFilter === "take") === (b.kind === "takeaway"),
  );
  const sold = {};
  bills.forEach((b) =>
    b.seats.forEach((s) =>
      s.orders.forEach((l) => {
        const key = l.itemId || l.name;
        const o = (sold[key] ||= {
          name: l.name,
          itemId: l.itemId,
          qty: 0,
          rev: 0,
        });
        o.qty += l.qty;
        o.rev += lineTotal(l);
      }),
    ),
  );
  const soldItems = Object.entries(sold).sort((a, b) => b[1].qty - a[1].qty);
  const nav = `<div class="row"><button class="btn soft" data-act="dayShift" data-n="-1" aria-label="Previous day">‹</button>
    <input class="inp" type="date" data-act="histDate" value="${histDay}" style="width:160px">
    <button class="btn soft" data-act="dayShift" data-n="1" aria-label="Next day">›</button><button class="btn" data-act="dayToday">Today</button></div>`;
  const stat = (l, v) =>
    `<div class="stat"><small>${l}</small><b>${v}</b></div>`;
  return `<section class="page">${head("History", dateOf(histDay).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" }), `<div class="row">${nav}<button class="btn gold" data-act="exportReport">Export daily PDF</button></div>`)}
  <div class="split hist"><div class="panel"><h2>Days with sales</h2><p class="sub">Pick a day to see its bills.</p>
    ${
      days
        .map(
          (k) =>
            `<button class="dayrow ${k === histDay ? "on" : ""}" data-act="pickDay" data-day="${k}"><span><b>${dateOf(k).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" })}</b><small>${byDay[k].n} ${byDay[k].n === 1 ? "bill" : "bills"}</small></span><b>${idr(byDay[k].total)}</b></button>`,
        )
        .join("") ||
      '<div class="empty">No sales yet. Mark a bill as paid in the Cashier tab.</div>'
    }</div>
  <div class="scroll"><div class="stats">${stat("Sales", idr(rev))}${stat("Dine-in", idr(rev - tk))}${stat("Takeaway", idr(tk))}${stat("Bills", bills.length)}${stat("Guests", guests)}${stat("Average per guest", idr(guests ? rev / guests : 0))}</div>
    ${catCard(histScope === "all" ? S.sales : bills)}
    ${soldItems.length ? `<details class="card receipt sold-items"><summary>All items sold <span>(${soldItems.length})</span></summary>${soldItems.map(([, o]) => `<button class="sold-item ${histItem && isSelectedHistoryItem(o) ? "on" : ""}" data-act="histItem" data-item-id="${esc(o.itemId || "")}" data-item-name="${esc(o.name)}"><span>${esc(o.name)}</span><span>${o.qty} sold · ${idr(o.rev)}</span></button>`).join("")}</details>` : ""}
    ${histItem ? `<div class="row"><h2 class="grow">Orders with ${esc(histItem.name)}</h2><button class="btn" data-act="clearHistItem">Back to daily bills</button></div>` : ""}
    ${bills.length && !histItem ? `<div class="row">${modeSeg()}${filterSeg()}</div>` : ""}
    <div class="grid">${
      (histItem
        ? S.sales.filter(
            (bill) =>
              bill.day === histDay &&
              bill.seats.some((seat) =>
                seat.orders.some(isSelectedHistoryItem),
              ),
          ).sort((a, b) => b.ts - a.ts)
        : shown)
        .map(
          (
            b,
          ) => `<div class="card receipt"><div class="row" style="margin-top:0"><h2 class="grow" style="margin:0">${esc(b.table)}</h2>${b.kind === "takeaway" ? '<span class="badge later">Takeaway</span>' : ""}<span class="badge">${paymentLabel(b.paymentMethod)}</span><span class="muted">${new Date(b.ts).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</span></div>
      ${receiptHTML(b.seats, b.kind === "takeaway" ? "table" : payMode)}<div class="sum big"><span>Total</span><span>${idr(b.total)}</span></div>
      <button class="btn danger block" data-act="delSale" data-id="${b.id}">Remove from history</button></div>`,
        )
        .join("") || `<div class="empty">${histItem ? "No orders with this item were found in history." : "No bills to show for this day."}</div>`
    }</div></div></div></section>`;
}

function monthlyView() {
  statsMonth ||= dayOf(Date.now()).slice(0, 7);
  const sales = S.sales.filter((bill) => bill.day?.slice(0, 7) === statsMonth);
  const [year, month] = statsMonth.split("-").map(Number);
  const daysInMonth = new Date(year, month, 0).getDate();
  const dailySales = Array(daysInMonth).fill(0);
  sales.forEach((bill) => {
    const day = Number(bill.day.slice(8, 10));
    if (day >= 1 && day <= daysInMonth)
      dailySales[day - 1] += Number(bill.total) || 0;
  });
  const expenses = S.expenses
    .filter((expense) => expense.date.slice(0, 7) === statsMonth)
    .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  const revenue = sales.reduce(
    (sum, bill) => sum + (Number(bill.total) || 0),
    0,
  );
  const spending = expenses.reduce((sum, expense) => sum + expense.amount, 0);
  const dateDefault =
    statsMonth === dayOf(Date.now()).slice(0, 7)
      ? dayOf(Date.now())
      : `${statsMonth}-01`;
  const stat = (label, value, note = "") =>
    `<div class="stat"><small>${label}</small><b>${value}</b>${note ? `<small>${note}</small>` : ""}</div>`;
  return `<section class="page">${head(
    "Monthly",
    "Track sales and expenses for each month.",
    `<label class="month-picker">Month <input class="inp" type="month" data-act="statsMonth" value="${statsMonth}"></label>`,
  )}
    <div class="scroll">
      <div class="stats">
        ${stat("Sales", idr(revenue), `${sales.length} paid ${sales.length === 1 ? "bill" : "bills"}`)}
        ${stat("Expenses", idr(spending), `${expenses.length} recorded`)}
        ${stat("Balance after expenses", idr(revenue - spending), "Sales minus recorded expenses")}
      </div>
      <div class="card chart-card">
        <div class="chart-heading"><div><h2>Daily sales</h2><p class="muted">Paid sales by day for ${dateOf(`${statsMonth}-01`).toLocaleDateString("en-GB", { month: "long", year: "numeric" })}</p></div><span class="chart-legend"><i></i>Sales</span></div>
        ${
          sales.length
            ? salesChart(
                dailySales,
                dailySales.map((_, index) =>
                  String(index + 1).padStart(2, "0"),
                ),
                5,
                `Daily sales for ${statsMonth}`,
              )
            : '<div class="chart-empty">No sales recorded this month.</div>'
        }
      </div>
      <div class="card expense-form">
        <h2>Add an expense</h2>
        <p class="sub">Record an expense with its amount, description, and date.</p>
        <div class="expense-fields">
          <label>Amount (Rp)<input class="inp" id="expense-amount" type="number" min="1" step="1" placeholder="e.g. 50000"></label>
          <label>Description<input class="inp" id="expense-description" type="text" maxlength="160" placeholder="e.g. Ingredients"></label>
          <label>Date<input class="inp" id="expense-date" type="date" value="${dateDefault}"></label>
          <button class="btn gold" data-act="addExpense">Add expense</button>
        </div>
      </div>
      <div class="card expense-list">
        <h2>Expenses this month</h2>
        ${
          expenses.length
            ? `<div class="expense-rows">${expenses.map((expense) => `<div class="expense-row"><span><b>${esc(expense.description)}</b><small>${dateOf(expense.date).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</small></span><b>${idr(expense.amount)}</b><button class="btn danger" data-act="delExpense" data-id="${esc(expense.id)}" aria-label="Remove ${esc(expense.description)}">Remove</button></div>`).join("")}</div>`
            : '<div class="empty">No expenses recorded for this month.</div>'
        }
        <div class="sum big"><span>Total expenses</span><span>${idr(spending)}</span></div>
      </div>
    </div>
  </section>`;
}

function homeView() {
  const today = dayOf(Date.now());
  const todaySales = S.sales.filter((bill) => bill.day === today);
  const hourlySales = Array(24).fill(0);
  todaySales.forEach((bill) => {
    const timestamp = new Date(bill.ts).getTime();
    if (Number.isFinite(timestamp))
      hourlySales[new Date(timestamp).getHours()] += Number(bill.total) || 0;
  });
  const todayRevenue = todaySales.reduce(
    (sum, bill) => sum + (Number(bill.total) || 0),
    0,
  );
  const activeTables = S.tables.filter((table) => tableTotal(table) > 0);
  const openTableTotal = activeTables.reduce(
    (sum, table) => sum + tableTotal(table),
    0,
  );
  const openTakeaways = S.takeaways;
  const openTakeawayTotal = openTakeaways.reduce(
    (sum, order) => sum + ordTotal(order.orders),
    0,
  );
  const recentSales = todaySales
    .slice()
    .sort((a, b) => b.ts - a.ts)
    .slice(0, 5);
  const stat = (label, value, note, icon) =>
    `<div class="stat home-stat"><span class="home-stat-icon">${icon}</span><small>${label}</small><b>${value}</b><small>${note}</small></div>`;
  const tableOrders = activeTables
    .map((table) => {
      const activeSeats = table.seats.filter(
        (seat) => seat.orders.length,
      ).length;
      return `<button class="home-order" data-act="tab" data-v="cashier"><span><b>${esc(table.name)}</b><small>Dine-in · ${activeSeats} active ${activeSeats === 1 ? "seat" : "seats"}</small></span><b>${idr(tableTotal(table))}</b></button>`;
    })
    .join("");
  const takeawayOrders = openTakeaways
    .map((order) => {
      const quantity = order.orders.reduce((sum, line) => sum + line.qty, 0);
      return `<button class="home-order" data-act="tab" data-v="takeaway"><span><b>${esc(taName(order))}</b><small>Takeaway · ${quantity} ${quantity === 1 ? "item" : "items"}</small></span><b>${idr(ordTotal(order.orders))}</b></button>`;
    })
    .join("");
  const recentRows = recentSales
    .map(
      (bill) =>
        `<div class="home-activity"><span class="activity-mark">${bill.kind === "takeaway" ? "T" : "D"}</span><span class="activity-details"><b>${esc(bill.table)}</b><small>${new Date(bill.ts).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })} · ${bill.kind === "takeaway" ? "Takeaway" : "Dine-in"}</small></span><b>${idr(bill.total)}</b></div>`,
    )
    .join("");
  const dateLabel = dateOf(today).toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  return `<section class="page home-page">
    <div class="home-welcome">
      <div><span class="eyebrow">${dateLabel}</span><h1>Good day</h1><p>Here’s how your restaurant is doing today.</p></div>
      <div class="home-quick-actions"><button class="btn gold" data-act="tab" data-v="orders">Take an order</button><button class="btn home-light-btn" data-act="tab" data-v="takeaway">New takeaway</button></div>
    </div>
    <div class="stats home-stats">
      ${stat("Sales today", idr(todayRevenue), `${todaySales.length} paid ${todaySales.length === 1 ? "bill" : "bills"}`, "↗")}
      ${stat("Open dine-in", idr(openTableTotal), `${activeTables.length} ${activeTables.length === 1 ? "table" : "tables"} with orders`, "◷")}
      ${stat("Open takeaway", idr(openTakeawayTotal), `${openTakeaways.length} ${openTakeaways.length === 1 ? "order" : "orders"} in progress`, "↗")}
      ${stat(
        "Menu items",
        S.categories.reduce((sum, category) => sum + category.items.length, 0),
        `${S.categories.length} ${S.categories.length === 1 ? "category" : "categories"}`,
        "▦",
      )}
    </div>
    <section class="card chart-card home-day-chart">
      <div class="chart-heading"><div><h2>Today’s sales</h2><p class="muted">Paid sales by hour</p></div><span class="chart-legend"><i></i>Sales</span></div>
      ${
        todaySales.length
          ? salesChart(
              hourlySales,
              hourlySales.map((_, hour) => String(hour).padStart(2, "0")),
              3,
              `Hourly sales for ${today}`,
            )
          : '<div class="chart-empty">No sales recorded today.</div>'
      }
    </section>
    <div class="home-content">
      <section class="card home-card">
        <div class="home-section-heading"><div><h2>Open orders</h2><p class="muted">Orders that still need attention</p></div><button class="text-action" data-act="tab" data-v="cashier">Go to cashier <span>→</span></button></div>
        <div class="home-order-list">${tableOrders}${takeawayOrders || ""}${!activeTables.length && !openTakeaways.length ? '<div class="home-empty"><span>✓</span><b>All caught up</b><small>No open orders right now.</small></div>' : ""}</div>
      </section>
      <section class="card home-card">
        <div class="home-section-heading"><div><h2>Today’s activity</h2><p class="muted">Your latest paid bills</p></div><button class="text-action" data-act="goHistory">View history <span>→</span></button></div>
        <div class="home-activity-list">${recentRows || '<div class="home-empty"><span>＋</span><b>No sales yet</b><small>Paid bills will show up here.</small></div>'}</div>
      </section>
    </div>
    <div class="home-shortcuts">
      <button class="shortcut" data-act="tab" data-v="layout"><span class="shortcut-icon">⌂</span><span><b>Floor plan</b><small>Manage tables and seats</small></span><span class="shortcut-arrow">→</span></button>
      <button class="shortcut" data-act="tab" data-v="menu"><span class="shortcut-icon">▤</span><span><b>Manage menu</b><small>Update items and prices</small></span><span class="shortcut-arrow">→</span></button>
      <button class="shortcut" data-act="tab" data-v="monthly"><span class="shortcut-icon">↗</span><span><b>Monthly overview</b><small>Review sales and expenses</small></span><span class="shortcut-arrow">→</span></button>
    </div>
  </section>`;
}

function entertainmentView() {
  return `<section class="page entertainment-page">
    <div class="head">
      <div><h1>Entertainment</h1><p>Break time? Put something on.</p></div>
      <div class="entertainment-actions">
        <button class="btn" data-act="youtubeHome">YouTube home</button>
        <button class="btn" data-act="youtubeReload">Refresh</button>
      </div>
    </div>
    <div class="entertainment-frame" id="youtube-surface"></div>
    <p class="entertainment-note">YouTube opens here. Sign-in and pop-up windows are disabled.</p>
  </section>`;
}

function render() {
  if (renderedView) {
    scrollPositions[renderedView] = [
      ...$("#main").querySelectorAll(
        ".stage.edit, .panel, .scroll, .order-menu .items",
      ),
    ].map((el) => [el.scrollLeft, el.scrollTop]);
  }
  const open =
    S.tables.reduce((a, t) => a + tableTotal(t), 0) +
    S.takeaways.reduce((a, o) => a + ordTotal(o.orders), 0);
  const retainedYoutube =
    view === "entertainment" && renderedView === "entertainment"
      ? $("#youtube-webview")
      : null;
  if (retainedYoutube) retainedYoutube.remove();
  $("#side").innerHTML =
    `<div class="brand"><span class="brand-mark">8</span><span>Kopitiam</span></div><div class="brand-sub">Restaurant manager</div>` +
    Object.entries(TABS)
      .map(
        ([k, v]) =>
          `<button class="nav ${k === view ? "on" : ""}" data-act="tab" data-v="${k}"><svg viewBox="0 0 24 24">${ICON[k]}</svg>${v}</button>`,
      )
      .join("") +
    `<div class="side-tools"><button class="nav theme-toggle" data-act="toggleTheme" role="switch" aria-checked="${themeMode === "dark"}" title="Switch to ${themeMode === "dark" ? "light" : "dark"} mode"><svg viewBox="0 0 24 24">${themeMode === "dark" ? '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/>' : '<path d="M20 15.3A9 9 0 018.7 4a9 9 0 1011.3 11.3z"/>'}</svg><span>${themeMode === "dark" ? "Light mode" : "Dark mode"}</span></button>` +
    `<button class="nav" data-act="exportBackup"><svg viewBox="0 0 24 24"><path d="M12 3v12m-5-5 5 5 5-5"/><path d="M5 17v4h14v-4"/></svg>Export backup</button>` +
    `<button class="nav" data-act="importBackup"><svg viewBox="0 0 24 24"><path d="M12 16V4m-5 5 5-5 5 5"/><path d="M5 17v4h14v-4"/></svg>Import backup</button>` +
    `<button class="nav" data-act="openCsvFolder"><svg viewBox="0 0 24 24"><path d="M3 6a2 2 0 012-2h5l2 2h7a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2z"/><path d="M3 10h18"/></svg>Open CSV exports</button></div>` +
    `<div class="bills"><small>Open bills</small><b>${idr(open)}</b><small>Sales today</small><b>${idr(S.sales.filter((b) => b.day === dayOf(Date.now())).reduce((a, b) => a + b.total, 0))}</b></div>`;
  $("#main").innerHTML = {
    home: homeView,
    layout: layoutView,
    orders: ordersView,
    menu: menuView,
    takeaway: takeawayView,
    cashier: cashierView,
    history: historyView,
    monthly: monthlyView,
    entertainment: entertainmentView,
  }[view]();
  if (view === "entertainment") {
    const youtube = retainedYoutube || document.createElement("webview");
    youtube.id = "youtube-webview";
    if (!retainedYoutube) youtube.src = "https://www.youtube.com/";
    $("#youtube-surface").append(youtube);
  }
  renderPaymentReminders();
  const positions = scrollPositions[view] || [];
  [
    ...$("#main").querySelectorAll(
      ".stage.edit, .panel, .scroll, .order-menu .items",
    ),
  ].forEach((el, index) => {
    if (positions[index]) {
      el.scrollLeft = positions[index][0];
      el.scrollTop = positions[index][1];
    }
  });
  renderedView = view;
}

function playReminderBeep() {
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) return;
  try {
    reminderAudioContext ||= new AudioContext();
    if (reminderAudioContext.state === "suspended")
      reminderAudioContext.resume().catch((error) =>
        console.warn("Could not resume payment reminder sound:", error),
      );
    const now = reminderAudioContext.currentTime;
    for (let i = 0; i < 3; i++) {
      const start = now + i * 0.28;
      const oscillator = reminderAudioContext.createOscillator();
      const gain = reminderAudioContext.createGain();
      oscillator.frequency.value = 1050;
      gain.gain.setValueAtTime(0.55, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.16);
      oscillator.connect(gain);
      gain.connect(reminderAudioContext.destination);
      oscillator.start(start);
      oscillator.stop(start + 0.16);
    }
  } catch (error) {
    console.warn("Could not play payment reminder sound:", error);
  }
}

function startReminderSound() {
  reminderSoundEnabled = true;
  if (reminderBeepTimer) return;
  playReminderBeep();
  reminderBeepTimer = setInterval(playReminderBeep, 3000);
}

function stopReminderSound() {
  reminderSoundEnabled = false;
  clearInterval(reminderBeepTimer);
  reminderBeepTimer = null;
  if (reminderAudioContext) {
    reminderAudioContext.close().catch((error) =>
      console.warn("Could not stop payment reminder sound:", error),
    );
    reminderAudioContext = null;
  }
}

function syncReminderSound() {
  if (S.manualLogReminders.length) return;
  reminderSoundEnabled = false;
  clearInterval(reminderBeepTimer);
  reminderBeepTimer = null;
  if (reminderAudioContext) {
    reminderAudioContext.close().catch((error) =>
      console.warn("Could not stop payment reminder sound:", error),
    );
    reminderAudioContext = null;
  }
}

function recordManualLogReminder(bill) {
  remindersCollapsed = false;
  S.manualLogReminders.push({
    id: bill.id,
    createdAt: bill.ts,
    reference: bill.table,
    total: bill.total,
    paymentMethod: bill.paymentMethod,
  });
  startReminderSound();
}

function renderPaymentReminders() {
  const container = $("#payment-reminders");
  const reminders = S.manualLogReminders;
  container.classList.toggle("is-collapsed", remindersCollapsed && reminders.length > 0);
  if (!reminders.length) {
    container.innerHTML = "";
    return;
  }
  if (remindersCollapsed) {
    container.innerHTML = `<button class="payment-reminder-bell" data-act="toggleReminderPanel" aria-label="Expand ${reminders.length} manual transaction log reminders" title="Expand payment reminders">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/></svg>
      <span class="payment-reminder-count">${reminders.length}</span>
    </button>`;
    return;
  }
  container.innerHTML = `<section class="payment-reminder-panel" role="alert" aria-live="assertive">
    <header class="payment-reminder-header">
      <strong>Manual transaction log</strong>
      <div class="payment-reminder-controls">
        <button class="payment-sound-button" data-act="toggleReminderSound">${reminderSoundEnabled ? "Silence beep" : "Enable beep"}</button>
        <button class="payment-collapse-button" data-act="toggleReminderPanel" aria-label="Collapse reminders" title="Collapse reminders">−</button>
      </div>
    </header>
    <div class="payment-reminder-list">${reminders
      .map(
        (reminder) => `<article class="payment-reminder">
          <p class="payment-reminder-warning">WRITE THIS PAYMENT IN THE MANUAL TRANSACTION LOG BOOK</p>
          <p class="payment-reminder-detail">${esc(reminder.reference)} · ${new Date(reminder.createdAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })} · ${idr(reminder.total)} · ${paymentLabel(reminder.paymentMethod)}</p>
          <button class="payment-reminder-confirm" data-act="confirmManualLog" data-id="${esc(reminder.id)}">I wrote it in the book</button>
        </article>`,
      )
      .join("")}</div>
  </section>`;
}

const commit = (paymentSubmitted = false) => {
  save();
  if (paymentSubmitted) {
    window.api.backupPayment(S).catch((error) => {
      console.error("Failed to create automatic payment backup:", error);
      const reason = error && error.message ? `\n\n${error.message}` : "";
      window.api
        .notify(
          `Payment was recorded, but its automatic backup could not be created.${reason}`,
          "error",
        )
        .catch((dialogError) =>
          console.error(
            "Failed to show the automatic backup error:",
            dialogError,
          ),
        );
    });
  }
  render();
};

/* ---------- events ---------- */
document.addEventListener("click", async (e) => {
  const el = e.target.closest("[data-act]");
  if (!el) return;
  const d = el.dataset,
    t = S.tables.find((x) => x.id === selT),
    f = selS && find(selS);
  switch (d.act) {
    case "openCsvFolder":
      try {
        await window.api.openCsvFolder();
      } catch (error) {
        console.error("Failed to open the CSV export folder:", error);
        const reason = error && error.message ? `\n\n${error.message}` : "";
        await window.api.notify(
          `Could not open the CSV export folder.${reason}`,
          "error",
        );
      }
      break;
    case "exportBackup":
      try {
        const result = await window.api.exportBackup(S);
        if (!result.canceled) {
          await window.api.notify(
            `Backup exported successfully:\n${result.filePath}`,
          );
        }
      } catch (error) {
        console.error("Failed to export restaurant backup:", error);
        const reason = error && error.message ? `\n\n${error.message}` : "";
        await window.api.notify(
          `Could not export the backup.${reason}`,
          "error",
        );
      }
      break;
    case "importBackup":
      try {
        const result = await window.api.importBackup();
        if (result.canceled) break;
        const data = result.data;
        const valid =
          data &&
          typeof data === "object" &&
          !Array.isArray(data) &&
          Array.isArray(data.tables) &&
          data.tables.every(
            (table) =>
              table &&
              Array.isArray(table.seats) &&
              table.seats.every((seat) => seat && Array.isArray(seat.orders)),
          ) &&
          Array.isArray(data.categories) &&
          data.categories.every(
            (category) => category && Array.isArray(category.items),
          ) &&
          (data.sales === undefined ||
            (Array.isArray(data.sales) &&
              data.sales.every(
                (bill) =>
                  bill &&
                  Array.isArray(bill.seats) &&
                  bill.seats.every(
                    (seat) => seat && Array.isArray(seat.orders),
                  ),
              ))) &&
          (data.takeaways === undefined ||
            (Array.isArray(data.takeaways) &&
              data.takeaways.every(
                (order) => order && Array.isArray(order.orders),
              ))) &&
          (data.expenses === undefined ||
            (Array.isArray(data.expenses) &&
              data.expenses.every(
                (expense) =>
                  expense &&
                  typeof expense.id === "string" &&
                  typeof expense.description === "string" &&
                  Number.isSafeInteger(Number(expense.amount)) &&
                  Number(expense.amount) > 0 &&
                  typeof expense.date === "string" &&
                  /^\d{4}-\d{2}-\d{2}$/.test(expense.date) &&
                  dayOf(dateOf(expense.date).getTime()) === expense.date,
              ))) &&
          (data.manualLogReminders === undefined ||
            (Array.isArray(data.manualLogReminders) &&
              data.manualLogReminders.every(
                (reminder) =>
                  reminder &&
                  typeof reminder.id === "string" &&
                  typeof reminder.reference === "string" &&
                  Number.isFinite(Number(reminder.total)) &&
                  Number.isFinite(Number(reminder.createdAt)) &&
                  typeof reminder.paymentMethod === "string",
              )));
        if (!valid)
          throw new Error("The selected file is not a valid Meja backup.");
        if (
          !(await window.api.confirm(
            "Import this backup? It will replace the restaurant data currently on this device.",
          ))
        )
          break;
        S = {
          ...data,
          canvas: data.canvas || { w: 1000, h: 640 },
          sales: data.sales || [],
          takeaways: data.takeaways || [],
          expenses: data.expenses || [],
          manualLogReminders: data.manualLogReminders || [],
          tkCount: data.tkCount || { day: "", n: 0 },
        };
        syncReminderSound();
        ensureOrderDates();
        selT = null;
        selS = null;
        selTa = null;
        histDay = dayOf(Date.now());
        commit();
      } catch (error) {
        console.error("Failed to import restaurant backup:", error);
        const reason = error && error.message ? `\n\n${error.message}` : "";
        await window.api.notify(
          `Could not import the backup.${reason}`,
          "error",
        );
      }
      break;
    case "exportReport":
      try {
        const result = await window.api.exportReport({
          day: histDay,
          bills: S.sales.filter((bill) => bill.day === histDay),
        });
        if (!result.canceled) {
          await window.api.notify(
            `Daily report exported successfully:\n${result.filePath}`,
          );
        }
      } catch (error) {
        console.error("Failed to export daily sales report:", error);
        const reason = error && error.message ? `\n\n${error.message}` : "";
        await window.api.notify(
          `Could not export the daily report.${reason}`,
          "error",
        );
      }
      break;
    case "tab":
      view = d.v;
      render();
      break;
    case "toggleTheme":
      themeMode = themeMode === "dark" ? "light" : "dark";
      try {
        localStorage.setItem("resto-manager-theme", themeMode);
      } catch (error) {
        console.warn("Could not save theme preference:", error);
      }
      applyTheme();
      render();
      break;
    case "toggleReminderSound":
      if (reminderSoundEnabled) stopReminderSound();
      else startReminderSound();
      renderPaymentReminders();
      break;
    case "toggleReminderPanel":
      remindersCollapsed = !remindersCollapsed;
      renderPaymentReminders();
      break;
    case "confirmManualLog":
      S.manualLogReminders = S.manualLogReminders.filter(
        (reminder) => reminder.id !== d.id,
      );
      syncReminderSound();
      commit();
      break;
    case "youtubeHome":
      $("#youtube-webview")?.loadURL("https://www.youtube.com/");
      break;
    case "youtubeReload":
      $("#youtube-webview")?.reload();
      break;
    case "goHistory":
      histDay = dayOf(Date.now());
      view = "history";
      render();
      break;
    case "addExpense": {
      const amount = Number($("#expense-amount").value);
      const description = $("#expense-description").value.trim();
      const date = $("#expense-date").value;
      if (
        !Number.isSafeInteger(amount) ||
        amount <= 0 ||
        !description ||
        !date ||
        dayOf(dateOf(date).getTime()) !== date
      ) {
        await window.api.notify(
          "Enter a valid amount, description, and date for the expense.",
          "error",
        );
        break;
      }
      S.expenses.push({ id: uid(), amount, description, date });
      statsMonth = date.slice(0, 7);
      commit();
      break;
    }
    case "delExpense":
      if (
        await window.api.confirm(
          "Remove this expense from the monthly records?",
        )
      ) {
        S.expenses = S.expenses.filter((expense) => expense.id !== d.id);
        commit();
      }
      break;
    case "addTable": {
      const r = d.shape === "round",
        n = S.tables.length;
      const nt = {
        id: uid(),
        name: "T" + (n + 1),
        shape: d.shape,
        x: 120 + (n % 6) * 40,
        y: 110 + (n % 6) * 40,
        rot: 0,
        w: r ? 96 : 140,
        h: r ? 96 : 76,
        seats: [mkSeat(), mkSeat(), mkSeat(), mkSeat()],
      };
      S.tables.push(nt);
      selT = nt.id;
      commit();
      break;
    }
    case "checkoutMethod": {
      const method = d.m === "qr" ? "qr" : "cash";
      if (d.owner === "table") {
        const table = S.tables.find((x) => x.id === d.id);
        if (table) table.paymentMethod = method;
      } else if (d.owner === "seat") {
        for (const table of S.tables) {
          const seat = table.seats.find((x) => x.id === d.id);
          if (seat) {
            seat.paymentMethod = method;
            break;
          }
        }
      } else {
        const order = S.takeaways.find((x) => x.id === d.id);
        if (order) order.paymentMethod = method;
      }
      commit();
      break;
    }
    case "chairReset":
      if (t) {
        t.seats.forEach((s) => delete s.pos);
        commit();
      }
      break;
    case "seatAdd":
      if (t && t.seats.length < 14) {
        t.seats.push(mkSeat());
        commit();
      }
      break;
    case "seatDel":
      if (
        t &&
        t.seats.length > 1 &&
        (!t.seats.at(-1).orders.length ||
          (await window.api.confirm(
            "The last seat has orders. Remove it anyway?",
          )))
      ) {
        t.seats.pop();
        commit();
      }
      break;
    case "shape":
      if (t) {
        t.shape = d.s;
        if (d.s === "round" || d.s === "square")
          t.w = t.h = Math.round((t.w + t.h) / 2);
        else if (t.w === t.h)
          t.h = Math.round(t.w * (d.s === "oval" ? 0.7 : 0.55));
        commit();
      }
      break;
    case "orient":
      if (t && (d.o === "v") === t.w > t.h) {
        [t.w, t.h] = [t.h, t.w];
        commit();
      }
      break;
    case "rotBy":
      if (t) {
        t.rot = d.d === "0" ? 0 : ((((t.rot || 0) + +d.d) % 360) + 360) % 360;
        commit();
      }
      break;
    case "delTable":
      if (t && (await window.api.confirm(`Delete ${t.name}?`))) {
        S.tables = S.tables.filter((x) => x !== t);
        selT = null;
        commit();
      }
      break;
    case "pickSeat":
      selS = d.seat;
      render();
      break;
    case "color":
      if (f) {
        f.s.color = d.c;
        commit();
      }
      break;
    case "ordCat":
      ordCat = d.id;
      render();
      break;
    case "addItem": {
      const L = curLines();
      if (!L) break;
      const it = S.categories
        .flatMap((c) => c.items)
        .find((i) => i.id === d.id);
      if (!it) break;
      if (
        view === "orders" &&
        f &&
        !(await window.api.confirm(
          `Add ${it.name} to ${f.t.name}, seat ${f.t.seats.indexOf(f.s) + 1}?`,
        ))
      )
        break;
      if (view === "orders" && f && !validDay(f.t.orderDay))
        f.t.orderDay = dayOf(Date.now());
      const ex = L.find((l) => l.itemId === it.id && !l.extra);
      ex
        ? ex.qty++
        : L.push({
            id: uid(),
            itemId: it.id,
            name: it.name,
            price: it.price,
            qty: 1,
            extra: 0,
          });
      commit();
      break;
    }
    case "qty": {
      const L = curLines();
      if (!L) break;
      const k = L.findIndex((x) => x.id === d.l);
      L[k].qty += +d.d;
      if (L[k].qty < 1) L.splice(k, 1);
      commit();
      break;
    }
    case "newTa": {
      const day = dayOf(Date.now());
      if (S.tkCount.day !== day) S.tkCount = { day, n: 0 };
      const o = {
        id: uid(),
        no: ++S.tkCount.n,
        name: "",
        ts: Date.now(),
        day,
        timing: d.t,
        paymentMethod: "cash",
        orders: [],
      };
      S.takeaways.push(o);
      selTa = o.id;
      commit();
      break;
    }
    case "pickTa":
      selTa = d.id;
      render();
      break;
    case "taTiming": {
      const o = S.takeaways.find((x) => x.id === selTa);
      if (o) {
        o.timing = d.t;
        commit();
      }
      break;
    }
    case "taCancel":
      if (selTa && (await window.api.confirm("Cancel this takeaway order?"))) {
        S.takeaways = S.takeaways.filter((x) => x.id !== selTa);
        selTa = null;
        commit();
      }
      break;
    case "taPay": {
      const o = S.takeaways.find((x) => x.id === selTa);
      if (!o || !o.orders.length) break;
      const itemSummary = o.orders
        .map((item) => `${item.qty} × ${item.name} — ${idr(lineTotal(item))}`)
        .join("\n");
      if (
        !(await window.api.confirm(
          `Mark ${taName(o)} as paid with ${paymentLabel(o.paymentMethod || "cash")}?\n\n${itemSummary}\n\nTotal: ${idr(ordTotal(o.orders))}`,
        ))
      )
        break;
      const now = Date.now();
      S.sales.push({
        id: uid(),
        ts: now,
        day: o.day || dayOf(now),
        kind: "takeaway",
        timing: o.timing,
        paymentMethod: o.paymentMethod || "cash",
        table: taName(o),
        total: ordTotal(o.orders),
        seats: [
          {
            n: 1,
            color: "",
            orders: o.orders.map((l) => ({
              name: l.name,
              itemId: l.itemId,
              price: l.price,
              qty: l.qty,
              extra: l.extra || 0,
              cat: catOf(l.itemId),
            })),
          },
        ],
      });
      recordManualLogReminder(S.sales[S.sales.length - 1]);
      S.takeaways = S.takeaways.filter((x) => x.id !== o.id);
      selTa = null;
      commit(true);
      break;
    }
    case "histScope":
      histScope = d.s;
      render();
      break;
    case "histFilter":
      histFilter = d.f;
      render();
      break;
    case "addCat": {
      const n = $("#nc").value.trim();
      if (n) {
        S.categories.push({
          id: uid(),
          name: n,
          color: $("#ncc").value,
          items: [],
        });
        commit();
      }
      break;
    }
    case "delCat":
      if (await window.api.confirm("Delete this category and its items?")) {
        S.categories = S.categories.filter((c) => c.id !== d.id);
        commit();
      }
      break;
    case "addMenuItem": {
      const n = $("#in-" + d.id).value.trim(),
        p = +$("#ip-" + d.id).value;
      if (n && p >= 0) {
        S.categories
          .find((c) => c.id === d.id)
          .items.push({ id: uid(), name: n, price: p });
        commit();
      }
      break;
    }
    case "delItem": {
      const c = S.categories.find((c) => c.id === d.cat);
      const item = c && c.items.find((i) => i.id === d.id);
      if (
        !item ||
        !(await window.api.confirm(`Remove ${item.name} from the menu?`))
      )
        break;
      c.items = c.items.filter((i) => i.id !== d.id);
      commit();
      break;
    }
    case "payMode":
      payMode = d.m;
      render();
      break;
    case "paid": {
      const tb = S.tables.find((x) => x.id === d.id);
      if (!tb) break;
      const paymentMethod = tb.paymentMethod || "cash";
      const itemSummary = tb.seats
        .flatMap((seat, index) =>
          seat.orders.map(
            (item) =>
              `Seat ${index + 1}: ${item.qty} × ${item.name} — ${idr(lineTotal(item))}`,
          ),
        )
        .join("\n");
      if (
        !(await window.api.confirm(
          `Mark ${tb.name} as paid with ${paymentLabel(paymentMethod)}?\n\n${itemSummary}\n\nTotal: ${idr(tableTotal(tb))}\n\nThe bill will be saved to History and the table cleared.`,
        ))
      )
        break;
      const seats = tb.seats
        .map((s, i) => ({
          n: i + 1,
          color: s.color,
          paymentMethod,
          orders: s.orders.map((l) => ({
            name: l.name,
            itemId: l.itemId,
            price: l.price,
            qty: l.qty,
            extra: l.extra || 0,
            cat: catOf(l.itemId),
          })),
        }))
        .filter((s) => s.orders.length);
      const now = Date.now();
      S.sales.push({
        id: uid(),
        ts: now,
        day: tb.orderDay || dayOf(now),
        table: tb.name,
        paymentMethod,
        total: tableTotal(tb),
        seats,
      });
      recordManualLogReminder(S.sales[S.sales.length - 1]);
      tb.seats.forEach((s) => {
        s.orders = [];
        s.color = "";
      });
      delete tb.orderDay;
      tb.paymentMethod = "cash";
      commit(true);
      break;
    }
    case "paidSeat": {
      const tb = S.tables.find((x) => x.id === d.table);
      if (!tb) break;
      const seatIndex = tb.seats.findIndex((x) => x.id === d.id);
      if (seatIndex < 0) break;
      const seat = tb.seats[seatIndex];
      if (!seat.orders.length) break;
      const paymentMethod = seat.paymentMethod || "cash";
      const itemSummary = seat.orders
        .map((item) => `${item.qty} × ${item.name} — ${idr(lineTotal(item))}`)
        .join("\n");
      if (
        !(await window.api.confirm(
          `Mark Seat ${seatIndex + 1} at ${tb.name} as paid with ${paymentLabel(paymentMethod)}?\n\n${itemSummary}\n\nSeat total: ${idr(seatTotal(seat))}\n\nOnly this seat's orders will be cleared.`,
        ))
      )
        break;
      const now = Date.now();
      S.sales.push({
        id: uid(),
        ts: now,
        day: tb.orderDay || dayOf(now),
        table: `${tb.name} · Seat ${seatIndex + 1}`,
        paymentMethod,
        total: seatTotal(seat),
        seats: [
          {
            n: seatIndex + 1,
            color: seat.color,
            paymentMethod,
            orders: seat.orders.map((line) => ({
              name: line.name,
              itemId: line.itemId,
              price: line.price,
              qty: line.qty,
              extra: line.extra || 0,
              cat: catOf(line.itemId),
            })),
          },
        ],
      });
      recordManualLogReminder(S.sales[S.sales.length - 1]);
      seat.orders = [];
      seat.color = "";
      delete seat.paymentMethod;
      if (!tableTotal(tb)) {
        delete tb.orderDay;
        tb.paymentMethod = "cash";
      }
      commit(true);
      break;
    }
    case "pickDay":
      histDay = d.day;
      render();
      break;
    case "histItem":
      histItem = {
        itemId: d.itemId || null,
        name: d.itemName,
      };
      render();
      break;
    case "clearHistItem":
      histItem = null;
      render();
      break;
    case "dayShift":
      histDay = shiftDay(histDay || dayOf(Date.now()), +d.n);
      render();
      break;
    case "dayToday":
      histDay = dayOf(Date.now());
      render();
      break;
    case "delSale":
      if (
        await window.api.confirm(
          "Remove this bill from history? This cannot be undone.",
        )
      ) {
        S.sales = S.sales.filter((b) => b.id !== d.id);
        commit();
      }
      break;
  }
});

document.addEventListener("change", (e) => {
  const el = e.target,
    d = el.dataset;
  if (!d.act) return;
  const f = selS && find(selS);
  if (d.act === "rot" || d.act === "dim") commit();
  if (d.act === "tableOrderDay") {
    const table = f && f.t;
    if (!table) return;
    if (!validDay(el.value)) {
      render();
      window.api
        .notify("Choose a valid order date.", "error")
        .catch((error) =>
          console.error("Failed to show the order date error:", error),
        );
      return;
    }
    table.orderDay = el.value;
    commit();
  }
  if (d.act === "taDay") {
    const order = S.takeaways.find((x) => x.id === selTa);
    if (!order) return;
    if (!validDay(el.value)) {
      render();
      window.api
        .notify("Choose a valid order date.", "error")
        .catch((error) =>
          console.error("Failed to show the order date error:", error),
        );
      return;
    }
    order.day = el.value;
    commit();
  }
  if (d.act === "histDate" && el.value) {
    histDay = el.value;
    render();
  }
  if (d.act === "statsMonth" && el.value) {
    statsMonth = el.value;
    render();
  }
  if (d.act === "tname") {
    S.tables.find((x) => x.id === selT).name = el.value.trim() || "Table";
    commit();
  }
  if (d.act === "extra") {
    const L = curLines(),
      l = L && L.find((x) => x.id === d.l);
    if (l) {
      l.extra = Math.max(0, +el.value || 0);
      commit();
    }
  }
  if (d.act === "taName") {
    const o = S.takeaways.find((x) => x.id === selTa);
    if (o) {
      o.name = el.value.trim();
      commit();
    }
  }
  if (d.act === "customColor" && f) {
    f.s.color = el.value;
    commit();
  }
  if (d.act === "catName") {
    S.categories.find((c) => c.id === d.id).name = el.value;
    commit();
  }
  if (d.act === "catColor") {
    S.categories.find((c) => c.id === d.id).color = el.value;
    commit();
  }
  if (d.act === "itemName") {
    const category = S.categories.find((c) => c.id === d.cat);
    const item = category?.items.find((x) => x.id === d.id);
    const name = el.value.trim();
    if (!category || !item) return;
    if (!name) {
      el.value = item.name;
      window.api
        .notify("Menu item names cannot be empty.", "error")
        .catch((error) =>
          console.error("Failed to show the menu validation error:", error),
        );
      return;
    }
    if (item.name !== name) {
      const oldName = item.name;
      item.name = name;
      propagateMenuItemEdit(item, oldName, category);
      commit();
    }
  }
  if (d.act === "price") {
    const category = S.categories.find((c) => c.id === d.cat);
    const item = category?.items.find((x) => x.id === d.id);
    const price = Number(el.value);
    if (
      category &&
      item &&
      Number.isFinite(price) &&
      price >= 0 &&
      item.price !== price
    ) {
      const oldName = item.name;
      item.price = price;
      propagateMenuItemEdit(item, oldName, category);
      commit();
    }
  }
});

document.addEventListener("input", (e) => {
  const el = e.target,
    d = el.dataset,
    t = S.tables.find((x) => x.id === selT);
  if (d.act === "orderSearch") {
    orderSearch = el.value.trim().toLowerCase();
    document.querySelectorAll("[data-item-name]").forEach((item) => {
      item.hidden = orderSearch
        ? !item.dataset.itemName.includes(orderSearch)
        : false;
    });
    return;
  }
  if (el.id === "menu-search") {
    const query = el.value.trim().toLowerCase();
    document.querySelectorAll(".cat-card").forEach((card) => {
      const items = [...card.querySelectorAll(".menu-item")];
      let visibleItems = 0;
      items.forEach((item) => {
        const visible = !query || item.dataset.itemName.includes(query);
        item.hidden = !visible;
        if (visible) visibleItems++;
      });
      const name =
        card.querySelector("[data-act='catName']")?.value.toLowerCase() || "";
      card.hidden = !!query && !name.includes(query) && visibleItems === 0;
    });
    return;
  }
  if (!t || (d.act !== "rot" && d.act !== "dim")) return;
  if (d.act === "rot") {
    t.rot = +el.value;
    $("#rotv").textContent = t.rot + "°";
  } else if (d.k === "s") t.w = t.h = +el.value;
  else t[d.k] = +el.value;
  $("#floor").outerHTML = floor("layout");
});

/* drag: tables, the rotate handle and the canvas handles (only inside the floor, so other clicks are never interrupted) */
const toLocal = (t, p) => {
  const r = (-(t.rot || 0) * Math.PI) / 180,
    cx = t.x + t.w / 2,
    cy = t.y + t.h / 2,
    dx = p.x - cx,
    dy = p.y - cy;
  return {
    x: cx + dx * Math.cos(r) - dy * Math.sin(r),
    y: cy + dx * Math.sin(r) + dy * Math.cos(r),
  };
};
let drag = null;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const toSvg = (e) => {
  const s = $("#floor"),
    p = s.createSVGPoint();
  p.x = e.clientX;
  p.y = e.clientY;
  return p.matrixTransform(s.getScreenCTM().inverse());
};
document.addEventListener("mousedown", (e) => {
  if (view !== "layout" || !e.target.closest("#floor")) return;
  const p = toSvg(e),
    cv = e.target.closest("[data-canvas]"),
    cur = S.tables.find((x) => x.id === selT);
  if (cv) {
    drag = {
      kind: "canvas",
      m: cv.dataset.canvas,
      ox: S.canvas.w - p.x,
      oy: S.canvas.h - p.y,
    };
    return;
  }
  if (cur && e.target.closest("[data-rot]")) {
    drag = { kind: "rot", t: cur };
    return;
  }
  const ch = e.target.closest("[data-chair]");
  if (ch) {
    const { t, s } = find(ch.dataset.chair),
      lp = toLocal(t, p),
      cp = seatPos(t, t.seats.indexOf(s)),
      changed = selT !== t.id;
    selT = t.id;
    drag = { kind: "chair", t, s, ox: cp.x - lp.x, oy: cp.y - lp.y };
    if (changed) render();
    return;
  }
  const g = e.target.closest("[data-table]");
  if (!g) {
    if (selT) {
      selT = null;
      render();
    }
    return;
  }
  const t = S.tables.find((x) => x.id === g.dataset.table),
    changed = selT !== t.id;
  selT = t.id;
  drag = { kind: "move", t, dx: p.x - t.x, dy: p.y - t.y };
  if (changed) render();
});
document.addEventListener("mousemove", (e) => {
  if (!drag) return;
  const p = toSvg(e),
    t = drag.t;
  if (drag.kind === "canvas") {
    if (drag.m.includes("x"))
      S.canvas.w = clamp(Math.round((p.x + drag.ox) / 10) * 10, 600, 3000);
    if (drag.m.includes("y"))
      S.canvas.h = clamp(Math.round((p.y + drag.oy) / 10) * 10, 400, 2400);
  } else if (drag.kind === "rot") {
    const a =
      (Math.atan2(p.y - (t.y + t.h / 2), p.x - (t.x + t.w / 2)) * 180) /
        Math.PI +
      90;
    t.rot = (((Math.round(a / 5) * 5) % 360) + 360) % 360;
  } else if (drag.kind === "chair") {
    const lp = toLocal(t, p),
      cx = t.x + t.w / 2,
      cy = t.y + t.h / 2;
    drag.s.pos = {
      x: Math.round(lp.x + drag.ox - cx),
      y: Math.round(lp.y + drag.oy - cy),
    };
  } else {
    t.x = clamp(p.x - drag.dx, 40, S.canvas.w - 40 - t.w);
    t.y = clamp(p.y - drag.dy, 50, S.canvas.h - 50 - t.h);
  }
  drag.moved = true;
  $("#floor").outerHTML = floor("layout");
});
document.addEventListener("mouseup", () => {
  if (drag) {
    if (drag.moved) save();
    drag = null;
    render();
  }
});

document.addEventListener("keydown", (e) => {
  if (e.altKey && /^[1-7]$/.test(e.key)) {
    const tabs = [
      "layout",
      "orders",
      "takeaway",
      "menu",
      "cashier",
      "history",
      "monthly",
    ];
    view = tabs[Number(e.key) - 1];
    orderSearch = "";
    render();
    e.preventDefault();
    return;
  }
  if (
    e.key === "/" &&
    !["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName)
  ) {
    const search = $("#order-search");
    if (search) {
      search.focus();
      e.preventDefault();
    }
  }
  if (
    e.key === "Escape" &&
    document.activeElement?.classList.contains("search-input")
  ) {
    document.activeElement.value = "";
    document.activeElement.dispatchEvent(new Event("input", { bubbles: true }));
  }
});

(async () => {
  loadTheme();
  S = (await window.api.load()) || defaults();
  view = "home";
  S.canvas ||= { w: 1000, h: 640 };
  S.sales ||= [];
  S.takeaways ||= [];
  S.expenses ||= [];
  if (!Array.isArray(S.manualLogReminders)) S.manualLogReminders = [];
  S.tkCount ||= { day: "", n: 0 };
  ensureOrderDates();
  render();
  save();
})();
