/* The Palm Academy attendance API (Cloudflare Worker + D1).
 * Same request format as the old Apps Script, so the scan page only needs a new address.
 * Secrets (set with "wrangler secret put"): LOGS_PASSWORD, TOKEN_SECRET, SETUP_KEY */

const SCHOOL = 'THE PALM ACADEMY';
const OFFSET = 3 * 3600 * 1000;          // Dar es Salaam is UTC+3, no daylight saving
const WORK_DAYS = [1, 2, 3, 4, 5];       // Monday to Friday
const LEAVE_TYPES = ['Sick leave', 'Permission', 'Official duty', 'Other'];
const PHOTO_MAX = 45000;
const MAX_ADMINS = 10;
const SESSION_MS = 6 * 3600 * 1000;
const DEFAULTS = {
  Arrival_Time: '06:00', Late_After: '08:05', Departure_Time: '12:50',
  Absence_Deadline: '08:30', Early_Leave_Grace: '10', No_Checkout_After: '13:30',
  Geo_Enabled: '1', School_Lat: '', School_Lng: '', Geo_Radius_M: '500', Geo_Max_Accuracy: '150'
};
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS_OK = /^\d{4}-\d{2}$/;

class Fail extends Error {}
const fail = m => { throw new Fail(m); };

/* ---------- time helpers ---------- */
const pad = n => String(n).padStart(2, '0');
const shift = ms => new Date(ms + OFFSET);
const dateOf = ms => shift(ms).toISOString().slice(0, 10);
const timeOf = ms => shift(ms).toISOString().slice(11, 19);
const stamp = ms => { const d = dateOf(ms).split('-'); return d[2] + '/' + d[1] + '/' + d[0] + ' ' + timeOf(ms); };
const stampShort = ms => stamp(ms).slice(0, 16);
const clock12 = ms => { const t = shift(ms); let h = t.getUTCHours(); const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12; return pad(h) + ':' + pad(t.getUTCMinutes()) + ' ' + ap; };
const toMin = t => { const p = String(t || '').split(':'); return Number(p[0]) * 60 + Number(p[1] || 0); };
const todayStr = () => dateOf(Date.now());
const nowHM = () => timeOf(Date.now()).slice(0, 5);

function isValidDate(s) {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}
const dow = s => { const m = s.split('-').map(Number); return new Date(Date.UTC(m[0], m[1] - 1, m[2])).getUTCDay(); };
function addDays(s, n) {
  const m = s.split('-').map(Number), d = new Date(Date.UTC(m[0], m[1] - 1, m[2] + n));
  return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
}
const lastDayOfMonth = ym => { const p = ym.split('-').map(Number); return ym + '-' + pad(new Date(Date.UTC(p[0], p[1], 0)).getUTCDate()); };
const normTime = v => {
  const m = String(v || '').trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i);
  if (!m) return String(v || '').trim();
  let h = Number(m[1]); const ap = (m[3] || '').toUpperCase();
  if (ap === 'PM' && h < 12) h += 12;
  if (ap === 'AM' && h === 12) h = 0;
  return pad(h) + ':' + m[2];
};

/* ---------- crypto helpers ---------- */
const enc = new TextEncoder();
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
const sha256Hex = async t => hex(await crypto.subtle.digest('SHA-256', enc.encode(t)));
async function hmac(secret, text) {
  const k = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, enc.encode(text)));
}
function safeEq(a, b) {
  a = String(a); b = String(b);
  let d = a.length ^ b.length; const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return d === 0;
}
async function hashPw(pw, salt) {
  salt = salt || crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' }, key, 256);
  return 'pbkdf2$' + hex(salt) + '$' + hex(bits);
}
async function checkPw(pw, stored) {
  const p = String(stored).split('$');
  if (p[0] !== 'pbkdf2' || !p[1]) return false;
  const salt = new Uint8Array(p[1].match(/../g).map(h => parseInt(h, 16)));
  return safeEq(await hashPw(String(pw), salt), stored);
}
const randHex = n => hex(crypto.getRandomValues(new Uint8Array(Math.ceil(n / 2)))).slice(0, n);

/* ---------- sessions (signed tokens, no storage needed) ---------- */
function needSecret(env) { if (!env.TOKEN_SECRET) fail('Server is not configured (TOKEN_SECRET).'); }
async function makeToken(env, role, uid) {
  needSecret(env);
  const p = role + ':' + uid + ':' + (Date.now() + SESSION_MS);
  return p + '.' + await hmac(env.TOKEN_SECRET, p);
}
async function readToken(env, token) {
  needSecret(env);
  if (typeof token !== 'string') return null;
  const i = token.lastIndexOf('.');
  if (i < 1) return null;
  const p = token.slice(0, i);
  if (!safeEq(token.slice(i + 1), await hmac(env.TOKEN_SECRET, p))) return null;
  const [role, uid, exp] = p.split(':');
  if (Date.now() > Number(exp)) return null;
  return { role, uid };
}
const expired = () => fail('Your session has expired. Please log in again.');

/* ---------- lock after 5 wrong attempts ---------- */
async function lockCheck(env, key) {
  const r = await env.DB.prepare('SELECT fails, until FROM login_attempts WHERE key=?').bind(key).first();
  if (r && r.fails >= 5 && r.until > Date.now()) fail('Too many wrong attempts. Try again in 5 minutes.');
}
async function lockFail(env, key) {
  const now = Date.now();
  const r = await env.DB.prepare('SELECT fails, until FROM login_attempts WHERE key=?').bind(key).first();
  const fails = r && r.until > now ? r.fails + 1 : 1;
  await env.DB.prepare('INSERT INTO login_attempts (key,fails,until) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET fails=excluded.fails, until=excluded.until')
    .bind(key, fails, now + 300000).run();
}
const lockClear = (env, key) => env.DB.prepare('DELETE FROM login_attempts WHERE key=?').bind(key).run();

async function checkLogsPassword(env, password) {
  await lockCheck(env, 'logs');
  if (!env.LOGS_PASSWORD) fail('The logs password is not set on the server.');
  if (!safeEq(String(password || ''), env.LOGS_PASSWORD)) { await lockFail(env, 'logs'); fail('Wrong password.'); }
  await lockClear(env, 'logs');
}

