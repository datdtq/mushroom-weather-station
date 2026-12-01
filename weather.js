// Thời tiết ngoài trời từ Open-Meteo (miễn phí, không cần API key, hỗ trợ CORS).
const WMO = {
  0:['☀️','Trời quang'],1:['🌤️','Ít mây'],2:['⛅','Mây rải rác'],3:['☁️','Nhiều mây'],
  45:['🌫️','Sương mù'],48:['🌫️','Sương mù đóng băng'],
  51:['🌦️','Mưa phùn nhẹ'],53:['🌦️','Mưa phùn'],55:['🌧️','Mưa phùn dày'],
  56:['🌧️','Mưa phùn lạnh'],57:['🌧️','Mưa phùn lạnh'],
  61:['🌦️','Mưa nhẹ'],63:['🌧️','Mưa vừa'],65:['🌧️','Mưa to'],66:['🌧️','Mưa lạnh'],67:['🌧️','Mưa lạnh to'],
  71:['🌨️','Tuyết nhẹ'],73:['🌨️','Tuyết'],75:['❄️','Tuyết dày'],77:['🌨️','Hạt tuyết'],
  80:['🌦️','Mưa rào nhẹ'],81:['🌧️','Mưa rào'],82:['⛈️','Mưa rào rất to'],85:['🌨️','Mưa tuyết'],86:['🌨️','Mưa tuyết to'],
  95:['⛈️','Dông'],96:['⛈️','Dông kèm mưa đá'],99:['⛈️','Dông, mưa đá lớn'],
};
const wmo = c => WMO[c] || ['❔','Không rõ'];
const $ = id => document.getElementById(id);
window.outdoor = null;                       // sensor.js dùng để so sánh

const DEFAULT = {name:'Đà Lạt', sub:'Lâm Đồng, Việt Nam', lat:11.9404, lon:108.4583};
function loadSaved(){ try { return JSON.parse(localStorage.getItem('place')) || DEFAULT; } catch { return DEFAULT; } }
function save(p){ try { localStorage.setItem('place', JSON.stringify(p)); } catch {} }

async function loadWeather(p){
  $('place').textContent = p.name; $('placeSub').textContent = p.sub || `${p.lat.toFixed(2)}, ${p.lon.toFixed(2)}`;
  const u = new URL('https://api.open-meteo.com/v1/forecast');
  u.search = new URLSearchParams({
    latitude:p.lat, longitude:p.lon, timezone:'auto', forecast_days:7,
    current:'temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,precipitation,surface_pressure,cloud_cover,is_day',
    hourly:'temperature_2m,relative_humidity_2m,precipitation_probability',
    daily:'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
  });
  try {
    const r = await fetch(u); if (!r.ok) throw new Error('HTTP '+r.status);
    render(await r.json());
  } catch(e){ $('placeSub').textContent = 'Không tải được thời tiết: '+e.message; }
}

function render(d){
  const c = d.current, [ic, desc] = wmo(c.weather_code);
  window.outdoor = {temp:c.temperature_2m, hum:c.relative_humidity_2m};
  window.dispatchEvent(new Event('outdoor'));
  $('wIcon').textContent = c.is_day===0 && c.weather_code<=1 ? '🌙' : ic;
  $('wTemp').textContent = Math.round(c.temperature_2m)+'°';
  $('wDesc').textContent = `${desc} · cảm giác như ${Math.round(c.apparent_temperature)}°`;
  $('wStats').innerHTML = [
    ['💧 Độ ẩm', c.relative_humidity_2m+' %'], ['💨 Gió', c.wind_speed_10m+' km/h'],
    ['🌧️ Lượng mưa', c.precipitation+' mm'], ['☁️ Mây', c.cloud_cover+' %'],
    ['🧭 Áp suất', Math.round(c.surface_pressure)+' hPa'], ['🕒 Múi giờ', d.timezone_abbreviation||d.timezone],
  ].map(([k,v])=>`<div><span>${k}</span><br><b>${v}</b></div>`).join('');
  $('updated').textContent = 'Cập nhật '+new Date().toLocaleTimeString('vi-VN');

  // 24 giờ tới, tính từ giờ hiện tại của khu vực
  const start = Math.max(0, d.hourly.time.findIndex(t => t >= c.time.slice(0,13)));
  drawHourly(d.hourly, start);

  $('days').innerHTML = d.daily.time.map((t,i)=>{
    const dt = new Date(t+'T00:00'), name = i===0?'Hôm nay':dt.toLocaleDateString('vi-VN',{weekday:'short'});
    return `<div class="day"><div class="muted small">${name}</div><div class="ic">${wmo(d.daily.weather_code[i])[0]}</div>
      <div class="hi">${Math.round(d.daily.temperature_2m_max[i])}°</div><div class="lo">${Math.round(d.daily.temperature_2m_min[i])}°</div>
      <div class="small" style="color:#58a6ff">☔ ${d.daily.precipitation_probability_max[i] ?? 0}%</div></div>`;
  }).join('');
}

