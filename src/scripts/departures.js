// Browser side of the departure board: fetch, markup, events. The logic it
// runs on - time handling, Entur's fallbacks, booking detection, calendar
// arithmetic - lives in departures-core.js, which has no DOM and is covered by
// test/departures.test.mjs.
//
// All display strings come from the page: the departure board renders them
// into data-strings from the language's UI catalog (src/i18n/ui/<lang>.json),
// so only the active language ships to the browser.
import {
  ENTUR_API,
  ENTUR_CLIENT,
  ROVAR_STOP,
  HAUGESUND_STOP,
  MAX_DAY_OFFSET,
  TYPICAL_ROWS,
  query,
  toOsloDate,
  dateAtOffset,
  osloMidnight,
  osloMinutes,
  osloMinutesFrom,
  osloClock,
  filterRoute,
  getRouteInfo,
  deadlineWeekday,
  fillTokens,
  bookingPattern,
  noticeState,
  timeline,
  formatCountdown,
  urgencyClass,
  kolumbusUrl,
  monthDays,
  monthNav,
  offsetOf,
  shiftMonth,
  weekdayNames,
  dayKind,
  osloWeekday,
} from './departures-core.js';

const depPage = document.querySelector('.dep-page');
const LANG = depPage?.dataset.lang || 'no';
const S = JSON.parse(depPage?.dataset.strings || '{}');

const BOOKING_RE = bookingPattern();

let dayOffset = 0;

async function fetchDepartures(stopId, startTime) {
  const res = await fetch(ENTUR_API, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "ET-Client-Name": ENTUR_CLIENT
    },
    body: JSON.stringify({ query, variables: { stopId, n: 20, startTime, timeRange: 86400 } })
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  return json.data.stopPlace.estimatedCalls;
}

function fmt(dt) {
  return osloClock(dt, S.locale);
}

function esc(str) {
  const el = document.createElement('span');
  el.textContent = str;
  return el.innerHTML;
}

function selectedDate() {
  return toOsloDate(dateAtOffset(dayOffset));
}

// Last markup rendered per direction, keyed by row, so a 60s refresh can tell
// a row that changed from one that is simply being redrawn. Cleared whenever
// the board is wiped (empty day, error), so the next list counts as new.
const prevRows = new Map();

function setNoticeOpen(detail, isOpen) {
  detail.classList.toggle('open', isOpen);
  detail.closest('li').querySelectorAll('.dep-notice').forEach(b =>
    b.setAttribute('aria-expanded', String(isOpen))
  );
}

