// Cảnh báo độ ẩm / CO₂ cho nấm bào ngư trồng tại nhà (sân thượng, ban công, sân nhỏ).
// - Chỉ báo khi 2 mẫu liên tiếp cùng vượt ngưỡng (tránh nhảy do 1 lần đọc nhiễu).
// - Có trễ (hysteresis): phải về hẳn trong ngưỡng một khoảng mới coi là hết cảnh báo.
// - Báo bằng khung trên trang + tiếng bíp + thông báo hệ thống (nếu cho phép) + lịch sử.
(() => {
const $ = id => document.getElementById(id);
const CONFIRM = 2;                     // số mẫu liên tiếp để đổi trạng thái
const LOST_AFTER = 3;                  // số mẫu lỗi liên tiếp -> báo mất tín hiệu

const outdoorHint = () => {
  const o = window.outdoor; if (!o) return '';
  if (o.hum < 60) return ` Ngoài trời đang khô (${Math.round(o.hum)}%) nên giàn nấm mất ẩm nhanh — phun thêm cả nền và vách che.`;
  if (o.temp >= 33) return ` Ngoài trời đang nóng (${Math.round(o.temp)}°C) — che lưới đen, phun làm mát mái/nền vào buổi trưa.`;
  return '';
};

// Mỗi luật: hàm phân loại theo giá trị (có trễ `m` khi đang ở trạng thái cảnh báo) + nội dung.
const RULES = {
  hum: {
    label: 'Độ ẩm', unit: '%', margin: 1.5,
    classify(v, m, cur) {
      const w = cur.startsWith('wet') ? m : 0, d = cur.startsWith('dry') ? m : 0;
      if (v > 95 - w)  return 'wetBad';
      if (v > 92 - w)  return 'wetWarn';
      if (v < 70 + d)  return 'dryBad';
      if (v < 80 + d)  return 'dryWarn';
      return 'ok';
    },
    states: {
      wetBad:  {lv:'bad',  icon:'💦', title:'Độ ẩm quá cao',
        tip:'Nguy cơ nấm úng, thối gốc, nhiễm khuẩn vàng. Ngừng phun sương, vén bạt/mở cửa lều cho thoáng, kiểm tra mũ nấm có đọng nước không.'},
      wetWarn: {lv:'warn', icon:'💧', title:'Độ ẩm hơi cao',
        tip:'Giảm số lần phun, tránh phun trực tiếp lên mũ nấm. Giữ lối thoát gió.'},
      dryWarn: {lv:'warn', icon:'🌤️', title:'Độ ẩm hơi thấp',
        tip:'Phun sương thêm 1–2 lần (hạt mịn, phun lên vách và không khí, không xối lên bịch).'},
      dryBad:  {lv:'bad',  icon:'🔥', title:'Độ ẩm quá thấp',
        tip:'Nấm dễ khô mép, nứt mũ, teo quả thể. Phun sương ngay, tưới ướt nền/bao tải quanh giàn, che lưới đen chắn nắng và gió lùa.'},
    },
  },
  co2: {
    label: 'CO₂', unit: 'ppm', margin: 60,
    classify(v, m) {
      if (v > 1500 - m) return 'bad';
      if (v > 1000 - m) return 'warn';
      return 'ok';
    },
    states: {
      warn: {lv:'warn', icon:'🌫️', title:'CO₂ đang tăng',
        tip:'Thiếu thông gió — nấm sẽ ra cuống dài, mũ nhỏ. Mở rèm/cửa lều 15–30 phút, giữ ẩm bằng phun sương sau khi mở.'},
      bad:  {lv:'bad',  icon:'⚠️', title:'CO₂ quá cao',
        tip:'Mở thoáng ngay hoặc bật quạt hút. Nếu giàn đặt trong góc kín (gầm cầu thang, phòng kho) nên chuyển ra nơi thoáng hơn hoặc giảm mật độ bịch.'},
    },
  },
};

const state = {}, pending = {}, lostCount = {};
const active = new Map();              // key -> {lv, icon, title, tip, value}
let muted = false;
try { muted = localStorage.getItem('alertMuted') === '1'; } catch {}

function fmt(k, v){ return k === 'co2' ? Math.round(v)+' ppm' : v.toFixed(1)+' %'; }

function onSample(s){
  for (const [k, r] of Object.entries(RULES)){
    const v = s[k];
    // Mất tín hiệu cảm biến
    if (v == null){
      lostCount[k] = (lostCount[k]||0) + 1;
      if (lostCount[k] === LOST_AFTER) raise(k+':lost', {lv:'warn', icon:'🔌', title:`Không đọc được ${r.label}`,
        tip:'Kiểm tra dây cảm biến, nguồn, hoặc cảm biến bị ướt do phun sương.'}, null, k);
      continue;
    }
    if (lostCount[k] >= LOST_AFTER) clear(k+':lost', `${r.label} đã có tín hiệu lại`);
    lostCount[k] = 0;

    updateValue(k, v);                 // số trên khung cảnh báo luôn là giá trị mới nhất
    const cur = state[k] || 'ok';
    const cand = r.classify(v, cur === 'ok' ? 0 : r.margin, cur);
    if (cand === cur){ pending[k] = null; continue; }
    // Đếm mẫu liên tiếp cùng "phía" (đều vượt ngưỡng, hoặc đều bình thường); lấy mức mới nhất.
    if (!pending[k] || (pending[k].to === 'ok') !== (cand === 'ok')) pending[k] = {to:cand, n:0};
    else pending[k].to = cand;
    if (++pending[k].n < CONFIRM) continue;
    pending[k] = null; state[k] = cand;
    if (cand === 'ok') clear(k, `${r.label} đã về mức tốt (${fmt(k, v)})`);
    else raise(k, r.states[cand], v, k);
  }
  render();
}

function raise(key, info, value, metric){
  const prev = active.get(key);
  active.set(key, {...info, value, metric});
  const worse = !prev || (prev.lv === 'warn' && info.lv === 'bad');
  const msg = `${info.title}${value!=null ? ' — '+fmt(metric, value) : ''}`;
  addLog(info.lv, info.icon+' '+msg);
  if (worse){ beep(info.lv); notify(msg, info.tip); }
}
function clear(key, text){
  if (!active.delete(key)) return;
  addLog('good', '✅ '+text);
  flashGood(text);
}
function updateValue(k, v){ const a = active.get(k); if (a) a.value = v; }

let goodMsg = null, goodTimer;
function flashGood(t){ goodMsg = t; clearTimeout(goodTimer); goodTimer = setTimeout(()=>{ goodMsg = null; render(); }, 8000); }

function render(){
  const box = $('alerts'); if (!box) return;
  const items = [...active.values()].sort((a,b)=> (b.lv==='bad') - (a.lv==='bad'));
  box.innerHTML = items.map(a => `<div class="alert ${a.lv}"><div class="ai">${a.icon}</div><div>
      <b>${a.title}${a.value!=null ? ' · '+fmt(a.metric, a.value) : ''}</b>
      <div class="tip">${a.tip}${a.metric==='hum' && a.title.includes('thấp') ? outdoorHint() : ''}</div></div></div>`).join('')
    + (goodMsg && !items.length ? `<div class="alert good"><div class="ai">✅</div><div><b>${goodMsg}</b></div></div>` : '');
}

function addLog(lv, text){
  const ul = $('alertLog'); if (!ul) return;
  if (ul.querySelector('.muted')) ul.innerHTML = '';
  const li = document.createElement('li');
  li.innerHTML = `<span class="t">${new Date().toLocaleTimeString('vi-VN')}</span>${text}`;
  li.style.color = lv==='bad' ? 'var(--bad)' : lv==='warn' ? 'var(--warn)' : 'var(--ok)';
  ul.prepend(li);
  while (ul.children.length > 50) ul.lastChild.remove();
}

// --- Âm thanh (Web Audio, không cần file) ---
let ctx;
function beep(lv){
  if (muted) return;
  try {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    const n = lv === 'bad' ? 3 : 1;
    for (let i=0;i<n;i++){
      const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + i*0.28;
      o.frequency.value = lv === 'bad' ? 880 : 660; o.type = 'sine';
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t+0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t+0.22);
      o.connect(g).connect(ctx.destination); o.start(t); o.stop(t+0.24);
    }
  } catch {}
}
function notify(title, body){
  if (!('Notification' in window) || Notification.permission !== 'granted' || !document.hidden) return;
  try { new Notification('🍄 '+title, {body, tag:title}); } catch {}
}

function syncButtons(){
  $('mute').textContent = muted ? '🔕 Âm thanh: tắt' : '🔔 Âm thanh: bật';
  const nb = $('notify');
  if (!('Notification' in window)) nb.hidden = true;
  else if (Notification.permission === 'granted'){ nb.textContent = '📣 Thông báo hệ thống: bật'; nb.disabled = true; }
  else if (Notification.permission === 'denied'){ nb.textContent = '📣 Thông báo bị chặn trong trình duyệt'; nb.disabled = true; }
}
$('mute').addEventListener('click', ()=>{
  muted = !muted; try { localStorage.setItem('alertMuted', muted?'1':'0'); } catch {}
  if (!muted) beep('warn');            // bấm cũng mở khoá âm thanh của trình duyệt
  syncButtons();
});
$('notify').addEventListener('click', async ()=>{ try { await Notification.requestPermission(); } catch {} syncButtons(); });
// Trình duyệt chỉ cho phát âm thanh sau khi người dùng tương tác 1 lần
addEventListener('pointerdown', ()=>{ try { ctx = ctx || new AudioContext(); ctx.resume(); } catch {} }, {once:true});

addEventListener('sample', e => onSample(e.detail));
addEventListener('outdoor', render);
syncButtons();
})();
