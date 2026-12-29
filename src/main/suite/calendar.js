// The calendar: events kept in a JSON file, with recurrence, reminders and .ics import, export and subscriptions.
// Times are stored as ISO text: "2026-12-28T15:00:00.000Z" for a timed event, "2026-12-28" for an all-day one (its end day is not included).
const crypto = require('node:crypto');
const ICAL = require('ical.js');
const { Doc } = require('./store');

const DAY = 86400000;
const COLORS = ['#3b78c4', '#c4392f', '#2f8f3a', '#b8860b', '#7b4fb3', '#d2691e', '#1f8f8f', '#a0527c'];
const MAX_OCCURRENCES = 3000;

const pad = (n) => String(n).padStart(2, '0');
const dayText = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseDay = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const toMs = (s) => (isDay(s) ? parseDay(s).getTime() : Date.parse(s));

function cleanEvent(e) {
  const allDay = !!e.allDay || isDay(String(e.start || ''));
  const norm = (v) => (allDay ? (isDay(String(v)) ? String(v) : dayText(new Date(v))) : new Date(v).toISOString());
  const start = norm(e.start);
  let end = e.end ? norm(e.end) : '';
  if (!end || toMs(end) <= toMs(start)) end = allDay ? dayText(new Date(parseDay(start).getTime() + DAY * 1.5)) : new Date(Date.parse(start) + 3600000).toISOString();
  if (allDay && toMs(end) <= toMs(start)) end = dayText(new Date(parseDay(start).getTime() + DAY * 1.5));
  const out = { id: String(e.id || ''), uid: String(e.uid || ''), cal: String(e.cal || ''), title: String(e.title || '').slice(0, 500), start, end, allDay,
    location: String(e.location || '').slice(0, 500), notes: String(e.notes || '').slice(0, 20000),
    rrule: /^FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)\b/i.test(e.rrule || '') ? String(e.rrule).replace(/;?UNTIL=[^;]*/i, '').toUpperCase() : '',
    until: isDay(String(e.until || '')) ? e.until : '',
    exdates: (Array.isArray(e.exdates) ? e.exdates : []).map(String).slice(0, 500),
    reminders: [...new Set((Array.isArray(e.reminders) ? e.reminders : []).map(Number).filter((n) => Number.isFinite(n) && n >= 0 && n <= 40320))].slice(0, 5) };
  if (e.href) { out.href = String(e.href); out.etag = String(e.etag || ''); }
  return out;
}

// All the times one event happens between two moments (milliseconds), with its repeats worked out.
function expand(ev, from, to) {
  const s = toMs(ev.start), len = toMs(ev.end) - s;
  const make = (startMs, key) => ({ key, eventId: ev.id, cal: ev.cal, title: ev.title, allDay: ev.allDay, start: startMs, end: startMs + len, location: ev.location, recurring: !!ev.rrule, reminders: ev.reminders });
  if (!ev.rrule) return s < to && s + len >= from && (len > 0 || s >= from) ? [make(s, ev.start)] : [];
  const out = [];
  try {
    const first = new Date(s);
    const t0 = ev.allDay
      ? ICAL.Time.fromData({ year: first.getFullYear(), month: first.getMonth() + 1, day: first.getDate(), isDate: true })
      : ICAL.Time.fromData({ year: first.getFullYear(), month: first.getMonth() + 1, day: first.getDate(), hour: first.getHours(), minute: first.getMinutes(), second: 0 });
    const it = ICAL.Recur.fromString(ev.rrule).iterator(t0);
    const until = ev.until ? parseDay(ev.until).getTime() + DAY : Infinity;
    const skip = new Set(ev.exdates);
    for (let n = 0, t; (t = it.next()) && n < MAX_OCCURRENCES; n++) {
      const startDate = ev.allDay ? new Date(t.year, t.month - 1, t.day) : new Date(t.year, t.month - 1, t.day, t.hour, t.minute);
      const ms = startDate.getTime();
      if (ms >= until || ms >= to) break;
      if (ms + len < from) continue;
      const key = ev.allDay ? dayText(startDate) : startDate.toISOString();
      if (!skip.has(key)) out.push(make(ms, key));
    }
  } catch { /* a rule this app does not understand: show the first time only */
    if (s < to && s + len >= from) out.push(make(s, ev.start));
  }
  return out;
}