/* ---------- settings and calendar ---------- */
async function getSettings(env) {
  const { results } = await env.DB.prepare('SELECT key, value FROM settings').all();
  const s = Object.assign({}, DEFAULTS);
  results.forEach(r => { s[r.key] = /Time|After|Deadline/.test(r.key) ? normTime(r.value) : r.value; });
  return s;
}
async function holidayMap(env) {
  const { results } = await env.DB.prepare('SELECT date, reason FROM holidays').all();
  const o = {}; results.forEach(r => { o[r.date] = r.reason || 'Holiday'; }); return o;
}
const nonSchoolReason = (d, h) => !WORK_DAYS.includes(dow(d)) ? 'Weekend' : h[d] ? 'Holiday: ' + h[d] : '';
const isSchoolDay = (d, h) => nonSchoolReason(d, h) === '';
function schoolDaysBetween(from, to, h) { let n = 0; for (let d = from; d <= to; d = addDays(d, 1)) if (isSchoolDay(d, h)) n++; return n; }
function schoolDaysInMonth(ym, h, cap) {
  const total = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate(); let n = 0;
  for (let d = 1; d <= total; d++) { const s = ym + '-' + pad(d); if (cap && s > cap) break; if (isSchoolDay(s, h)) n++; }
  return n;
}

function logStatus(action, time, s) {
  if (action === 'CHECK_IN') return time > s.Late_After ? 'LATE' : 'ON_TIME';
  return isEarlyLeave(time, s) ? 'LEFT_EARLY' : 'COMPLETED';
}
function isEarlyLeave(time, s) {
  const g = Number(s.Early_Leave_Grace); const grace = isNaN(g) ? 10 : g;
  return toMin(time) < toMin(s.Departure_Time) - grace;
}

async function addCorrection(env, c) {
  await env.DB.prepare('INSERT INTO corrections (ts,date,employee_id,full_name,type,detail,reason,changed_by) VALUES (?,?,?,?,?,?,?,?)')
    .bind(Date.now(), c.date || todayStr(), c.empId || '', c.name || '', c.type, c.detail, c.reason || '', c.by || 'Administrator').run();
}