let lastHourly = null;
function drawHourly(h, start){
  lastHourly = [h, start];
  const cv = $('hourly'), dpr = devicePixelRatio||1, W = cv.clientWidth, H = 170;
  cv.width = W*dpr; cv.height = H*dpr; const g = cv.getContext('2d'); g.scale(dpr,dpr);
  const T = h.temperature_2m.slice(start,start+24), Hu = h.relative_humidity_2m.slice(start,start+24),
        P = h.precipitation_probability.slice(start,start+24), labels = h.time.slice(start,start+24);
  if (T.length < 2) return;
  const top = 18, bot = H-22, lo = Math.min(...T)-1, hi = Math.max(...T)+1;
  const x = i => 14 + i*(W-28)/(T.length-1), yT = v => bot-(v-lo)/(hi-lo)*(bot-top), yP = v => bot-v/100*(bot-top);
  // mưa: cột
  g.fillStyle = '#58a6ff33';
  P.forEach((v,i)=>{ const bw=(W-28)/T.length*0.6; g.fillRect(x(i)-bw/2, yP(v||0), bw, bot-yP(v||0)); });
  // độ ẩm: đường nét đứt
  g.setLineDash([4,4]); g.strokeStyle='#58a6ff'; g.lineWidth=1.5; g.beginPath();
  Hu.forEach((v,i)=> i?g.lineTo(x(i),yP(v)):g.moveTo(x(i),yP(v))); g.stroke(); g.setLineDash([]);
  // nhiệt độ
  g.strokeStyle='#ff7b72'; g.lineWidth=2.5; g.lineJoin='round'; g.beginPath();
  T.forEach((v,i)=> i?g.lineTo(x(i),yT(v)):g.moveTo(x(i),yT(v))); g.stroke();
  g.font='11px system-ui'; g.textAlign='center';
  T.forEach((v,i)=>{ if(i%3) return;
    g.fillStyle='#e6e9ef'; g.fillText(Math.round(v)+'°', x(i), yT(v)-7);
    g.fillStyle='#8a93a6'; g.fillText(labels[i].slice(11,13)+'h', x(i), H-6); });
  g.textAlign='left'; g.fillStyle='#ff7b72'; g.fillText('— Nhiệt độ', 4, 11);
  g.fillStyle='#58a6ff'; g.fillText('- - Độ ẩm   ▮ Khả năng mưa', 74, 11);
}
addEventListener('resize', ()=> lastHourly && drawHourly(...lastHourly));