// ---- .ics ----
function parseICS(text) {
  const events = [];
  const root = ICAL.Component.fromString(String(text));
  for (const vtz of root.getAllSubcomponents('vtimezone')) { try { const tz = new ICAL.Timezone(vtz); if (!ICAL.TimezoneService.has(tz.tzid)) ICAL.TimezoneService.register(tz.tzid, tz); } catch { /* skip */ } }
  const byUid = new Map();
  for (const v of root.getAllSubcomponents('vevent')) {
    try {
      const ev = new ICAL.Event(v);
      const ds = v.getFirstPropertyValue('dtstart');
      if (!ds) continue;
      const allDay = ds.isDate;
      const fmt = (t) => (allDay ? `${t.year}-${pad(t.month)}-${pad(t.day)}` : t.toJSDate().toISOString());
      const de = v.getFirstPropertyValue('dtend');
      let end;
      if (de) end = fmt(de);
      else { const d = v.getFirstPropertyValue('duration'); const ms = d ? d.toSeconds() * 1000 : allDay ? DAY : 0; end = allDay ? dayText(new Date(parseDay(fmt(ds)).getTime() + (ms || DAY))) : new Date(ds.toJSDate().getTime() + ms).toISOString(); }
      let rrule = '', until = '';
      const rp = v.getFirstPropertyValue('rrule');
      if (rp) {
        const j = rp.toJSON();
        if (rp.until) until = rp.until.isDate ? `${rp.until.year}-${pad(rp.until.month)}-${pad(rp.until.day)}` : dayText(rp.until.toJSDate());
        const parts = [`FREQ=${j.freq}`];
        if (j.interval > 1) parts.push(`INTERVAL=${j.interval}`);
        if (j.count) parts.push(`COUNT=${j.count}`);
        for (const k of ['bymonth', 'bymonthday', 'byday', 'bysetpos']) if (j[k]) parts.push(`${k.toUpperCase()}=${[].concat(j[k]).join(',')}`);
        rrule = parts.join(';');
      }
      const exdates = v.getAllProperties('exdate').flatMap((p) => p.getValues().map((t) => (allDay || t.isDate ? `${t.year}-${pad(t.month)}-${pad(t.day)}` : t.toJSDate().toISOString())));
      const reminders = v.getAllSubcomponents('valarm').map((a) => { const tr = a.getFirstPropertyValue('trigger'); return tr && tr.toSeconds ? Math.max(0, Math.round(-tr.toSeconds() / 60)) : null; }).filter((n) => n !== null);
      const rid = v.getFirstPropertyValue('recurrence-id');
      const item = { uid: String(ev.uid || ''), title: ev.summary || '', start: fmt(ds), end, allDay, location: ev.location || '', notes: ev.description || '', rrule, until, exdates, reminders };
      if (rid) { item.override = allDay ? `${rid.year}-${pad(rid.month)}-${pad(rid.day)}` : rid.toJSDate().toISOString(); item.rrule = ''; }
      events.push(item);
      if (!rid && item.uid) byUid.set(item.uid, item);
    } catch { /* skip an event that cannot be read */ }
  }
  // A changed single occurrence of a repeating event: hide the original time on the series, keep the changed one as its own event.
  for (const e of events) if (e.override) { const master = byUid.get(e.uid); if (master && !master.exdates.includes(e.override)) master.exdates.push(e.override); e.uid = ''; delete e.override; }
  return events.map((e) => { delete e.override; return e; });
}

const icsDate = (s, allDay) => (allDay ? s.replaceAll('-', '') : s.replace(/[-:]/g, '').replace(/\.\d+/, ''));
function escapeText(s) { return String(s || '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;'); }
function foldLine(line) { const out = []; let rest = line; while (Buffer.byteLength(rest) > 74) { let n = 74; while (Buffer.byteLength(rest.slice(0, n)) > 74) n--; out.push(rest.slice(0, n)); rest = ' ' + rest.slice(n); } out.push(rest); return out.join('\r\n'); }

