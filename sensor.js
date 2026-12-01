// Đọc cảm biến ESP32-P4 trực tiếp qua USB bằng Web Serial API (Chrome/Edge, cần HTTPS hoặc localhost).
// Lần đầu: bấm "Kết nối" để cấp quyền. Lần sau: cắm USB vào là tự nhận (sự kiện 'connect').
(() => {
const $ = id => document.getElementById(id);
const USB_FILTERS = [{usbVendorId:0x1a86}, {usbVendorId:0x303a}, {usbVendorId:0x10c4}, {usbVendorId:0x0403}]; // CH34x, Espressif, CP210x, FTDI
const LINE_RE = /up_ms=(\d+)ms seq=(\d+) lux=(-?[\d.]+)lx temp_ds=(-?[\d.]+)C co2=(\d+)ppm hum=(-?[\d.]+)% temp_dht=(-?[\d.]+)C/;
const M = [
  // Ngưỡng cho nấm bào ngư giai đoạn ra quả, trồng tại nhà (sân thượng, ban công, sân nhỏ).
  {k:'hum',      name:'Độ ẩm',    sensor:'DHT22 · GPIO4',       unit:'%',   dp:1, c:'#58a6ff', ok:[80,92],    warn:[70,95],   th:0.3},
  {k:'lux',      name:'Ánh sáng', sensor:'BH1750 · GPIO7/8',    unit:'lx',  dp:1, c:'#e3b341', ok:[100,1000], warn:[30,2000], th:3},
  {k:'co2',      name:'CO₂',      sensor:'C8 NDIR · GPIO3',     unit:'ppm', dp:0, c:'#a371f7', ok:[400,1000], warn:[400,1500],th:8},
  {k:'temp_ds',  name:'Nhiệt độ', sensor:'DS18B20 · GPIO2',     unit:'°C',  dp:2, c:'#ff7b72', ok:[22,30],    warn:[18,33],   th:0.1},
  {k:'temp_dht', name:'Nhiệt độ', sensor:'DHT22 · GPIO4',       unit:'°C',  dp:1, c:'#f0883e', ok:[22,30],    warn:[18,33],   th:0.2},
];
const N = 60, hist = Object.fromEntries(M.map(m=>[m.k,[]])), el = {};
let port = null, reader = null, latest = null, lastAt = 0;

for (const m of M){
  const d = document.createElement('div'); d.className='card'; d.style.setProperty('--c', m.c);
  d.innerHTML = `<div class="n">${m.name}<span class="badge" data-b></span></div><div class="src">📟 ${m.sensor}</div>
    <div class="v"><span data-v>--</span><small>${m.unit}</small></div><div class="d" data-d>&nbsp;</div><canvas></canvas>`;
  $('cards').appendChild(d);
  el[m.k] = {card:d, v:d.querySelector('[data-v]'), d:d.querySelector('[data-d]'), b:d.querySelector('[data-b]'), cv:d.querySelector('canvas')};
}

function parse(line){
  const m = LINE_RE.exec(line); if (!m) return null;
  const f = Number;
  return { seq:f(m[2]), up_ms:f(m[1]),
    lux: f(m[3])<0 ? null : f(m[3]),       temp_ds: f(m[4])<=-999 ? null : f(m[4]),
    co2: f(m[5])===0 ? null : f(m[5]),      hum: f(m[6])<0 ? null : f(m[6]),
    temp_dht: f(m[7])<=-999 ? null : f(m[7]) };
}
function level(m,v){
  if (v==null) return ['b-bad','lỗi'];
  if (v>=m.ok[0] && v<=m.ok[1]) return ['b-ok','tốt'];
  if (v>=m.warn[0] && v<=m.warn[1]) return ['b-warn','chú ý'];
  return ['b-bad', v<m.ok[0]?'thấp':'cao'];
}
function spark(m){
  const cv = el[m.k].cv, dpr = devicePixelRatio||1, W = cv.clientWidth, H = 44;
  cv.width=W*dpr; cv.height=H*dpr; const g=cv.getContext('2d'); g.scale(dpr,dpr);
  const a = hist[m.k], v = a.filter(x=>x!=null); if (v.length<2) return;
  let lo=Math.min(...v), hi=Math.max(...v); const pad=Math.max((hi-lo)*.2, m.th*2); lo-=pad; hi+=pad;
  const x=i=>W-(a.length-1-i)*(W/(N-1)), y=val=>H-2-(val-lo)/(hi-lo)*(H-4);
  g.beginPath(); let s=false; a.forEach((val,i)=>{ if(val==null) return; s?g.lineTo(x(i),y(val)):g.moveTo(x(i),y(val)); s=true; });
  g.strokeStyle=m.c; g.lineWidth=2; g.lineJoin='round'; g.stroke();
}
function update(s){
  latest = s; lastAt = Date.now();
  for (const m of M){
    const a = hist[m.k], prev = [...a].reverse().find(x=>x!=null), v = s[m.k];
    a.push(v); if (a.length>N) a.shift();
    const e = el[m.k]; e.v.textContent = v==null ? '--' : v.toFixed(m.dp);
    const [cls,txt] = level(m,v); e.b.className='badge '+cls; e.b.textContent=txt;
    if (v!=null && prev!=null){
      const dv=v-prev, up=dv>m.th, dn=dv<-m.th;
      e.d.className='d'+(up?' up':dn?' down':''); e.d.textContent=(up?'▲ ':dn?'▼ ':'● ')+(dv>=0?'+':'')+dv.toFixed(m.dp)+' '+m.unit;
      if (Math.abs(dv)>m.th*3){ e.card.classList.add('flash'); setTimeout(()=>e.card.classList.remove('flash'),900); }
    }
    spark(m);
  }
  renderCompare();
  window.dispatchEvent(new CustomEvent('sample', {detail:s}));   // alerts.js lắng nghe
}
window.__simulate = (line, extra) => { const s = parse(line); if (s) update(Object.assign(s, extra)); return s; };   // demo / test không cần board
function renderCompare(){
  const o = window.outdoor, s = latest;
  const tIn = s ? (s.temp_ds ?? s.temp_dht) : null, hIn = s ? s.hum : null;   // ưu tiên DS18B20, lỗi thì dùng DHT22
  const row = (name, a, b, u) => {
    const diff = a!=null && b!=null ? (a-b) : null;
    return `<div class="cmp"><div class="h">${name}</div>
      <div>🏠 <b>${a==null?'--':a.toFixed(1)}</b> ${u}</div><div>🌤️ <b>${b==null?'--':b.toFixed(1)}</b> ${u}</div>
      <div class="x muted small">${diff==null?'':(diff>=0?'+':'')+diff.toFixed(1)+' '+u}</div></div>`;
  };
  $('compare').innerHTML = `<div class="cmp h"><div></div><div>Trong phòng</div><div>Ngoài trời</div><div class="x">Chênh</div></div>`
    + row('Nhiệt độ', tIn, o?.temp, '°C') + row('Độ ẩm', hIn, o?.hum, '%');
}
addEventListener('outdoor', renderCompare);

function log(t){ const p=$('log'); p.textContent=(p.textContent+t+'\n').slice(-6000); p.scrollTop=p.scrollHeight; }
function setStatus(on, text){ $('sStatus').innerHTML=`<span class="dot ${on?'on':''}"></span>${text}`;
  $('connect').textContent = port ? '⏏ Ngắt kết nối' : '🔌 Kết nối ESP32-P4'; $('connect').classList.toggle('off', !!port); }

async function open(p){
  if (port) return;
  try {
    await p.open({baudRate:115200});
  } catch(e){ setStatus(false, 'Không mở được cổng (đang bị app khác dùng?) — '+e.message); return; }
  port = p;
  // Reset board để firmware chạy lại từ đầu (RTS = EN), giữ DTR nhả để không vào chế độ nạp.
  try { await p.setSignals({dataTerminalReady:false, requestToSend:true});
        await new Promise(r=>setTimeout(r,100));
        await p.setSignals({requestToSend:false}); } catch {}
  const info = p.getInfo();
  setStatus(true, `Đã kết nối USB ${info.usbVendorId?('VID '+info.usbVendorId.toString(16).padStart(4,'0')):''} — chờ dữ liệu…`);
  readLoop(p);
}
async function readLoop(p){
  const dec = new TextDecoder(); let buf = '';
  while (p.readable && port === p){
    reader = p.readable.getReader();
    try {
      for(;;){
        const {value, done} = await reader.read(); if (done) break;
        buf += dec.decode(value, {stream:true});
        let i; while ((i = buf.indexOf('\n')) >= 0){
          const line = buf.slice(0,i).trim(); buf = buf.slice(i+1);
          if (!line) continue;
          const s = parse(line); if (s) update(s); else log(line);
        }
      }
    } catch(e){ log('! '+e.message); break; }
    finally { reader.releaseLock(); reader = null; }
  }
}
async function close(){
  const p = port; port = null;
  try { await reader?.cancel(); } catch {}
  try { await p?.close(); } catch {}
  setStatus(false, 'Đã ngắt kết nối');
}

setInterval(()=>{
  if (!port) return;
  const age = (Date.now()-lastAt)/1000;
  if (lastAt && age < 10) setStatus(true, `Live · mẫu #${latest.seq} · ${age.toFixed(0)} s trước`);
  else if (lastAt) setStatus(false, `Không nhận được dữ liệu ${age.toFixed(0)} s`);
}, 1000);
renderCompare();

if (!('serial' in navigator)){ $('noSerial').hidden=false; $('connect').disabled=true; return; }
$('connect').addEventListener('click', async ()=>{
  if (port) return close();
  try { await open(await navigator.serial.requestPort({filters:USB_FILTERS})); }
  catch(e){ if (e.name!=='NotFoundError') setStatus(false, e.message); }
});
// Cắm USB vào -> tự kết nối (với cổng đã cấp quyền trước đó)
navigator.serial.addEventListener('connect', e => open(e.target));
navigator.serial.addEventListener('disconnect', e => { if (e.target===port){ port=null; setStatus(false,'Đã rút USB — cắm lại để tự kết nối'); } });
navigator.serial.getPorts().then(ps => ps.length ? open(ps[0]) : setStatus(false,'Chưa kết nối — bấm nút để chọn cổng USB'));
})();