// --- Tìm kiếm khu vực (Open-Meteo Geocoding) ---
let results = [], sel = -1, timer;
$('q').addEventListener('input', e=>{
  clearTimeout(timer); const q = e.target.value.trim();
  if (q.length < 2) { $('suggest').hidden = true; return; }
  timer = setTimeout(async ()=>{
    try {
      const r = await fetch('https://geocoding-api.open-meteo.com/v1/search?'+new URLSearchParams({name:q,count:6,language:'vi'}));
      results = (await r.json()).results || [];
    } catch { results = []; }
    sel = -1; showSuggest();
  }, 250);
});
function showSuggest(){
  const ul = $('suggest');
  ul.innerHTML = results.length ? results.map((r,i)=>`<li data-i="${i}" class="${i===sel?'on':''}">${r.name}
      <span class="muted small">${[r.admin1, r.country].filter(Boolean).join(', ')}</span></li>`).join('')
    : '<li class="muted">Không tìm thấy</li>';
  ul.hidden = false;
}
function pick(r){
  const p = {name:r.name, sub:[r.admin1,r.country].filter(Boolean).join(', '), lat:r.latitude, lon:r.longitude};
  save(p); loadWeather(p); $('suggest').hidden = true; $('q').value = '';
}
$('suggest').addEventListener('mousedown', e=>{ const li = e.target.closest('li[data-i]'); if (li) pick(results[li.dataset.i]); });
$('q').addEventListener('keydown', e=>{
  if (e.key==='ArrowDown'){ sel=Math.min(sel+1,results.length-1); showSuggest(); e.preventDefault(); }
  else if (e.key==='ArrowUp'){ sel=Math.max(sel-1,0); showSuggest(); e.preventDefault(); }
  else if (e.key==='Escape') $('suggest').hidden = true;
});
$('search').addEventListener('submit', e=>{ e.preventDefault(); if (results.length) pick(results[Math.max(sel,0)]); });
$('q').addEventListener('blur', ()=> setTimeout(()=> $('suggest').hidden = true, 150));
// --- Vị trí hiện tại của máy ---
// 1) GPS/Wi-Fi của trình duyệt (chính xác, cần cho phép) -> 2) theo IP (chỉ cấp thành phố) -> 3) vị trí lần trước.
let auto = true;                              // true = đang theo vị trí thật; false = người dùng tự chọn khu vực
async function placeName(lat, lon){
  try {
    const r = await fetch('https://api.bigdatacloud.net/data/reverse-geocode-client?'+
      new URLSearchParams({latitude:lat, longitude:lon, localityLanguage:'vi'}));
    const j = await r.json();
    const name = j.city || j.locality || j.principalSubdivision || 'Vị trí của tôi';
    const sub = [j.locality && j.locality!==name ? j.locality : null, j.principalSubdivision!==name ? j.principalSubdivision : null, j.countryName]
      .filter(Boolean).join(', ');
    return {name, sub};
  } catch { return {name:'Vị trí của tôi', sub:''}; }
}
function gps(){
  return new Promise((ok, fail) => navigator.geolocation
    ? navigator.geolocation.getCurrentPosition(p => ok(p.coords), fail, {enableHighAccuracy:false, timeout:10000, maximumAge:5*60*1000})
    : fail(new Error('Không hỗ trợ định vị')));
}
async function ipLocation(){
  const r = await fetch('https://ipwho.is/?lang=vi'); const j = await r.json();
  if (!j.success) throw new Error(j.message || 'IP lookup failed');
  return {name:j.city, sub:[j.region, j.country].filter(Boolean).join(', ')+' · theo IP', lat:j.latitude, lon:j.longitude};
}
async function locate(){
  auto = true;
  $('place').textContent = '📍 Đang xác định vị trí…'; $('placeSub').textContent = '';
  let p;
  try {
    const c = await gps();
    p = {lat:c.latitude, lon:c.longitude, ...(await placeName(c.latitude, c.longitude))};
    p.sub = (p.sub ? p.sub+' · ' : '') + `GPS ±${Math.round(c.accuracy)} m`;
  } catch {
    try { p = await ipLocation(); } catch { p = loadSaved(); p.sub = (p.sub||'')+' · không lấy được vị trí'; }
  }
  p.name = '📍 '+p.name.replace(/^📍 /,'');
  save(p); loadWeather(p);
}
$('geo').addEventListener('click', locate);
const _pick = pick;
pick = r => { auto = false; _pick(r); };      // chọn tay -> tạm ngưng theo vị trí, bấm 📍 để quay lại

locate();                                     // mở web là lấy vị trí hiện tại
setInterval(()=> auto ? locate() : loadWeather(loadSaved()), 10*60*1000);   // làm mới mỗi 10 phút