function render(containerId, calls, fresh) {
  const container = document.getElementById(containerId);
  if (!container) return;

  if (!calls.length) {
    prevRows.delete(containerId);
    container.innerHTML = `<div class="dep-empty">${esc(S.empty)}</div>`;
    return;
  }

  const nowMinutes = osloMinutes(new Date());
  let nextFound = false;

  const phoneIcon = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6.62 10.79a15.05 15.05 0 0 0 6.59 6.59l2.2-2.2a1 1 0 0 1 1.01-.24c1.12.37 2.33.57 3.58.57a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.46.57 3.58a1 1 0 0 1-.25 1.01l-2.2 2.2z"/></svg>';
  const infoIcon = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z"/></svg>';
  const clockIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2" stroke-linecap="round"/></svg>';
  // Drawn rather than the U+2192 character: Barlow has no arrow glyph, so a
  // text arrow falls back to a system font and sits off the line on Android.
  const arrowIcon = '<svg class="dep-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M4 12h14M12 6l6 6-6 6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  const rows = calls.map((c, i) => {
    const dt = new Date(c.expectedDepartureTime);
    const time = fmt(dt);
    const { arrivalTime, duration, via, hasBooking, bookingDeadline } = getRouteInfo(c);
    const { isBooking, infoTexts } = noticeState({
      call: c,
      hasBooking,
      bookingRe: BOOKING_RE,
    });
    const depMinutes = osloMinutes(dt);
    const passed = dayOffset === 0 && depMinutes < nowMinutes;
    let cls = passed ? "passed" : "";
    let isNext = false;
    if (dayOffset === 0 && !passed && !nextFound) {
      cls = "next";
      isNext = true;
      nextFound = true;
    }

    const arrHtml = arrivalTime ? `${arrowIcon}<span class="dep-arr">${esc(fmt(arrivalTime))}</span>` : '';
    const viaHtml = via.length ? `<span class="dep-via"><span class="dep-via-text">via ${esc(via.join(', '))}</span></span>` : '';
    const durationHtml = duration ? `<span class="dep-duration">${duration} min</span>` : '';

    // The phone is a marker, not a control: the legend under the board explains
    // it once and the deadline row gives the time, so there is nothing left for
    // it to open. Only real notices from Entur get an expandable button.
    let noticeHtml = '';
    const noticeId = `notice-${containerId}-${i}`;
    if (isBooking) {
      noticeHtml = `<span class="dep-notice dep-booking-mark" role="img" aria-label="${esc(S.bookLabel)}">${phoneIcon}</span>`;
    }
    if (infoTexts.length) {
      noticeHtml += `<button class="dep-notice dep-info-notice" aria-expanded="false" aria-controls="${noticeId}" aria-label="${esc(S.infoLabel)}">${infoIcon}</button>`;
    }
    const detailHtml = infoTexts.length ? `<div class="dep-detail" id="${noticeId}"><div class="dep-detail-inner">${esc(infoTexts.join(' '))}</div></div>` : '';

    // Only the next departure carries a countdown, in the row's right-hand
    // column so a long via list can never stretch the line.
    // Urgency is colour on top of the wording, never colour alone: the text
    // says the same thing for anyone who cannot see the difference.
    const mins = depMinutes - nowMinutes;
    const countdownHtml = isNext
      ? `<p class="dep-countdown${urgencyClass(mins)}">${esc(formatCountdown(mins, S))}</p>`
      : '';

    // html and base are the same row with and without the countdown, so a
    // refresh can tell a countdown tick (base equal, html not) from a change
    // to the rest of the row and fade only what moved.
    const rowHtml = (countdown) => `<li class="${cls}">
      <div class="dep-row">
        <div class="dep-route">
          <span class="dep-leg"><span class="dep-time">${esc(time)}</span>${arrHtml}</span>${viaHtml}
        </div>
        <div class="dep-info">
          ${noticeHtml}${durationHtml}
        </div>${countdown}
      </div>
      ${detailHtml}
    </li>`;

    return {
      minutes: depMinutes,
      // Only a departure that is actually a bestillingsrute gets a deadline row.
      deadlineMinutes: isBooking && bookingDeadline ? osloMinutesFrom(bookingDeadline, toOsloDate(dt)) : null,
      deadline: bookingDeadline,
      deadlineText: bookingDeadline ? fmt(bookingDeadline) : '',
      deadlineDay: deadlineWeekday(bookingDeadline, dt, S.locale),
      time,
      html: rowHtml(countdownHtml),
      base: rowHtml(''),
    };
  });

  // A deadline row is greyed once it is past, exactly like a departure that has
  // already sailed: same timeline, same way of showing a moment has gone. It is
  // measured against now rather than today's clock, because a deadline the
  // evening before has passed while tomorrow's board is still being read.
  const items = timeline(rows).map((row) => {
    if (row.type === 'departure') {
      const dep = rows[row.index];
      return { key: `dep-${dep.time}`, html: dep.html, base: dep.base };
    }
    const dep = rows[row.forIndex];
    const gone = dep.deadline < new Date();
    const label = dep.deadlineDay
      ? fillTokens(S.bookingDeadlineRowDayBefore ?? '{{day}} {{time}}', { day: dep.deadlineDay, time: dep.time })
      : (S.bookingDeadlineRow ?? '{{time}}').replace('{{time}}', dep.time);
    const html = `<li class="dep-deadline-row${gone ? ' passed' : ''}">
      <span class="dep-deadline-time">${esc(dep.deadlineText)}</span>
      ${clockIcon}<span class="dep-deadline-label">${esc(label)}</span>
    </li>`;
    // No countdown here, so any change is a row change.
    return { key: `dl-${dep.time}`, html, base: html };
  });

  const previous = prevRows.get(containerId);
  const list = container.querySelector('.dep-list');
  prevRows.set(containerId, items.map(i => ({ html: i.html, base: i.base })));
  rememberRows(containerId, items.length);

  if (!list || !previous) {
    // Nothing to build on (first load, or after an empty day or an error):
    // one short fade of the whole list.
    container.innerHTML = `<ul class="dep-list is-fresh">${items.map(i => i.html).join('')}</ul>`;
  } else {
    // Row by row against what is on screen, for a refresh and a day change
    // alike. A row that looks the same stays exactly as it is, so the times
    // that do not change between days never blink; a countdown that ticked
    // has only its own element swapped; a row that differs is replaced, with a
    // short fade only when the day changed.
    const lis = [...list.children];
    const build = (html) => {
      const t = document.createElement('template');
      t.innerHTML = html.trim();
      const li = t.content.firstElementChild;
      if (fresh) li.classList.add('is-new');
      return li;
    };
    items.forEach((item, i) => {
      const prev = previous[i];
      const li = lis[i];
      if (!li || !prev) {
        list.appendChild(build(item.html));
        return;
      }
      if (prev.html === item.html) return;
      if (prev.base === item.base) {
        const now = build(item.html).querySelector('.dep-countdown');
        const tick = li.querySelector('.dep-countdown');
        if (tick && now) tick.replaceWith(now);
        else if (now) li.querySelector('.dep-row')?.appendChild(now);
        else tick?.remove();
        return;
      }
      // An open notice stays open across the swap.
      const next = build(item.html);
      if (li.querySelector('.dep-detail.open') && next.querySelector('.dep-detail')) {
        setNoticeOpen(next.querySelector('.dep-detail'), true);
      }
      li.replaceWith(next);
    });
    lis.slice(items.length).forEach(li => li.remove());
  }
}

