// 澎湖按摩區域分布 — 公開目錄
// 資料來源 data/shops.json,程式不含任何競業分析筆記(那些留在 Notion)

const typeColors = {
  "飯店SPA": "#d97706",
  "中式養生": "#14b8a6",
  "泰式按摩": "#f43f5e",
  "視障按摩": "#6366f1",
  "個人工作室": "#a855f7"
};

let map, markersGroup, shops = [], selectedShopId = null;

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function mapsDirUrl(shop) {
  return `https://www.google.com/maps/dir/?api=1&destination=${shop.lat},${shop.lng}`;
}
function mapsSearchUrl(shop) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(shop.name + " " + shop.address)}`;
}

async function init() {
  try {
    const res = await fetch("data/shops.json", { cache: "no-cache" });
    if (!res.ok) throw new Error(res.status);
    shops = await res.json();
  } catch (e) {
    document.getElementById("shopList").innerHTML =
      '<div class="p-6 text-center text-sm text-rose-600">店家資料載入失敗,請稍後重新整理。</div>';
    return;
  }
  initMap();
  renderStats(shops);
  renderShopList(shops);
  setupEventListeners();
}

function initMap() {
  map = L.map("map", { zoomControl: true }).setView([23.568, 119.580], 14);
  L.tileLayer("https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png", {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
    maxZoom: 20
  }).addTo(map);
  markersGroup = L.layerGroup().addTo(map);
  plotMarkers(shops);
}

function plotMarkers(list) {
  markersGroup.clearLayers();
  list.forEach(shop => {
    const color = typeColors[shop.type] || "#64748b";
    const icon = L.divIcon({
      html: `<div class="flex items-center justify-center w-8 h-8 rounded-full shadow-lg border-2 border-white" style="background-color:${color};">
               <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 10V3L4 14h7v7l9-11h-7z"/></svg>
             </div>`,
      className: "custom-leaflet-icon", iconSize: [32, 32], iconAnchor: [16, 16]
    });
    const marker = L.marker([shop.lat, shop.lng], { icon }).addTo(markersGroup);
    marker.bindPopup(`
      <div class="p-1">
        <span class="text-[10px] font-bold px-2 py-0.5 rounded-full" style="background-color:${color}20;color:${color};">${esc(shop.type)}</span>
        <h3 class="font-bold text-slate-800 text-sm mt-1.5">${esc(shop.name)}</h3>
        <p class="text-xs text-slate-500 mt-0.5">${esc(shop.address)}</p>
        <p class="text-xs font-semibold text-indigo-700 mt-1">預算：${esc(shop.price)}</p>
        <button onclick="openShopDetails(${shop.id})" class="mt-2 w-full bg-slate-800 hover:bg-slate-900 text-white text-[11px] font-medium py-1 px-2 rounded-md transition-colors">查看詳細</button>
      </div>`);
  });
}

function renderShopList(list) {
  const c = document.getElementById("shopList");
  const noResults = document.getElementById("noResults");
  c.innerHTML = "";
  if (list.length === 0) { noResults.classList.remove("hidden"); return; }
  noResults.classList.add("hidden");

  list.forEach(shop => {
    const color = typeColors[shop.type] || "#64748b";
    const tags = shop.services.slice(0, 3)
      .map(t => `<span class="text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded">${esc(t)}</span>`).join("");
    const badge = shop.confirmed
      ? '<span class="text-[9px] bg-emerald-50 text-emerald-600 px-1 py-0.5 rounded border border-emerald-200/50">實址確認</span>'
      : '<span class="text-[9px] bg-amber-50 text-amber-600 px-1 py-0.5 rounded border border-amber-200/50">座標待校正</span>';
    c.insertAdjacentHTML("beforeend", `
      <div class="bg-white p-4 rounded-xl shadow-sm border border-slate-200/60 hover:border-slate-300 hover:shadow-md transition-all cursor-pointer transform hover:-translate-y-0.5" onclick="openShopDetails(${shop.id})">
        <div class="flex justify-between items-start gap-2 mb-1">
          <span class="text-[10px] font-bold px-2 py-0.5 rounded-full" style="background-color:${color}15;color:${color};">${esc(shop.type)}</span>
          ${badge}
        </div>
        <h3 class="font-bold text-slate-800 text-base mb-1">${esc(shop.name)}</h3>
        <p class="text-xs text-slate-500 mb-2.5">${esc(shop.address)}</p>
        <div class="flex flex-wrap gap-1.5 mb-2.5">${tags}</div>
        <div class="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
          <span class="text-slate-400">預估：<strong class="text-indigo-600">${esc(shop.price)}</strong></span>
          <span class="text-cyan-600 font-medium">看詳情 ›</span>
        </div>
      </div>`);
  });
}

function renderStats(list) {
  document.getElementById("stat-total-count").textContent = list.length;
  const prices = list.filter(s => s.minPrice != null).map(s => s.minPrice);
  document.getElementById("stat-avg-price").textContent =
    prices.length ? `NT$${Math.round(prices.reduce((a, b) => a + b, 0) / prices.length)}` : "未公開";
}

window.openShopDetails = function (id) {
  const shop = shops.find(s => s.id === id);
  if (!shop) return;
  selectedShopId = id;
  const color = typeColors[shop.type] || "#64748b";

  const badge = document.getElementById("detailBadge");
  badge.textContent = shop.type;
  badge.style.backgroundColor = `${color}15`;
  badge.style.color = color;
  document.getElementById("detailTitle").textContent = shop.name;
  document.getElementById("detailPrice").textContent = shop.price;
  document.getElementById("detailAddress").querySelector("span").textContent = shop.address;

  const phoneRow = document.getElementById("detailPhoneRow");
  if (shop.phone) {
    phoneRow.classList.remove("hidden");
    const a = document.getElementById("detailPhone");
    a.textContent = shop.phone;
    a.href = `tel:${shop.phone.replace(/[^0-9+]/g, "")}`;
  } else phoneRow.classList.add("hidden");

  const hoursRow = document.getElementById("detailHoursRow");
  if (shop.hours) {
    hoursRow.classList.remove("hidden");
    document.getElementById("detailHours").textContent = shop.hours;
  } else hoursRow.classList.add("hidden");

  const sv = document.getElementById("detailServices");
  sv.innerHTML = "";
  shop.services.forEach(s => {
    const t = document.createElement("span");
    t.className = "text-xs bg-slate-100 text-slate-700 px-2.5 py-1 rounded-lg border border-slate-200/50";
    t.textContent = s;
    sv.appendChild(t);
  });

  document.getElementById("btnGetDirections").href = mapsDirUrl(shop);
  document.getElementById("btnViewOnMaps").href = mapsSearchUrl(shop);

  document.getElementById("detailPanel").classList.remove("translate-y-full");
  map.setView([shop.lat, shop.lng], 16);
  markersGroup.eachLayer(l => {
    const ll = l.getLatLng();
    if (ll.lat === shop.lat && ll.lng === shop.lng) l.openPopup();
  });
};

function closeShopDetails() {
  document.getElementById("detailPanel").classList.add("translate-y-full");
  selectedShopId = null;
}

function setupEventListeners() {
  document.getElementById("searchInput").addEventListener("input", applyFilters);
  const btns = document.querySelectorAll("#categoryFilters button");
  btns.forEach(btn => btn.addEventListener("click", function () {
    btns.forEach(b => { b.classList.remove("bg-indigo-600", "text-white", "shadow-sm"); b.classList.add("bg-slate-100", "text-slate-600"); });
    this.classList.remove("bg-slate-100", "text-slate-600");
    this.classList.add("bg-indigo-600", "text-white", "shadow-sm");
    applyFilters();
  }));
  document.getElementById("priceFilter").addEventListener("change", applyFilters);
  document.getElementById("closeDetailBtn").addEventListener("click", closeShopDetails);
  document.getElementById("closeDetailBar").addEventListener("click", closeShopDetails);
  document.getElementById("resetMapBtn").addEventListener("click", () => {
    map.setView([23.568, 119.580], 14); closeShopDetails(); applyFilters();
  });
}

function applyFilters() {
  const q = document.getElementById("searchInput").value.trim().toLowerCase();
  const active = document.querySelector("#categoryFilters button.bg-indigo-600");
  const type = active ? active.getAttribute("data-type") : "all";
  const price = document.getElementById("priceFilter").value;

  const filtered = shops.filter(shop => {
    const kw = shop.name.toLowerCase().includes(q) ||
      shop.services.some(s => s.toLowerCase().includes(q)) ||
      shop.address.toLowerCase().includes(q);
    const cat = type === "all" || shop.type === type;
    let pr = true;
    if (price !== "all") {
      if (price === "unrevealed") pr = shop.minPrice == null;
      else if (shop.minPrice == null) pr = false;
      else if (price === "under1000") pr = shop.minPrice < 1000;
      else if (price === "1000-2000") pr = shop.minPrice >= 1000 && shop.minPrice <= 2000;
      else if (price === "above2000") pr = shop.minPrice > 2000;
    }
    return kw && cat && pr;
  });

  plotMarkers(filtered);
  renderShopList(filtered);
  renderStats(filtered);
}

window.addEventListener("DOMContentLoaded", init);