function eventToICS(e, { wrap = true } = {}) {
  const L = wrap ? ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//HyperXplorer//Calendar//EN', 'CALSCALE:GREGORIAN'] : [];
  L.push('BEGIN:VEVENT', 'UID:' + (e.uid || e.id), 'DTSTAMP:' + icsDate(new Date().toISOString(), false));
  L.push(e.allDay ? `DTSTART;VALUE=DATE:${icsDate(e.start, true)}` : `DTSTART:${icsDate(e.start, false)}`, e.allDay ? `DTEND;VALUE=DATE:${icsDate(e.end, true)}` : `DTEND:${icsDate(e.end, false)}`);
  L.push('SUMMARY:' + escapeText(e.title));
  if (e.location) L.push('LOCATION:' + escapeText(e.location));
  if (e.notes) L.push('DESCRIPTION:' + escapeText(e.notes));
  if (e.rrule) {
    const until = e.until ? (e.allDay ? ';UNTIL=' + e.until.replaceAll('-', '') : ';UNTIL=' + icsDate(new Date(parseDay(e.until).getTime() + DAY - 1000).toISOString(), false)) : '';
    L.push('RRULE:' + e.rrule + until);
  }
  for (const x of e.exdates || []) L.push(e.allDay ? `EXDATE;VALUE=DATE:${icsDate(x, true)}` : `EXDATE:${icsDate(x, false)}`);
  for (const m of e.reminders || []) L.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + escapeText(e.title), `TRIGGER:-PT${m}M`, 'END:VALARM');
  L.push('END:VEVENT');
  if (wrap) L.push('END:VCALENDAR');
  return L.map(foldLine).join('\r\n') + '\r\n';
}
function toICS(events) {
  const body = events.map((e) => eventToICS(e, { wrap: false })).join('');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//HyperXplorer//Calendar//EN', 'CALSCALE:GREGORIAN'].join('\r\n') + '\r\n' + body + 'END:VCALENDAR\r\n';
}

class Calendars {
  // fetchText(url) is used for subscriptions; notify(occurrence, minutes) shows a reminder.
  constructor(file, { fetchText, notify } = {}) {
    this.doc = new Doc(file, { calendars: [], events: [] });
    this.fetchText = fetchText;
    this.notify = notify;
    this.fired = new Set();
    this.lastCheck = Date.now();
    const d = this.doc.data;
    if (!d.calendars.length) { d.calendars.push({ id: crypto.randomUUID(), name: 'Calendar', color: COLORS[0], source: 'local' }); this.doc.save(); }
  }

  get calendars() { return this.doc.data.calendars; }
  get events() { return this.doc.data.events; }
  defaultCal() { return (this.calendars.find((c) => c.source === 'local' || (c.source === 'caldav' && !c.readOnly)) || this.calendars[0]).id; }

  saveCalendar(c) {
    const old = this.calendars.find((x) => x.id === c.id);
    const name = String(c.name || '').trim().slice(0, 80) || 'Calendar';
    const color = /^#[0-9a-f]{6}$/i.test(c.color || '') ? c.color : COLORS[this.calendars.length % COLORS.length];
    if (old) Object.assign(old, { name, color });
    else this.calendars.push({ id: crypto.randomUUID(), name, color, source: 'local' });
    this.doc.save();
    return old || this.calendars.at(-1);
  }
  removeCalendar(id) {
    if (this.calendars.length < 2) throw new Error('Keep at least one calendar.');
    const d = this.doc.data;
    d.calendars = d.calendars.filter((c) => c.id !== id);
    d.events = d.events.filter((e) => e.cal !== id);
    this.doc.save();
  }