// The intro line has a two-line slot beside the photo; when it would need a
// third it is hidden, never cut mid-sentence, so the title and the board stay
// where they are.
const intro = document.querySelector(".dep-intro > p");
if (intro) {
  const fit = () => intro.parentElement.classList.toggle("is-tight", intro.scrollHeight > intro.clientHeight + 1);
  new ResizeObserver(fit).observe(intro);
  // The web font wraps differently from the fallback, without the box changing size.
  document.fonts?.ready.then(fit);
}

function setDate() {
  const el = document.getElementById("dep-date");
  if (!el) return;
  const d = dateAtOffset(dayOffset);
  const opts = { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Oslo" };
  const f = d.toLocaleDateString(S.locale, opts);
  el.textContent = f.charAt(0).toUpperCase() + f.slice(1);

  const prev = document.getElementById("dep-prev");
  const next = document.getElementById("dep-next");
  if (prev) prev.disabled = dayOffset <= 0;
  if (next) next.disabled = dayOffset >= MAX_DAY_OFFSET;

  if (!document.getElementById("dep-cal-pop")?.hidden) renderCalendar();

  const kolumbus = document.getElementById("kolumbus-link");
  if (kolumbus) kolumbus.href = kolumbusUrl(toOsloDate(d));
}

// While the first load is out, each list holds its place with as many blank
// rows as the same kind of day had last time, so the board stands at about
// its full length from the start instead of growing when the times arrive.
// Browser storage is a convenience here: without it, a typical day's count.
const ROWS_KEY = 'rovar-dep-rows';
const rowsKey = (id) => `${id} ${dayKind(osloWeekday(`${selectedDate()}T12:00:00Z`))}`;

function rememberedRows(id) {
  try {
    return JSON.parse(localStorage.getItem(ROWS_KEY) || '{}')[rowsKey(id)] || TYPICAL_ROWS;
  } catch {
    return TYPICAL_ROWS;
  }
}

function rememberRows(id, count) {
  try {
    const all = JSON.parse(localStorage.getItem(ROWS_KEY) || '{}');
    all[rowsKey(id)] = count;
    localStorage.setItem(ROWS_KEY, JSON.stringify(all));
  } catch {}
}

const placeholder = (id) =>
  `<ul class="dep-skeleton"><li>${esc(S.loading)}</li>${'<li aria-hidden="true"><span></span></li>'.repeat(rememberedRows(id) - 1)}</ul>`;

// The first load never makes the board shorter than the page was built with,
// whatever replaces the placeholder: fewer rows, or one line of error. The
// page below would otherwise jump up under the reader. The hold is on the pair
// of columns, not on each list, so a direction with one evening departure
// still ends at its last row instead of standing as a box of empty skeleton.
const columns = () => document.querySelector(".dep-columns");

function holdHeight() {
  const el = columns();
  if (el) el.style.minHeight = `${el.offsetHeight}px`;
}

let lastLoad = 0;

// fresh: a new board (first load, day change) animates in. A background
// refresh passes false and only the rows that changed move.
async function loadAll(fresh = false) {
  setDate();
  const ids = ["from-rovar", "from-haugesund"];
  const empty = ids.map(id => document.getElementById(id)).filter(el => el && !el.querySelector(".dep-list"));
  if (empty.length) holdHeight();
  empty.forEach(el => { el.innerHTML = placeholder(el.id); });

  const startTime = osloMidnight(dayOffset);
  const targetDate = selectedDate();
  try {
    const [rovar, haugesund] = await Promise.all([
      fetchDepartures(ROVAR_STOP, startTime),
      fetchDepartures(HAUGESUND_STOP, startTime)
    ]);
    render("from-rovar", filterRoute(rovar, "to-haugesund", targetDate), fresh);
    render("from-haugesund", filterRoute(haugesund, "to-rovar", targetDate), fresh);
    // A day the reader picks is a change they asked for, so it may shrink.
    if (fresh && lastLoad) {
      columns()?.style.removeProperty("min-height");
    }
    lastLoad = Date.now();
  } catch (err) {
    holdHeight();
    ["from-rovar", "from-haugesund"].forEach(id => {
      prevRows.delete(id);
      const el = document.getElementById(id);
      if (!el) return;
      el.innerHTML = `<div class="dep-error">${esc(S.error)}</div>`;
    });
  }
}

document.getElementById("dep-prev")?.addEventListener("click", () => {
  if (dayOffset > 0) { dayOffset--; loadAll(true); }
});
document.getElementById("dep-next")?.addEventListener("click", () => {
  if (dayOffset < MAX_DAY_OFFSET) { dayOffset++; loadAll(true); }
});

// Hand-rolled month grid rather than <input type="date">: the native picker
// takes its first-day-of-week from the browser's locale, so it starts weeks on
// Sunday for many visitors. This one is always Monday-first.

let calView = null;

function renderCalendar() {
  const pop = document.getElementById("dep-cal-pop");
  if (!pop) return;
  if (!calView) calView = selectedDate().slice(0, 7);

  const { lead, days, label } = monthDays(calView, { selected: selectedDate() });
  const { canPrev, canNext } = monthNav(calView);
  const monthLabel = label.toLocaleDateString(S.locale, {
    month: "long", year: "numeric", timeZone: "UTC"
  });

  const cells = [];
  for (let i = 0; i < lead; i++) cells.push('<span class="dep-cal-pad"></span>');
  for (const d of days) {
    const cls = ["dep-cal-day"];
    if (d.isSelected) cls.push("is-selected");
    if (d.isToday) cls.push("is-today");
    cells.push(
      `<button type="button" class="${cls.join(" ")}" data-date="${d.date}"${d.usable ? "" : " disabled"}${d.isSelected ? ' aria-current="date"' : ""}>${d.day}</button>`
    );
  }

  pop.innerHTML = `
    <div class="dep-cal-head">
      <button type="button" class="dep-cal-nav" data-step="-1" aria-label="${esc(S.prevMonth)}"${canPrev ? "" : " disabled"}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M15 18l-6-6 6-6"/></svg>
      </button>
      <span class="dep-cal-month">${esc(monthLabel.charAt(0).toUpperCase() + monthLabel.slice(1))}</span>
      <button type="button" class="dep-cal-nav" data-step="1" aria-label="${esc(S.nextMonth)}"${canNext ? "" : " disabled"}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M9 18l6-6-6-6"/></svg>
      </button>
    </div>
    <div class="dep-cal-grid" role="grid">
      ${weekdayNames(S.locale).map(w => `<span class="dep-cal-wd">${esc(w)}</span>`).join("")}
      ${cells.join("")}
    </div>`;
}

function openCal() {
  const pop = document.getElementById("dep-cal-pop");
  if (!pop) return;
  calView = selectedDate().slice(0, 7);
  renderCalendar();
  pop.hidden = false;
  document.getElementById("dep-cal")?.setAttribute("aria-expanded", "true");
  pop.querySelector(".is-selected")?.focus();
}

function closeCal(refocus) {
  const pop = document.getElementById("dep-cal-pop");
  if (!pop || pop.hidden) return;
  pop.hidden = true;
  const btn = document.getElementById("dep-cal");
  btn?.setAttribute("aria-expanded", "false");
  if (refocus) btn?.focus();
}

document.getElementById("dep-cal")?.addEventListener("click", () => {
  const pop = document.getElementById("dep-cal-pop");
  if (pop?.hidden) openCal(); else closeCal(false);
});

document.getElementById("dep-cal-pop")?.addEventListener("click", (e) => {
  const nav = e.target.closest(".dep-cal-nav");
  if (nav) {
    calView = shiftMonth(calView, Number(nav.dataset.step));
    renderCalendar();
    return;
  }
  const day = e.target.closest(".dep-cal-day");
  if (day && !day.disabled) {
    dayOffset = Math.min(MAX_DAY_OFFSET, Math.max(0, offsetOf(day.dataset.date)));
    closeCal(true);
    loadAll(true);
  }
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeCal(true);
});

document.addEventListener("click", (e) => {
  if (!e.target.closest(".dep-cal-wrap")) closeCal(false);
});

// One listener for both columns, since rows are swapped in and out.
document.querySelector(".dep-columns")?.addEventListener("click", (e) => {
  const notice = e.target.closest(".dep-info-notice");
  if (notice) {
    const detail = notice.closest("li").querySelector(".dep-detail");
    if (detail) setNoticeOpen(detail, !detail.classList.contains("open"));
    return;
  }
});

const REFRESH_MS = 60000;

loadAll(true);
setInterval(() => {
  if (!document.hidden) loadAll();
}, REFRESH_MS);

// Coming back to a backgrounded tab, refresh at once rather than showing a
// countdown that can be up to a minute stale - but only once the rows are
// older than a refresh cycle, so a quick tab switch does not redraw the board.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && Date.now() - lastLoad >= REFRESH_MS) loadAll();
});
