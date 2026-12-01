// Tính đặc trưng V2-WF trên trình duyệt — port 1-1 từ backend/app/features.py và rules.py (repo oyster_mushroom_iot).
// Không phụ thuộc DOM: chạy được cả trong Node để đối chiếu với bản Python.
(function (root) {
const MIN = 60000;
const TZ_OFFSET_H = 7;                 // Asia/Ho_Chi_Minh (không có giờ mùa hè)
const SEGMENT_GAP_MIN = 5;
const WARMUP_MIN = 15;                 // cần >= WARMUP_MIN + 1 phút trong segment
const KEEP_MIN = 120;                  // backend chỉ nhìn 120 phút gần nhất
const SENSORS = ['temperature', 'humidity', 'co2', 'lux', 'vpd', 'temp_diff'];
const DELTA_SENSORS = ['temperature', 'humidity', 'co2', 'lux', 'vpd'];
const LAG_SENSORS = ['temperature', 'humidity', 'co2', 'vpd', 'temp_diff'];
const LAGS = [5, 10, 15];
const ACTION_TARGETS = ['temperature_action', 'humidity_action', 'ventilation_action'];
const STATUS_TARGETS = ['temperature_status', 'humidity_status', 'co2_status', 'ventilation_status'];
const TARGETS = ACTION_TARGETS.concat(STATUS_TARGETS);

// backend/configs/rules.yaml — model_rules (KHÔNG sửa: mô hình được train với đúng các ngưỡng này)
const R = {
  temperature: {low: 29.30, high: 30.59},
  humidity:    {low: 75.16, high: 81.98},
  co2:         {low: 475.3, high: 670.2},
  ventilation: {co2_avg_ok_max: 652.8, vpd_ok: [0.60, 1.40], co2_accumulate: 652.8, vpd_stuffy: 0.752,
                temp_diff_stuffy: 1.00, co2_low: 496.5, vpd_dry: 1.090},
};
const LABELS = {
  temperature_status: ['Nhiệt độ thấp', 'Nhiệt độ phù hợp', 'Nhiệt độ cao'],
  humidity_status:    ['Độ ẩm thấp', 'Độ ẩm phù hợp', 'Độ ẩm cao'],
  co2_status:         ['CO₂ thấp', 'CO₂ phù hợp', 'CO₂ cao'],
  ventilation_status: ['Thông gió kém', 'Thông gió phù hợp'],
  temperature_action: ['Giữ nguyên', 'Làm mát', 'Tăng nhiệt'],
  humidity_action:    ['Giữ nguyên', 'Phun sương', 'Giảm ẩm'],
  ventilation_action: ['Giữ nguyên', 'Tăng thông gió', 'Giảm thông gió'],
};

const vpdKpa = (t, rh) => 0.61078 * Math.exp(17.27 * t / (t + 237.3)) * (1 - rh / 100);
const ok = x => x !== null && x !== undefined && Number.isFinite(x);

// Gom mẫu thô (~3.4 s) thành lưới 1 phút: trung bình từng kênh (giống resample('1min').mean()).
class MinuteBuffer {
  constructor() { this.minutes = new Map(); this.lastT = -Infinity; }
  reset() { this.minutes.clear(); this.lastT = -Infinity; }
  // raw: {t (ms), temp_dht, temp_ds, hum, co2, lux}. Mẫu thiếu bất kỳ kênh nào bị bỏ (như backend).
  add(raw) {
    if (raw.t < this.lastT - 2 * MIN) this.reset();          // thời gian quay ngược (đổi nguồn dữ liệu)
    this.lastT = Math.max(this.lastT, raw.t);
    const v = [raw.temp_dht, raw.temp_ds, raw.hum, raw.co2, raw.lux];
    if (!v.every(ok) || !(raw.temp_dht > -100) || !(raw.hum >= 0)) return false;
    const k = Math.floor(raw.t / MIN);
    let b = this.minutes.get(k);
    if (!b) { b = {n: 0, s: [0, 0, 0, 0, 0]}; this.minutes.set(k, b); }
    b.n++; v.forEach((x, i) => b.s[i] += x);
    for (const key of this.minutes.keys()) if (key < k - KEEP_MIN - 5) this.minutes.delete(key);
    return true;
  }
  // Các phút (tăng dần) dạng {k, temperature, humidity, co2, lux, vpd, temp_diff}; uptoK: chỉ lấy phút <= uptoK.
  rows(uptoK = Infinity) {
    return [...this.minutes.entries()].filter(([k]) => k <= uptoK).sort((a, b) => a[0] - b[0]).map(([k, b]) => {
      const [td, ts, h, c, l] = b.s.map(x => x / b.n);
      return {k, temperature: td, humidity: h, co2: c, lux: l, vpd: vpdKpa(td, h), temp_diff: td - ts};
    });
  }
}

function lastSegment(rows) {
  rows = rows.slice(-KEEP_MIN);
  let start = 0;
  for (let i = 1; i < rows.length; i++) if (rows[i].k - rows[i - 1].k > SEGMENT_GAP_MIN) start = i;
  return rows.slice(start);
}

function applyRules(f) {
  const t = R.temperature, h = R.humidity, c = R.co2, v = R.ventilation;
  const band = (x, lo, hi) => x < lo ? 0 : x > hi ? 2 : 1;
  return {
    temperature_status: band(f.temperature, t.low, t.high),
    humidity_status: band(f.humidity, h.low, h.high),
    co2_status: band(f.co2, c.low, c.high),
    ventilation_status: (f.co2_avg_15m <= v.co2_avg_ok_max && f.vpd >= v.vpd_ok[0] && f.vpd <= v.vpd_ok[1]) ? 1 : 0,
    temperature_action: (f.temperature > t.high && f.temperature_delta >= 0) ? 1
                      : (f.temperature < t.low && f.temperature_delta <= 0) ? 2 : 0,
    humidity_action: (f.humidity < h.low && f.humidity_delta <= 0) ? 1
                   : (f.humidity > h.high && f.humidity_delta >= 0) ? 2 : 0,
    ventilation_action: ((f.co2_avg_15m > v.co2_accumulate && f.co2_delta > 0)
                         || (f.vpd < v.vpd_stuffy && f.temp_diff > v.temp_diff_stuffy)) ? 1
                      : (f.co2_avg_15m < v.co2_low && f.humidity_delta < 0 && f.vpd > v.vpd_dry) ? 2 : 0,
  };
}

// Đặc trưng của phút cuối cùng trong segment (giống latest_feature_row).
function latestFeatures(allRows) {
  const seg = lastSegment(allRows);
  const info = {minutesInSegment: seg.length, warmupRequired: WARMUP_MIN + 1};
  if (!seg.length) return {f: null, info};
  const k0 = seg[0].k, L = seg[seg.length - 1].k - k0;
  const grid = {};                                       // asfreq('1min'): phút trống = NaN
  for (const c of SENSORS) grid[c] = new Array(L + 1).fill(NaN);
  for (const r of seg) for (const c of SENSORS) grid[c][r.k - k0] = r[c];
  const at = (c, i) => i >= 0 ? grid[c][i] : NaN;
  const win = (c, n) => { const a = []; for (let i = L - n + 1; i <= L; i++) if (i >= 0) a.push(grid[c][i]); return a; };
  const valid = a => a.filter(x => !Number.isNaN(x));
  const mean = a => { const v = valid(a); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : NaN; };

  const f = {};
  for (const c of SENSORS) f[c] = at(c, L);
  for (const c of SENSORS) f[c + '_avg_15m'] = mean(win(c, 15));          // rolling('15min', min_periods=1)
  for (const c of DELTA_SENSORS) f[c + '_delta'] = at(c, L) - at(c, L - 15);
  f.co2_max_1h = Math.max(...valid(win('co2', 60)));
  f.humidity_min_1h = Math.min(...valid(win('humidity', 60)));
  f.temperature_max_1h = Math.max(...valid(win('temperature', 60)));
  const local = new Date((seg[seg.length - 1].k * MIN) + TZ_OFFSET_H * 3600000);
  const hour = local.getUTCHours(), minute = local.getUTCMinutes();
  f.hour = hour;
  for (const c of LAG_SENSORS) {
    for (const lag of LAGS) f[`${c}_lag${lag}`] = at(c, L - lag);
    const w = L >= 14 ? win(c, 15) : [];                                  // rolling(15, min_periods=15).std()
    if (w.length === 15 && w.every(x => !Number.isNaN(x))) {
      const m = w.reduce((s, x) => s + x, 0) / 15;
      f[`${c}_std15`] = Math.sqrt(w.reduce((s, x) => s + (x - m) ** 2, 0) / 14);
    } else f[`${c}_std15`] = NaN;
  }
  const hr = hour + minute / 60;
  f.hour_sin = Math.sin(2 * Math.PI * hr / 24); f.hour_cos = Math.cos(2 * Math.PI * hr / 24);
  const deltasOk = DELTA_SENSORS.every(c => !Number.isNaN(f[c + '_delta']));
  const cur = deltasOk ? applyRules(f) : null;
  for (const t of TARGETS) f['cur__' + t] = cur ? cur[t] : NaN;
  info.minuteK = seg[seg.length - 1].k;
  return {f, info, rule: cur};
}

function featureVector(f, names) {
  const x = new Float32Array(names.length);
  let complete = true;
  names.forEach((n, i) => { const v = f[n]; if (!Number.isFinite(v)) complete = false; x[i] = v; });
  return {x, complete};
}

const MLCore = {MIN, TARGETS, ACTION_TARGETS, STATUS_TARGETS, LABELS, R, MinuteBuffer, latestFeatures, featureVector, applyRules, vpdKpa};
if (typeof module !== 'undefined' && module.exports) module.exports = MLCore; else root.MLCore = MLCore;
})(typeof window !== 'undefined' ? window : globalThis);