  saveEvent(input) {
    const e = cleanEvent({ ...input, cal: this.calendars.some((c) => c.id === input.cal) ? input.cal : this.defaultCal() });
    const old = this.events.find((x) => x.id === e.id);
    if (old) { Object.assign(old, e); old.dirty = true; }
    else { e.id = crypto.randomUUID(); e.uid ||= crypto.randomUUID() + '@hyperxplorer'; e.dirty = true; this.events.push(e); }
    this.doc.save();
    return old || e;
  }
  removeEvent(id) { const d = this.doc.data; const e = this.events.find((x) => x.id === id); if (!e) return; if (e.href) (d.deleted ||= []).push({ cal: e.cal, href: e.href, etag: e.etag }); d.events = d.events.filter((x) => x.id !== id); this.doc.save(); }
  // Removes one time of a repeating event (adds it to the skipped times) instead of the whole series.
  skipOccurrence(id, key) { const e = this.events.find((x) => x.id === id); if (e && !e.exdates.includes(key)) { e.exdates.push(key); e.dirty = true; this.doc.save(); } }

  range(from, to) {
    const hidden = new Set(this.calendars.filter((c) => c.hidden).map((c) => c.id));
    const color = new Map(this.calendars.map((c) => [c.id, c.color]));
    const out = [];
    for (const e of this.events) if (!hidden.has(e.cal)) for (const o of expand(e, from, to)) out.push({ ...o, color: color.get(e.cal) });
    return out.sort((a, b) => a.start - b.start || a.title.localeCompare(b.title));
  }
  setHidden(id, hidden) { const c = this.calendars.find((x) => x.id === id); if (c) { c.hidden = !!hidden; this.doc.save(); } }

  importICS(text, calId) {
    const cal = this.calendars.find((c) => c.id === calId) ? calId : this.defaultCal();
    let added = 0, updated = 0;
    for (const raw of parseICS(text)) {
      const e = cleanEvent({ ...raw, cal });
      const old = e.uid && this.events.find((x) => x.uid === e.uid && x.cal === cal && !x.start.startsWith('x'));
      if (old && !raw.override) { Object.assign(old, e, { id: old.id }); updated++; }
      else { e.id = crypto.randomUUID(); e.uid ||= crypto.randomUUID() + '@hyperxplorer'; this.events.push(e); added++; }
    }
    if (added || updated) this.doc.save();
    return { added, updated };
  }
  exportICS(calId) { return toICS(this.events.filter((e) => !calId || e.cal === calId)); }

  // A subscription is a read-only calendar that is fetched again from its address.
  async subscribe(url, name) {
    if (!/^https?:\/\//i.test(url)) throw new Error('Enter a web address that starts with http:// or https://');
    const cal = { id: crypto.randomUUID(), name: String(name || '').trim() || new URL(url).hostname, color: COLORS[this.calendars.length % COLORS.length], source: 'ics', url: url.replace(/^webcal:/i, 'https:'), readOnly: true };
    this.calendars.push(cal);
    try { await this.refresh(cal.id); } catch (e) { this.calendars.splice(this.calendars.indexOf(cal), 1); throw e; }
    this.doc.save();
    return cal;
  }
  async refresh(id) {
    const cal = this.calendars.find((c) => c.id === id);
    if (!cal || cal.source !== 'ics') return;
    const text = await this.fetchText(cal.url);
    const list = parseICS(text).map((r) => ({ ...cleanEvent({ ...r, cal: id }), id: crypto.randomUUID(), uid: r.uid || crypto.randomUUID() }));
    this.doc.data.events = this.events.filter((e) => e.cal !== id).concat(list);
    cal.updated = Date.now();
    this.doc.save();
  }
  async refreshAll() { for (const c of this.calendars.filter((x) => x.source === 'ics')) { try { await this.refresh(c.id); } catch (e) { c.error = e.message; } } }

  // Called every half minute: shows reminders that fell due since the last call.
  tick(now = Date.now()) {
    const from = this.lastCheck;
    this.lastCheck = now;
    if (now - from > 3600000) return; // the computer was asleep for a long while: stay quiet about old events
    for (const o of this.range(from, now + 40320 * 60000)) {
      for (const m of o.reminders || []) {
        const at = o.start - m * 60000;
        const key = `${o.eventId}|${o.key}|${m}`;
        if (at > from && at <= now && !this.fired.has(key)) { this.fired.add(key); this.notify?.(o, m); }
      }
    }
    if (this.fired.size > 2000) this.fired.clear();
  }
}

module.exports = { Calendars, expand, parseICS, toICS, eventToICS, cleanEvent, COLORS };
