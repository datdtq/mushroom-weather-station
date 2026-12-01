// Dự báo AI 15 phút tới: 7 mô hình LightGBM V2-WF (ONNX) chạy ngay trên trình duyệt bằng onnxruntime-web.
// Nguồn dữ liệu: cảm biến qua USB (sự kiện 'sample') hoặc chế độ demo phát lại dữ liệu thật đã thu.
(() => {
const $ = id => document.getElementById(id);
const C = window.MLCore;
const ORT_VER = '1.20.1';
const NICE = {
  humidity_action:    {icon: '💧', name: 'Độ ẩm',     tip: ['Không cần phun', 'Phun sương trước khi độ ẩm tụt', 'Ngừng phun, mở thoáng']},
  ventilation_action: {icon: '🌬️', name: 'Thông gió', tip: ['Thông gió đang ổn', 'Mở rèm/cửa lều hoặc bật quạt', 'Giảm gió để giữ ẩm']},
  temperature_action: {icon: '🌡️', name: 'Nhiệt độ',  tip: ['Nhiệt độ đang ổn', 'Che lưới, phun làm mát nền', 'Che chắn gió lạnh']},
};
const ORDER = ['humidity_action', 'ventilation_action', 'temperature_action'];

let manifest = null, sessions = null, loading = null, loadErr = null;
const buf = new C.MinuteBuffer();
let lastK = null, last = null, dropped = 0, source = null;

async function loadModels() {
  if (sessions || loading) return loading;
  loading = (async () => {
    try {
      if (!window.ort) throw new Error('Không tải được onnxruntime-web (kiểm tra mạng)');
      ort.env.wasm.wasmPaths = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VER}/dist/`;
      ort.env.wasm.numThreads = 1;
      manifest = await (await fetch('models/manifest.json')).json();
      const list = await Promise.all(manifest.map(async m =>
        [m.target, m, await ort.InferenceSession.create('models/' + m.onnx, {executionProviders: ['wasm']})]));
      sessions = Object.fromEntries(list.map(([t, m, s]) => [t, {m, s}]));
    } catch (e) { loadErr = e.message; console.error(e); }
    render();
  })();
  render();
  return loading;
}

async function predict(rows) {
  const {f, info, rule} = C.latestFeatures(rows);
  const res = {info, rule, mode: 'insufficient_data', out: {}};
  if (!f) return res;
  if (sessions) {
    const names = manifest[0].features;
    const {x, complete} = C.featureVector(f, names);
    if (complete && info.minutesInSegment >= info.warmupRequired) {
      res.mode = 'model';
      const t0 = performance.now();
      for (const t of C.TARGETS) {
        const {m, s} = sessions[t];
        const r = await s.run({[s.inputNames[0]]: new ort.Tensor('float32', x, [1, names.length])});
        const label = Number(r.label.data[0]), pr = r.probabilities.data;
        const proba = Object.fromEntries(m.classes.map((c, i) => [c, pr[i]]));
        res.out[t] = {final: label, proba, confidence: proba[label]};
      }
      res.latency = performance.now() - t0;
    }
  }
  if (res.mode !== 'model' && rule) res.mode = 'rule_fallback';
  res.minuteK = info.minuteK;
  return res;
}

// raw: {t, temp_dht, temp_ds, hum, co2, lux}. minuteDone: mẫu này đã đủ cả phút (chế độ demo).
let busy = false, queued = null;
async function onRaw(raw, minuteDone) {
  if (!buf.add(raw)) { dropped++; render(); return; }
  loadModels();
  const k = Math.floor(raw.t / C.MIN);
  let upto = null;
  if (minuteDone) upto = k;                         // demo: mỗi mẫu là 1 phút trọn vẹn
  else if (lastK !== null && k > lastK) upto = k - 1; // trực tiếp: phút trước vừa đóng
  lastK = k;
  if (upto === null) { render(); return; }
  queued = upto;
  if (busy) return;
  busy = true;
  while (queued !== null) { const u = queued; queued = null; last = await predict(buf.rows(u)); window.__aiLast = last; }
  busy = false;
  render();
}

function pct(x) { return Math.round(x * 100) + '%'; }
function render() {
  const box = $('ai'); if (!box) return;
  const rows = buf.rows(), seg = rows.length;
  let head = '';
  if (loadErr) head = `<div class="ai-note bad">⚠️ Không tải được model: ${loadErr}</div>`;
  else if (loading && !sessions) head = `<div class="ai-note">⏳ Đang tải 7 model ONNX (~12 MB, chỉ lần đầu)…</div>`;

  if (!last || last.mode !== 'model') {
    const have = last ? last.info.minutesInSegment : Math.min(seg, 16);
    const need = 16;
    const msg = !rows.length
      ? (dropped ? `Chưa dùng được mẫu nào (${dropped} mẫu thiếu nhiệt độ DS18B20 hoặc DHT22 — model cần đủ cả 5 cảm biến).`
                 : 'Chờ dữ liệu cảm biến… Kết nối ESP32-P4 hoặc bấm <b>Demo</b> để phát lại dữ liệu thật đã thu.')
      : `Đang gom dữ liệu: <b>${have}/${need} phút</b>. Model cần 15 phút lịch sử (trễ, độ lệch chuẩn, xu hướng 15′) trước khi dự báo — còn khoảng ${Math.max(0, need - have)} phút.`;
    box.innerHTML = head + `<div class="ai-wait"><div class="bar"><i style="width:${Math.min(100, have / need * 100)}%"></i></div><div>${msg}</div></div>`
      + (last && last.rule ? ruleOnly(last.rule) : '');
    return;
  }
  const tm = new Date(last.minuteK * C.MIN).toLocaleTimeString('vi-VN', {hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh'});
  const tf = new Date((last.minuteK + 15) * C.MIN).toLocaleTimeString('vi-VN', {hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh'});
  box.innerHTML = head + `<div class="ai-meta">Dữ liệu đến <b>${tm}</b> → dự báo cho khoảng <b>${tf}</b> · ${last.info.minutesInSegment} phút lịch sử · suy luận ${last.latency.toFixed(1)} ms ${source === 'replay' ? '· <span class="tag">DEMO</span>' : ''}</div>`
    + `<div class="ai-grid">` + ORDER.map(t => {
      const o = last.out[t], n = NICE[t], r = last.rule ? last.rule[t] : null;
      const act = o.final !== 0, early = act && r !== null && r !== o.final;
      return `<div class="ai-card ${act ? 'act' : ''}"><div class="ai-h">${n.icon} ${n.name}${early ? '<span class="tag warn">⏰ Cảnh báo sớm</span>' : ''}</div>
        <div class="ai-v">${C.LABELS[t][o.final]}</div>
        <div class="conf"><i style="width:${o.confidence * 100}%"></i></div>
        <div class="small muted">Độ tin cậy ${pct(o.confidence)} · ${n.tip[o.final]}</div>
        <div class="small muted">Luật hiện tại: ${r === null ? '—' : C.LABELS[t][r]}</div></div>`;
    }).join('') + `</div><div class="ai-status">` + C.STATUS_TARGETS.map(t => {
      const o = last.out[t]; const good = (t === 'ventilation_status') ? o.final === 1 : o.final === 1;
      return `<span class="chip ${good ? 'ok' : 'off'}">${C.LABELS[t][o.final]} <small>${pct(o.confidence)}</small></span>`;
    }).join('') + `</div>`;
}
function ruleOnly(rule) {
  return `<div class="small muted" style="margin-top:8px">Trong lúc chờ, hệ luật hiện tại: ` +
    ORDER.map(t => `${NICE[t].icon} ${C.LABELS[t][rule[t]]}`).join(' · ') + `</div>`;
}

// --- Nguồn trực tiếp: cảm biến qua USB ---
addEventListener('sample', e => {
  const s = e.detail;
  if (s.replay) return;
  if (source === 'replay') stopReplay();
  if (source !== 'live') { source = 'live'; buf.reset(); last = null; lastK = null; }
  onRaw({t: Date.now(), temp_dht: s.temp_dht, temp_ds: s.temp_ds, hum: s.hum, co2: s.co2, lux: s.lux}, false);
});

// --- Demo: phát lại 6 giờ dữ liệu thật (28/10/2026, 05:13–11:13) ---
let timer = null, replayData = null;
async function startReplay() {
  if (timer) return stopReplay();
  replayData = replayData || await (await fetch('models/replay.json')).json();
  source = 'replay'; buf.reset(); last = null; lastK = null; dropped = 0;
  await loadModels();
  let i = 0;
  $('replay').textContent = '⏹ Dừng demo';
  const step = async () => {
    if (i >= replayData.length) return stopReplay();
    const r = replayData[i++];
    window.__simulate && window.__simulate(
      `up_ms=${i * 60000}ms seq=${i} lux=${r.lux.toFixed(1)}lx temp_ds=${r.temp_ds.toFixed(2)}C co2=${Math.round(r.co2)}ppm hum=${r.hum.toFixed(1)}% temp_dht=${r.temp_dht.toFixed(1)}C`,
      {replay: true});
    await onRaw(r, true);
    $('replayInfo').textContent = `Phút ${i}/${replayData.length} · ${new Date(r.t).toLocaleString('vi-VN', {timeZone: 'Asia/Ho_Chi_Minh'})}`;
    timer = setTimeout(step, +$('speed').value);
  };
  step();
}
function stopReplay() {
  clearTimeout(timer); timer = null;
  if ($('replay')) $('replay').textContent = '▶ Demo dữ liệu thật';
}
$('replay').addEventListener('click', startReplay);
window.MushroomAI = {onRaw, predict, buf, get last() { return last; }, loadModels};
render();
})();