/* ---------- location check: phones, check-in only ---------- */
function distanceM(lat1, lng1, lat2, lng2) {
  const R = 6371000, rad = x => x * Math.PI / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
function geoCheck(s, opts, action) {
  if (action !== 'CHECK_IN' || !opts.mob || s.Geo_Enabled !== '1') return;       // only phones, only check-in
  if (!String(s.School_Lat).trim() || !String(s.School_Lng).trim()) return;       // school location not set yet = check is off
  const lat = Number(s.School_Lat), lng = Number(s.School_Lng);
  if (!isFinite(lat) || !isFinite(lng)) return;
  const radius = Number(s.Geo_Radius_M) || 500, maxAcc = Number(s.Geo_Max_Accuracy) || 150;
  const g = opts.geo;
  if (!g || !isFinite(Number(g.lat)) || !isFinite(Number(g.lng))) fail('Your location is needed to check in with a phone. Allow location and try again.');
  const acc = Number(g.acc);
  if (isFinite(acc) && acc > maxAcc) fail('Your location is not accurate enough (' + Math.round(acc) + ' m). Move outdoors, switch on GPS and try again.');
  const d = distanceM(lat, lng, Number(g.lat), Number(g.lng));
  if (d > radius) fail('You are outside the school area (about ' + (d >= 1000 ? (d / 1000).toFixed(1) + ' km' : Math.round(d) + ' m') + ' away). Check-in is allowed within ' + radius + ' m of the school.');
}

/* ====================================================================
 * SCANNING (teacher page, works with the offline queue)
 * ==================================================================== */
async function record(env, by, key, action, device, opts, settings) {
  key = String(key || '').trim();
  action = String(action || '').toUpperCase();
  if (!key || !['CHECK_IN', 'CHECK_OUT'].includes(action)) fail('Invalid QR code or action.');

  const real = Date.now();
  let now = real;
  if (opts.when != null) {
    const w = Number(opts.when);
    if (!isFinite(w)) fail('Invalid scan time.');
    if (real - w > 8 * 86400000) fail('This scan is older than 8 days and was not accepted.');
    now = w > real + 120000 ? real : w;     // a time in the future (wrong phone clock) becomes "now"
  }
  const sid = String(opts.sid || '').slice(0, 64);
  const today = dateOf(now);
  const col = by === 'emp' ? 'emp_no' : 'qr_token';

  const row = await env.DB.prepare(
    `SELECT e.id, e.full_name,
       (SELECT group_concat(action) FROM attendance_log a WHERE a.employee_id=e.id AND a.date=?1) AS acts,
       (SELECT id FROM attendance_log WHERE scan_id=?3 AND ?3<>'') AS dup
     FROM employees e WHERE e.${col}=?2 AND e.status='Active'`).bind(today, key, sid).first();

  if (row && row.dup) return dupResult(env, row.dup, real);
  if (!row) {
    if (sid) { const d = await env.DB.prepare('SELECT id FROM attendance_log WHERE scan_id=?').bind(sid).first(); if (d) return dupResult(env, d.id, real); }
    fail(by === 'emp' ? 'Employee number not found, or employee is inactive.' : 'QR code is invalid or the employee is inactive.');
  }

  const acts = row.acts ? row.acts.split(',') : [];
  const checkedIn = acts.includes('CHECK_IN'), checkedOut = acts.includes('CHECK_OUT');
  if (action === 'CHECK_IN' && checkedIn) fail('Already checked in today.');
  if (action === 'CHECK_OUT' && !checkedIn) fail('Check-in must be recorded first.');
  if (action === 'CHECK_OUT' && checkedOut) fail('Already checked out today.');

  const s = settings || await getSettings(env);
  geoCheck(s, opts, action);
  const status = logStatus(action, timeOf(now).slice(0, 5), s);
  const dev = String(device || 'School entrance').slice(0, 68) + (opts.late ? ' (offline)' : '');

  try {
    await env.DB.prepare('INSERT INTO attendance_log (ts,date,employee_id,full_name,action,status,device,scan_id) VALUES (?,?,?,?,?,?,?,?)')
      .bind(now, today, row.id, row.full_name, action, status, dev, sid || null).run();
  } catch (e) {
    if (/UNIQUE/i.test(String(e.message))) {
      if (sid) { const d = await env.DB.prepare('SELECT id FROM attendance_log WHERE scan_id=?').bind(sid).first(); if (d) return dupResult(env, d.id, real); }
      fail(action === 'CHECK_IN' ? 'Already checked in today.' : 'Already checked out today.');
    }
    throw e;
  }
  return { success: true, employeeId: row.id, fullName: row.full_name, action, status, date: today, serverTime: real, timestamp: stamp(now) };
}
async function dupResult(env, id, real) {
  const r = await env.DB.prepare('SELECT * FROM attendance_log WHERE id=?').bind(id).first();
  return { success: true, duplicate: true, employeeId: r.employee_id, fullName: r.full_name, action: r.action, status: r.status, timestamp: stamp(r.ts), date: r.date, serverTime: real };
}

async function scanOne(env, d, late, settings) {
  const opts = { sid: d.sid, when: late ? Number(d.ts) : null, late, mob: d.mob === true, geo: d.geo };
  if (d.empNo) {
    const no = String(d.empNo).trim();
    if (!/^\d{3,6}$/.test(no)) fail('Enter a valid employee number.');
    return record(env, 'emp', no, d.action, d.device || 'Employee number entry', opts, settings);
  }
  return record(env, 'qr', d.token, d.action, d.device, opts, settings);
}

async function processBatch(env, items) {
  if (items.length > 25) fail('Batch is too large.');
  const settings = await getSettings(env);
  const sorted = items.slice().sort((a, b) => Number(a.ts) - Number(b.ts));
  const dates = {}, results = [];
  for (const it of sorted) {
    const sid = String((it && it.sid) || '');
    try {
      const r = await scanOne(env, it, true, settings);
      if (r.date) dates[r.date] = true;
      results.push({ sid, ok: true, result: r });
    } catch (e) {
      if (!(e instanceof Fail)) console.error(e);
      results.push({ sid, ok: false, error: e instanceof Fail ? e.message : 'Server error. It will be tried again.' });
    }
  }
  for (const day of Object.keys(dates)) { try { await rebuildIfProcessed(env, day); } catch (e) { console.error(e); } }
  return { results, serverTime: Date.now() };
}

/* ====================================================================
 * SCAN PAGE EXTRAS (password PALM2027 = LOGS_PASSWORD secret)
 * ==================================================================== */
async function todayLogs(env, password) {
  await checkLogsPassword(env, password);
  const { results } = await env.DB.prepare(
    `SELECT a.ts, a.full_name, a.action, a.status, a.device, e.emp_no, e.department, e.position
     FROM attendance_log a LEFT JOIN employees e ON e.id=a.employee_id
     WHERE a.date=? ORDER BY a.ts DESC, a.id DESC`).bind(todayStr()).all();
  return results.map(r => {
    const dev = String(r.device || '');
    return {
      time: clock12(r.ts), name: r.full_name, empNo: r.emp_no || '', dept: r.department || r.position || '',
      action: r.action, status: r.status,
      method: (/correction/i.test(dev) ? 'Admin correction' : /photo/i.test(dev) ? 'Photo QR' : /number/i.test(dev) ? 'Manual ID' : 'QR Scan') + (/offline/i.test(dev) ? ' (offline)' : ''),
      device: dev
    };
  });
}
async function roster(env, password) {
  await checkLogsPassword(env, password);
  const { results } = await env.DB.prepare("SELECT full_name, qr_token, emp_no FROM employees WHERE status='Active'").all();
  const list = [];
  for (const r of results) {
    list.push({ k: await sha256Hex(r.qr_token), n: r.full_name });
    list.push({ k: await sha256Hex('no:' + r.emp_no), n: r.full_name });
  }
  return { list, serverTime: Date.now() };
}

/* Staff area on the scan page: login with the logs password, then register / cards / photos. */
async function staffOp(env, a) {
  const op = String((a && a.op) || '');
  if (op === 'login') {
    await checkLogsPassword(env, a.password);
    return { token: await makeToken(env, 'staff', '0') };
  }
  const t = await readToken(env, a.session);
  if (!t || !['staff', 'admin'].includes(t.role)) expired();
  if (t.role === 'admin') await adminRow(env, t.uid);
  const by = t.role === 'admin' ? 'Administrator' : 'Staff (scan page)';
  if (op === 'employees') return getEmployees(env);
  if (op === 'register') return registerEmployee(env, a.data, by);
  if (op === 'photos') return getPhotos(env, a.ids);
  if (op === 'setphoto') return setPhoto(env, a.id, a.photo, by);
  if (op === 'removephoto') return removePhoto(env, a.id, by);
  fail('Unknown request.');
}

/* ====================================================================
 * EMPLOYEES AND PHOTOS
 * ==================================================================== */
async function getEmployees(env) {
  const { results } = await env.DB.prepare(
    'SELECT e.*, EXISTS(SELECT 1 FROM photos p WHERE p.employee_id=e.id) AS hp FROM employees e ORDER BY e.rowid').all();
  return results.map(r => ({
    hasPhoto: !!r.hp, id: r.id, name: r.full_name, position: r.position, department: r.department || '',
    phone: r.phone || '', token: r.qr_token, status: r.status, empNo: r.emp_no
  }));
}
function checkPhoto(photo) {
  const p = String(photo || '');
  if (!/^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(p)) fail('The photo must be a JPEG image.');
  if (p.length > PHOTO_MAX) fail('The photo is too large. Please use a smaller photo.');
  return p;
}
async function findEmployee(env, id) {
  return env.DB.prepare('SELECT id, full_name AS name FROM employees WHERE id=?').bind(String(id || '').trim()).first();
}
async function registerEmployee(env, data, by) {
  if (!data || typeof data !== 'object') fail('Employee details are required.');
  const name = String(data.fullName || '').trim().slice(0, 100);
  const position = String(data.position || '').trim().slice(0, 80);
  const department = String(data.department || '').trim().slice(0, 80);
  const phone = String(data.phone || '').trim().slice(0, 30);
  if (!name || !position) fail('Full name and position are required.');
  const photo = data.photo ? checkPhoto(data.photo) : '';

  const { results } = await env.DB.prepare('SELECT emp_no FROM employees').all();
  const used = new Set(results.map(r => r.emp_no));
  let empNo = '';
  for (let i = 0; i < 500 && !empNo; i++) { const n = String(1000 + Math.floor(Math.random() * 9000)); if (!used.has(n)) empNo = n; }
  if (!empNo) fail('No free employee numbers left.');

  const id = 'EMP' + randHex(10).toUpperCase(), qr = randHex(20);
  const st = [env.DB.prepare('INSERT INTO employees (id,full_name,position,department,phone,qr_token,status,emp_no) VALUES (?,?,?,?,?,?,?,?)')
    .bind(id, name, position, department, phone, qr, 'Active', empNo)];
  if (photo) st.push(env.DB.prepare('INSERT OR REPLACE INTO photos (employee_id,photo) VALUES (?,?)').bind(id, photo));
  await env.DB.batch(st);
  return { employeeId: id, fullName: name, position, department, qrToken: qr, employeeNo: empNo };
}
async function getPhotos(env, ids) {
  const list = (Array.isArray(ids) ? ids : []).slice(0, 30).map(String);
  const out = {};
  if (!list.length) return out;
  const { results } = await env.DB.prepare(`SELECT employee_id, photo FROM photos WHERE employee_id IN (${list.map(() => '?').join(',')})`).bind(...list).all();
  results.forEach(r => { out[r.employee_id] = r.photo; });
  return out;
}
async function setPhoto(env, id, photo, by) {
  const clean = checkPhoto(photo), emp = await findEmployee(env, id);
  if (!emp) fail('Employee not found.');
  await env.DB.prepare('INSERT OR REPLACE INTO photos (employee_id,photo) VALUES (?,?)').bind(emp.id, clean).run();
  await addCorrection(env, { empId: emp.id, name: emp.name, type: 'PHOTO', detail: 'Photo added or changed', reason: 'Updated by ' + by, by });
  return { employeeId: emp.id, saved: true };
}
async function removePhoto(env, id, by) {
  const emp = await findEmployee(env, id);
  if (!emp) fail('Employee not found.');
  const r = await env.DB.prepare('DELETE FROM photos WHERE employee_id=?').bind(emp.id).run();
  const removed = r.meta ? r.meta.changes : 0;
  if (removed) await addCorrection(env, { empId: emp.id, name: emp.name, type: 'PHOTO', detail: 'Photo removed', reason: 'Removed by ' + by, by });
  return { employeeId: emp.id, removed };
}
async function updateEmployee(env, id, data, by) {
  if (!data || typeof data !== 'object') fail('Employee details are required.');
  const emp = await env.DB.prepare('SELECT id, full_name, position, department, phone FROM employees WHERE id=?').bind(String(id || '').trim()).first();
  if (!emp) fail('Employee not found.');
  const name = String(data.fullName || '').trim().slice(0, 100), position = String(data.position || '').trim().slice(0, 80);
  const department = String(data.department || '').trim().slice(0, 80), phone = String(data.phone || '').trim().slice(0, 30);
  if (!name || !position) fail('Full name and position are required.');
  const changed = [];
  if (name !== emp.full_name) changed.push('name');
  if (position !== emp.position) changed.push('position');
  if (department !== (emp.department || '')) changed.push('department');
  if (phone !== (emp.phone || '')) changed.push('phone');
  if (!changed.length) return { employeeId: emp.id, fullName: emp.full_name, unchanged: true };
  const st = [env.DB.prepare('UPDATE employees SET full_name=?, position=?, department=?, phone=? WHERE id=?').bind(name, position, department, phone, emp.id)];
  if (name !== emp.full_name) ['attendance_log', 'daily_report', 'leaves'].forEach(t => st.push(env.DB.prepare('UPDATE ' + t + ' SET full_name=? WHERE employee_id=?').bind(name, emp.id)));
  await env.DB.batch(st);
  await addCorrection(env, { empId: emp.id, name, type: 'EMPLOYEE_EDITED', detail: 'Changed ' + changed.join(', ') + (name !== emp.full_name ? ' (was: ' + emp.full_name + ')' : ''), reason: 'Edited by administrator', by });
  return { employeeId: emp.id, fullName: name, changed };
}
function scopeSql(a) {
  const all = a.all === true, from = String(a.from || '').trim(), to = String(a.to || '').trim(), emp = String(a.employeeId || '').trim();
  const w = [], p = [];
  if (!all) {
    if (!isValidDate(from) || !isValidDate(to)) fail('Choose both dates, or tick "All dates".');
    if (to < from) fail('The end date is before the start date.');
    w.push('date>=? AND date<=?'); p.push(from, to);
  }
  if (emp) { w.push('employee_id=?'); p.push(emp); }
  return { where: w.length ? ' WHERE ' + w.join(' AND ') : '', params: p, all, from, to, emp };
}
async function countAttendance(env, a) {
  const s = scopeSql(a);
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM attendance_log' + s.where).bind(...s.params).first();
  const r = await env.DB.prepare('SELECT COUNT(*) AS n FROM daily_report' + s.where).bind(...s.params).first();
  return { scans: n.n, reports: r.n };
}
/* Deletes only check-in / check-out records (and the daily report rows built from them). Employees, holidays and excused days stay. */
async function clearAttendance(env, a, by) {
  if (String(a.confirm || '') !== 'DELETE') fail('Type DELETE to confirm. Nothing was deleted.');
  const s = scopeSql(a);
  let name = 'all teachers';
  if (s.emp) { const e = await findEmployee(env, s.emp); if (!e) fail('Teacher not found.'); name = e.name; }
  const r = await env.DB.batch([
    env.DB.prepare('DELETE FROM attendance_log' + s.where).bind(...s.params),
    env.DB.prepare('DELETE FROM daily_report' + s.where).bind(...s.params)
  ]);
  const scans = r[0].meta ? r[0].meta.changes : 0, reports = r[1].meta ? r[1].meta.changes : 0;
  await addCorrection(env, { empId: s.emp, name: s.emp ? name : '', type: 'ATTENDANCE_CLEARED',
    detail: 'Deleted ' + scans + ' scans and ' + reports + ' daily report rows (' + (s.all ? 'all dates' : s.from + ' to ' + s.to) + ', ' + name + ')',
    reason: 'Deleted by administrator', by });
  return { scans, reports };
}
async function setStatus(env, id, status, by) {
  if (!['Active', 'Inactive'].includes(status)) fail('Invalid status.');
  const emp = await findEmployee(env, id);
  if (!emp) fail('Employee not found.');
  await env.DB.prepare('UPDATE employees SET status=? WHERE id=?').bind(status, emp.id).run();
  await addCorrection(env, { empId: emp.id, name: emp.name, type: 'EMPLOYEE_STATUS', detail: 'Status changed to ' + status, reason: 'Changed by administrator', by });
  return { employeeId: emp.id, fullName: emp.name, status };
}
async function deleteEmployee(env, id, by) {
  const emp = await findEmployee(env, id);
  if (!emp) fail('Employee not found.');
  const has = await env.DB.prepare('SELECT 1 AS x FROM attendance_log WHERE employee_id=? LIMIT 1').bind(emp.id).first();
  if (has) fail(emp.name + ' has attendance records, so they cannot be deleted. Use Deactivate instead. Their history is kept.');
  await env.DB.batch([
    env.DB.prepare('DELETE FROM photos WHERE employee_id=?').bind(emp.id),
    env.DB.prepare('DELETE FROM employees WHERE id=?').bind(emp.id)
  ]);
  await addCorrection(env, { empId: emp.id, name: emp.name, type: 'EMPLOYEE_DELETED', detail: 'Employee deleted (had no attendance records)', reason: 'Deleted by administrator', by });
  return { employeeId: emp.id, fullName: emp.name };
}
async function deleteWithRecords(env, id, confirmName, by) {
  const emp = await findEmployee(env, id);
  if (!emp) fail('Employee not found.');
  if (String(confirmName || '').trim().toLowerCase() !== String(emp.name).trim().toLowerCase()) fail('The name you typed does not match. Nothing was deleted.');
  const r = await env.DB.batch([
    env.DB.prepare('DELETE FROM attendance_log WHERE employee_id=?').bind(emp.id),
    env.DB.prepare('DELETE FROM daily_report WHERE employee_id=?').bind(emp.id),
    env.DB.prepare('DELETE FROM leaves WHERE employee_id=?').bind(emp.id),
    env.DB.prepare('DELETE FROM photos WHERE employee_id=?').bind(emp.id),
    env.DB.prepare('DELETE FROM employees WHERE id=?').bind(emp.id)
  ]);
  const ch = i => (r[i].meta ? r[i].meta.changes : 0);
  await addCorrection(env, { empId: emp.id, name: emp.name, type: 'EMPLOYEE_DELETED_ALL',
    detail: 'Deleted with records: ' + ch(0) + ' scans, ' + ch(1) + ' report rows, ' + ch(2) + ' excused days', reason: 'Deleted by administrator', by });
  return { employeeId: emp.id, fullName: emp.name, scans: ch(0), reports: ch(1), leaves: ch(2) };
}

/* ====================================================================
 * DAILY REPORT
 * ==================================================================== */
async function leavesForDate(env, date) {
  const { results } = await env.DB.prepare('SELECT employee_id, type, note FROM leaves WHERE date=?').bind(date).all();
  const o = {}; results.forEach(r => { o[r.employee_id] = { type: r.type, note: r.note || '' }; }); return o;
}

async function buildReport(env, date) {
  const s = await getSettings(env);
  const emps = (await env.DB.prepare("SELECT id, full_name FROM employees WHERE status='Active' ORDER BY rowid").all()).results;
  const logs = (await env.DB.prepare('SELECT * FROM attendance_log WHERE date=? ORDER BY ts').bind(date).all()).results;
  const leaves = await leavesForDate(env, date);
  const today = todayStr();
  const dayOver = date < today || (date === today && nowHM() >= s.No_Checkout_After);
  let excused = 0, earlyCount = 0, noCoCount = 0;

  const rows = emps.map(emp => {
    const ev = logs.filter(r => r.employee_id === emp.id);
    const inE = ev.find(r => r.action === 'CHECK_IN'), outE = ev.find(r => r.action === 'CHECK_OUT');
    let status = 'ABSENT', late = null, hrs = null, early = '', noCo = '', lt = '', note = '';
    if (inE) {
      const t = timeOf(inE.ts).slice(0, 5);
      status = t > s.Late_After ? 'LATE' : 'PRESENT';
      late = Math.max(0, toMin(t) - toMin(s.Arrival_Time));
      if (outE) {
        hrs = Math.round(((outE.ts - inE.ts) / 3600000) * 100) / 100;
        if (isEarlyLeave(timeOf(outE.ts).slice(0, 5), s)) { early = 'YES'; earlyCount++; }
      } else if (dayOver) { noCo = 'YES'; noCoCount++; }
    } else if (leaves[emp.id]) {
      status = 'EXCUSED'; lt = leaves[emp.id].type; note = leaves[emp.id].note; excused++;
    }
    return [date, emp.id, emp.full_name, inE ? timeOf(inE.ts) : '', outE ? timeOf(outE.ts) : '', status, late, hrs, early, noCo, lt, note];
  });

  const st = [env.DB.prepare('DELETE FROM daily_report WHERE date=?').bind(date)];
  for (let i = 0; i < rows.length; i += 8) {            // 8 rows x 12 values stays under the 100-value limit
    const chunk = rows.slice(i, i + 8);
    st.push(env.DB.prepare('INSERT INTO daily_report (date,employee_id,full_name,check_in,check_out,status,minutes_late,hours_worked,early_leave,no_check_out,leave_type,note) VALUES ' +
      chunk.map(() => '(?,?,?,?,?,?,?,?,?,?,?,?)').join(',')).bind(...chunk.flat()));
  }
  await env.DB.batch(st);
  return { processed: rows.length, excused, earlyLeave: earlyCount, noCheckout: noCoCount };
}
async function reportHasDate(env, date) {
  return !!(await env.DB.prepare('SELECT 1 AS x FROM daily_report WHERE date=? LIMIT 1').bind(date).first());
}
async function rebuildIfProcessed(env, date) {
  if ((await reportHasDate(env, date)) && isSchoolDay(date, await holidayMap(env))) await buildReport(env, date);
}
async function processDay(env, dateString) {
  const date = dateString || todayStr();
  if (!isValidDate(date)) fail('Date must be YYYY-MM-DD.');
  const why = nonSchoolReason(date, await holidayMap(env));
  if (why) fail(date + ' is not a school day (' + why + '). Nothing was processed.');
  const s = await getSettings(env);
  if (date === todayStr() && nowHM() < s.Absence_Deadline) fail('Absence processing is available after ' + s.Absence_Deadline + ' school time.');
  const r = await buildReport(env, date);
  return Object.assign({ date, deadline: s.Absence_Deadline }, r);
}
async function autoProcessDay(env) {
  const date = todayStr();
  if (!isSchoolDay(date, await holidayMap(env))) return;
  const s = await getSettings(env);
  if (nowHM() < s.Absence_Deadline) return;
  await buildReport(env, date);
}
async function dailyReport(env, dateString) {
  const date = dateString || todayStr();
  const { results } = await env.DB.prepare('SELECT * FROM daily_report WHERE date=? ORDER BY rowid').bind(date).all();
  const v = x => (x == null ? '' : String(x));
  return results.map(r => [date, r.employee_id, r.full_name, r.check_in, r.check_out, r.status, v(r.minutes_late), v(r.hours_worked), r.early_leave, r.no_check_out, r.leave_type, r.note]);
}

/* ---------- monthly and range reports ---------- */
const newTotals = () => ({ present: 0, late: 0, absent: 0, excused: 0, earlyLeave: 0, noCheckout: 0, hoursWorked: 0, totalDays: 0 });
function addTotals(t, r) {
  t.totalDays++;
  if (r.status === 'PRESENT' || r.status === 'LATE') t.present++;
  if (r.status === 'LATE') t.late++;
  if (r.status === 'ABSENT') t.absent++;
  if (r.status === 'EXCUSED') t.excused++;
  if (r.early_leave === 'YES') t.earlyLeave++;
  if (r.no_check_out === 'YES') t.noCheckout++;
  if (r.hours_worked != null) t.hoursWorked += Number(r.hours_worked);
}
const roundH = t => { t.hoursWorked = Math.round(t.hoursWorked * 100) / 100; return t; };

async function monthlyReport(env, ym) {
  if (!MONTHS_OK.test(String(ym || ''))) fail('Month must be YYYY-MM.');
  const h = await holidayMap(env), schoolDays = schoolDaysInMonth(ym, h, todayStr());
  const { results } = await env.DB.prepare('SELECT * FROM daily_report WHERE substr(date,1,7)=?').bind(ym).all();
  const by = {};
  results.filter(r => isSchoolDay(r.date, h)).forEach(r => {
    if (!by[r.employee_id]) by[r.employee_id] = Object.assign({ employeeId: r.employee_id, fullName: r.full_name, schoolDays }, newTotals());
    addTotals(by[r.employee_id], r);
  });
  return Object.values(by).map(roundH);
}

async function rangeReport(env, from, to, employeeId) {
  from = String(from || '').trim(); to = String(to || '').trim(); employeeId = String(employeeId || '').trim();
  if (!isValidDate(from) || !isValidDate(to)) fail('Dates must be YYYY-MM-DD.');
  if (to < from) fail('The end date is before the start date.');
  if (to > addDays(from, 400)) fail('The period is too long (maximum about 13 months).');
  const h = await holidayMap(env), today = todayStr(), cap = to < today ? to : today;
  const schoolDays = cap < from ? 0 : schoolDaysBetween(from, cap, h);
  const { results } = await env.DB.prepare('SELECT * FROM daily_report WHERE date>=? AND date<=? ORDER BY date').bind(from, to).all();
  const inRange = results.filter(r => isSchoolDay(r.date, h));
  const processed = {}; inRange.forEach(r => { processed[r.date] = true; });
  const rows = employeeId ? inRange.filter(r => r.employee_id === employeeId) : inRange;
  const byEmp = {};
  rows.forEach(r => {
    if (!byEmp[r.employee_id]) byEmp[r.employee_id] = Object.assign({ employeeId: r.employee_id, fullName: r.full_name, schoolDays }, newTotals());
    addTotals(byEmp[r.employee_id], r);
  });
  const summary = Object.values(byEmp).map(roundH).sort((a, b) => String(a.fullName).localeCompare(String(b.fullName)));
  const out = { from, to, schoolDays, processedDays: Object.keys(processed).length, generated: stampShort(Date.now()),
    employeeName: summary.length && employeeId ? summary[0].fullName : '', summary, days: [], months: [] };
  if (employeeId) {
    if (!out.employeeName) { const e = await findEmployee(env, employeeId); out.employeeName = e ? e.name : ''; }
    const v = x => (x == null ? '' : String(x));
    out.days = rows.map(r => ({ date: r.date, weekday: DAYS[dow(r.date)].slice(0, 3), checkIn: r.check_in, checkOut: r.check_out, status: r.status,
      minutesLate: v(r.minutes_late), hours: v(r.hours_worked), earlyLeave: r.early_leave, noCheckout: r.no_check_out, leaveType: r.leave_type, note: r.note }));
    const months = {};
    rows.forEach(r => { const ym = r.date.slice(0, 7); if (!months[ym]) months[ym] = newTotals(); addTotals(months[ym], r); });
    out.months = Object.keys(months).sort().map(ym => {
      const s = ym + '-01' > from ? ym + '-01' : from, last = lastDayOfMonth(ym), e = last < cap ? last : cap;
      return Object.assign({ month: ym, schoolDays: e < s ? 0 : schoolDaysBetween(s, e, h) }, roundH(months[ym]));
    });
  }
  return out;
}

/* ====================================================================
 * HOLIDAYS, EXCUSED DAYS, CORRECTIONS
 * ==================================================================== */
async function listHolidays(env) {
  const { results } = await env.DB.prepare('SELECT date, reason FROM holidays ORDER BY date').all();
  return results.map(r => ({ date: r.date, reason: r.reason, weekday: DAYS[dow(r.date)] }));
}
async function addHoliday(env, date, reason) {
  date = String(date || '').trim(); reason = String(reason || '').trim().slice(0, 100);
  if (!isValidDate(date)) fail('Date must be YYYY-MM-DD.');
  if (!reason) fail('Please enter the reason for the holiday.');
  const r = await env.DB.batch([
    env.DB.prepare('INSERT OR REPLACE INTO holidays (date,reason) VALUES (?,?)').bind(date, reason),
    env.DB.prepare('DELETE FROM daily_report WHERE date=?').bind(date)
  ]);
  return { date, reason, removedReportRows: r[1].meta ? r[1].meta.changes : 0 };
}
async function removeHoliday(env, date) {
  const r = await env.DB.prepare('DELETE FROM holidays WHERE date=?').bind(String(date || '').trim()).run();
  return { date, removed: r.meta ? r.meta.changes : 0 };
}
async function getLeaves(env, ym) {
  const q = ym ? env.DB.prepare('SELECT * FROM leaves WHERE substr(date,1,7)=? ORDER BY date DESC LIMIT 300').bind(ym)
               : env.DB.prepare('SELECT * FROM leaves ORDER BY date DESC LIMIT 300');
  const { results } = await q.all();
  return results.map(r => ({ date: r.date, employeeId: r.employee_id, fullName: r.full_name, type: r.type, note: r.note || '', addedAt: stampShort(r.added_at) }));
}
async function addLeave(env, data, by) {
  if (!data || typeof data !== 'object') fail('Details are required.');
  const empId = String(data.employeeId || '').trim(), from = String(data.date || '').trim();
  const to = String(data.toDate || '').trim() || from, type = String(data.type || '').trim(), note = String(data.note || '').trim().slice(0, 200);
  if (!empId) fail('Choose a teacher.');
  if (!isValidDate(from) || !isValidDate(to)) fail('Dates must be YYYY-MM-DD.');
  if (to < from) fail('The end date is before the start date.');
  if (!LEAVE_TYPES.includes(type)) fail('Choose a leave type.');
  if (note.length < 3) fail('Please write a short note or reason.');
  if (to > addDays(from, 62)) fail('Range is too long (maximum 62 days).');
  const h = await holidayMap(env), dates = [];
  for (let d = from; d <= to && dates.length <= 62; d = addDays(d, 1)) if (isSchoolDay(d, h)) dates.push(d);
  if (!dates.length) fail('No school days in that range (weekends and holidays are skipped).');
  const emp = await findEmployee(env, empId);
  if (!emp) fail('Teacher not found.');
  const now = Date.now(), st = [];
  st.push(env.DB.prepare(`DELETE FROM leaves WHERE employee_id=? AND date IN (${dates.map(() => '?').join(',')})`).bind(empId, ...dates));
  for (let i = 0; i < dates.length; i += 12) {
    const c = dates.slice(i, i + 12);
    st.push(env.DB.prepare('INSERT INTO leaves (date,employee_id,full_name,type,note,added_at) VALUES ' + c.map(() => '(?,?,?,?,?,?)').join(','))
      .bind(...c.flatMap(d => [d, empId, emp.name, type, note, now])));
    st.push(env.DB.prepare('INSERT INTO corrections (ts,date,employee_id,full_name,type,detail,reason,changed_by) VALUES ' + c.map(() => '(?,?,?,?,?,?,?,?)').join(','))
      .bind(...c.flatMap(d => [now, d, empId, emp.name, 'EXCUSED', 'Marked as ' + type, note, by])));
  }
  await env.DB.batch(st);
  for (const d of dates) await rebuildIfProcessed(env, d);
  return { employeeId: empId, fullName: emp.name, days: dates.length, type };
}
async function removeLeave(env, date, employeeId, by) {
  date = String(date || '').trim(); const empId = String(employeeId || '').trim();
  const r = await env.DB.prepare('DELETE FROM leaves WHERE date=? AND employee_id=?').bind(date, empId).run();
  const removed = r.meta ? r.meta.changes : 0;
  if (removed) {
    const emp = await findEmployee(env, empId);
    await addCorrection(env, { date, empId, name: emp ? emp.name : '', type: 'EXCUSE_REMOVED', detail: 'Excused day removed', reason: 'Removed by administrator', by });
    await rebuildIfProcessed(env, date);
  }
  return { removed };
}
async function applyCorrection(env, data, by) {
  if (!data || typeof data !== 'object') fail('Details are required.');
  const empId = String(data.employeeId || '').trim(), date = String(data.date || '').trim();
  const action = String(data.action || '').toUpperCase(), time = normTime(data.time), reason = String(data.reason || '').trim().slice(0, 200);
  if (!empId) fail('Choose a teacher.');
  if (!isValidDate(date)) fail('Date must be YYYY-MM-DD.');
  if (!['CHECK_IN', 'CHECK_OUT'].includes(action)) fail('Choose check-in or check-out.');
  if (!/^\d{2}:\d{2}$/.test(time) || toMin(time) > 1439) fail('Time must be HH:mm, for example 07:45.');
  if (reason.length < 3) fail('A reason is required.');
  if (date > todayStr()) fail('You cannot correct a future date.');
  const why = nonSchoolReason(date, await holidayMap(env));
  if (why) fail(date + ' is not a school day (' + why + ').');
  const emp = await findEmployee(env, empId);
  if (!emp) fail('Teacher not found.');

  const ev = (await env.DB.prepare('SELECT action, ts FROM attendance_log WHERE employee_id=? AND date=?').bind(empId, date).all()).results;
  const inEv = ev.find(r => r.action === 'CHECK_IN'), outEv = ev.find(r => r.action === 'CHECK_OUT');
  if (action === 'CHECK_IN' && inEv) fail('This teacher already has a check-in on that date.');
  if (action === 'CHECK_OUT' && !inEv) fail('Add the check-in first. A check-out needs a check-in.');
  if (action === 'CHECK_OUT' && outEv) fail('This teacher already has a check-out on that date.');
  const ts = Date.parse(date + 'T' + time + ':00+03:00');
  if (ts > Date.now()) fail('That time is in the future.');
  if (action === 'CHECK_OUT' && ts <= inEv.ts) fail('Check-out must be after the check-in time.');
  if (action === 'CHECK_IN' && outEv && ts >= outEv.ts) fail('Check-in must be before the existing check-out.');

  const status = logStatus(action, time, await getSettings(env));
  await env.DB.batch([
    env.DB.prepare('INSERT INTO attendance_log (ts,date,employee_id,full_name,action,status,device,scan_id) VALUES (?,?,?,?,?,?,?,NULL)')
      .bind(ts, date, empId, emp.name, action, status, 'Admin correction'),
    env.DB.prepare('INSERT INTO corrections (ts,date,employee_id,full_name,type,detail,reason,changed_by) VALUES (?,?,?,?,?,?,?,?)')
      .bind(Date.now(), date, empId, emp.name, action, 'Added ' + action.replace('_', ' ').toLowerCase() + ' at ' + time + ' (' + status + ')', reason, by)
  ]);
  await rebuildIfProcessed(env, date);
  return { employeeId: empId, fullName: emp.name, date, action, time, status };
}
async function getCorrections(env) {
  const { results } = await env.DB.prepare('SELECT * FROM corrections ORDER BY id DESC LIMIT 300').all();
  return results.map(r => ({ timestamp: stampShort(r.ts), date: r.date, employeeId: r.employee_id, fullName: r.full_name, type: r.type, detail: r.detail, reason: r.reason, changedBy: r.changed_by }));
}
async function recentAttendance(env) {
  const { results } = await env.DB.prepare('SELECT * FROM attendance_log ORDER BY ts DESC, id DESC LIMIT 100').all();
  return results.map(r => [stamp(r.ts), r.date, r.employee_id, r.full_name, r.action, r.status, r.device]);
}

/* ====================================================================
 * ADMINISTRATOR ACCOUNTS (maximum 10)
 * ==================================================================== */
async function adminRow(env, uid) {
  const a = await env.DB.prepare("SELECT id, username FROM admins WHERE id=? AND status='Active'").bind(Number(uid)).first();
  if (!a) expired();
  return a;
}
function checkNewAdmin(username, password) {
  if (!/^[A-Za-z0-9_.-]{3,30}$/.test(username)) fail('Username must be 3 to 30 letters, digits, dot, dash or underscore.');
  if (String(password || '').length < 8) fail('The password must be at least 8 characters.');
}
async function activeAdminCount(env) {
  return (await env.DB.prepare("SELECT COUNT(*) AS n FROM admins WHERE status='Active'").first()).n;
}
async function bootstrap(env, b) {
  if (!env.SETUP_KEY) fail('Setup is disabled.');
  if (!safeEq(String(b.key || ''), env.SETUP_KEY)) fail('Wrong setup key.');
  if ((await env.DB.prepare('SELECT COUNT(*) AS n FROM admins').first()).n > 0) fail('An administrator already exists. Log in to the dashboard instead.');
  const username = String(b.username || '').trim();
  checkNewAdmin(username, b.password);
  await env.DB.prepare('INSERT INTO admins (username,password_hash,status,created_at) VALUES (?,?,?,?)').bind(username, await hashPw(String(b.password)), 'Active', Date.now()).run();
  return { created: username };
}
async function adminLogin(env, d) {
  const username = String(d.username || '').trim(), key = 'admin:' + username.toLowerCase();
  await lockCheck(env, key);
  const a = await env.DB.prepare("SELECT id, password_hash FROM admins WHERE username=? AND status='Active'").bind(username).first();
  const ok = a ? await checkPw(d.password, a.password_hash) : (await hashPw('x'), false);   // same work either way
  if (!ok) { await lockFail(env, key); fail('Incorrect username or password.'); }
  await lockClear(env, key);
  return { token: await makeToken(env, 'admin', a.id), school: SCHOOL, username };
}

async function dash(env, a) {
  const op = String((a && a.op) || '');
  if (op === 'login') return adminLogin(env, a);
  const t = await readToken(env, a.token);
  if (!t || t.role !== 'admin') expired();
  const me = await adminRow(env, t.uid), by = me.username;

  switch (op) {
    case 'employees': return getEmployees(env);
    case 'register': return registerEmployee(env, a.data, by);
    case 'update': return updateEmployee(env, a.id, a.data, by);
    case 'countattendance': return countAttendance(env, a);
    case 'clearattendance': return clearAttendance(env, a, by);
    case 'setstatus': return setStatus(env, a.id, a.status, by);
    case 'delete': return deleteEmployee(env, a.id, by);
    case 'deleteall': return deleteWithRecords(env, a.id, a.confirmName, by);
    case 'photos': return getPhotos(env, a.ids);
    case 'setphoto': return setPhoto(env, a.id, a.photo, by);
    case 'removephoto': return removePhoto(env, a.id, by);
    case 'attendance': return recentAttendance(env);
    case 'processday': return processDay(env, a.date);
    case 'dailyreport': return dailyReport(env, a.date);
    case 'monthly': return monthlyReport(env, a.month);
    case 'range': return rangeReport(env, a.from, a.to, a.employeeId);
    case 'holidays': return listHolidays(env);
    case 'addholiday': return addHoliday(env, a.date, a.reason);
    case 'removeholiday': return removeHoliday(env, a.date);
    case 'leaves': return getLeaves(env, a.month);
    case 'addleave': return addLeave(env, a.data, by);
    case 'removeleave': return removeLeave(env, a.date, a.employeeId, by);
    case 'leavetypes': return LEAVE_TYPES;
    case 'correct': return applyCorrection(env, a.data, by);
    case 'corrections': return getCorrections(env);
    case 'admins': {
      const { results } = await env.DB.prepare('SELECT id, username, status, created_at FROM admins ORDER BY id').all();
      return results.map(r => ({ id: r.id, username: r.username, status: r.status, created: stampShort(r.created_at), you: r.id === me.id }));
    }
    case 'addadmin': {
      const u = String(a.username || '').trim(); checkNewAdmin(u, a.password);
      if ((await activeAdminCount(env)) >= MAX_ADMINS) fail('The maximum of ' + MAX_ADMINS + ' administrators is reached. Remove one first.');
      try { await env.DB.prepare('INSERT INTO admins (username,password_hash,status,created_at) VALUES (?,?,?,?)').bind(u, await hashPw(String(a.password)), 'Active', Date.now()).run(); }
      catch (e) { if (/UNIQUE/i.test(String(e.message))) fail('That username is already used.'); throw e; }
      return { created: u };
    }
    case 'removeadmin': {
      const id = Number(a.id);
      if (id === me.id) fail('You cannot remove your own account while logged in.');
      if ((await activeAdminCount(env)) <= 1) fail('You cannot remove the last administrator.');
      await env.DB.prepare('DELETE FROM admins WHERE id=?').bind(id).run();
      return { removed: id };
    }
    case 'setadminpw': {
      const id = a.id == null ? me.id : Number(a.id);
      if (String(a.password || '').length < 8) fail('The password must be at least 8 characters.');
      await env.DB.prepare('UPDATE admins SET password_hash=? WHERE id=?').bind(await hashPw(String(a.password)), id).run();
      return { updated: id };
    }
    default: fail('Unknown request.');
  }
}

/* ====================================================================
 * ENTRY POINTS
 * ==================================================================== */
function corsFor(req, env) {
  const origin = req.headers.get('Origin');
  const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  const h = { 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400', 'Vary': 'Origin' };
  if (origin && allowed.includes(origin)) h['Access-Control-Allow-Origin'] = origin;
  return { headers: h, blocked: !!origin && !allowed.includes(origin) };
}

export default {
  async fetch(req, env) {
    const { headers, blocked } = corsFor(req, env);
    const send = (obj, status) => new Response(JSON.stringify(obj), { status: status || 200, headers: Object.assign({ 'Content-Type': 'application/json' }, headers) });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (blocked) return send({ ok: false, error: 'This website is not allowed.' }, 403);
    if (req.method !== 'POST') return send({ ok: true, result: 'The Palm Academy attendance API is running.' });

    try {
      const d = JSON.parse(await req.text());
      let result;
      if (d.logs) result = await todayLogs(env, d.password);
      else if (d.roster) result = await roster(env, d.password);
      else if (d.dash) result = await dash(env, d.dash);
      else if (d.admin) result = await staffOp(env, d.admin);
      else if (d.bootstrap) result = await bootstrap(env, d.bootstrap);
      else if (d.ping) result = { serverTime: Date.now() };
      else if (Array.isArray(d.batch)) result = await processBatch(env, d.batch);
      else result = await scanOne(env, d, false);
      return send({ ok: true, result });
    } catch (e) {
      if (e instanceof Fail) return send({ ok: false, error: e.message });
      console.error(e);
      return send({ ok: false, error: 'Server error. Please try again.' });
    }
  },
  async scheduled(event, env, ctx) { ctx.waitUntil(autoProcessDay(env)); }
};
