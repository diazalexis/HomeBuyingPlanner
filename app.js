/* Home Planner: page rendering, editing and saving. All math lives in model.js. */
(() => {
  'use strict';
  const M = window.HomeModel;
  const STORE_KEY = 'homeBuyingPlannerState';
  const UI_KEY = 'homeBuyingPlannerUi';
  const THEME_KEY = 'homeBuyingPlannerTheme';
  const $ = (id) => document.getElementById(id);

  const TABS = {
    overview: 'Overview', purchase: 'Purchase', cash: 'Cash plan', loan: 'Loan',
    budget: 'Budget', projects: 'Projects', upkeep: 'Upkeep', todo: 'To-do'
  };
  const BUYING_ORDER = ['overview', 'purchase', 'cash', 'budget', 'projects', 'todo', 'loan', 'upkeep'];
  const OWNING_ORDER = ['overview', 'cash', 'loan', 'budget', 'projects', 'upkeep', 'todo', 'purchase'];
  const STATUS_LABELS = { planned: 'Planned', ordered: 'Ordered', done: 'Done', idea: 'Idea', open: 'Open', scheduled: 'Scheduled', fixed: 'Fixed' };

  let state = M.emptyState();
  let ui = { side: '', showPast: false, hideDone: false };
  let plan = null;
  let tab = 'overview';
  let morphing = false;
  let saveFailed = false;
  let chartWidth = 800;

  /* ---------- formatting ---------- */

  const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  const money = (n) => (Number.isFinite(n) ? usd.format(Math.round(n) || 0) : '–');
  const signed = (n) => (n > 0 ? `+${money(n)}` : money(n));
  const percent = (n, digits = 1) => `${Number(n.toFixed(digits))}%`;
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  function dateLabel(iso, withYear = true) {
    if (!iso) return '';
    return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC' }).format(M.toDate(iso));
  }
  function relativeDay(iso) {
    const days = M.daysBetween(plan.today, iso);
    if (days === 0) return 'today';
    if (days === 1) return 'tomorrow';
    if (days < 0) return `${plural(-days, 'day')} late`;
    return `in ${plural(days, 'day')}`;
  }
  function duration(months) {
    const years = Math.floor(months / 12), rest = months % 12;
    return [years ? plural(years, 'year') : '', rest || !years ? plural(rest, 'month') : ''].filter(Boolean).join(' ');
  }

  /* ---------- reading and writing state by path, such as "projects.p1.name" ---------- */

  const step = (node, key) => (Array.isArray(node) ? node.find((item) => item.id === key) : node?.[key]);
  function setPath(path, value) {
    const keys = path.split('.');
    const last = keys.pop();
    const target = keys.reduce(step, state);
    if (target) target[last] = value;
  }

  /* ---------- controls ---------- */

  function input(path, value, { kind = 'text', placeholder = '', label = '', cls = '', id = '', describedby = '' } = {}) {
    const type = kind === 'date' ? 'date' : 'text';
    const mode = kind === 'money' || kind === 'percent' ? ' inputmode="decimal"' : kind === 'integer' ? ' inputmode="numeric"' : '';
    const shown = ['money', 'percent', 'integer'].includes(kind) ? M.formatInput(value, kind) : value;
    const invalid = ['money', 'percent', 'integer'].includes(kind) && !M.isBlank(value) && !Number.isFinite(M.parseNumber(value));
    return `<input type="${type}" data-bind="${esc(path)}" data-kind="${kind}" value="${esc(shown)}"${mode} autocomplete="off"` +
      `${id ? ` id="${id}"` : ''}${placeholder ? ` placeholder="${esc(placeholder)}"` : ''}${label ? ` aria-label="${esc(label)}"` : ''}` +
      `${describedby ? ` aria-describedby="${describedby}"` : ''}${cls ? ` class="${cls}"` : ''}${invalid ? ' aria-invalid="true"' : ''}>`;
  }
  /** A one-line field that grows when the text wraps. */
  const wrapping = (path, value, { placeholder = '', label = '', cls = '' }) =>
    `<textarea rows="1" data-bind="${esc(path)}" placeholder="${esc(placeholder)}" aria-label="${esc(label)}"${cls ? ` class="${cls}"` : ''}>${esc(value)}</textarea>`;
  function select(path, value, options, { label = '', id = '' } = {}) {
    return `<select data-bind="${esc(path)}"${id ? ` id="${id}"` : ''}${label ? ` aria-label="${esc(label)}"` : ''}>${options.map(([v, text]) => (
      `<option value="${esc(v)}"${v === value ? ' selected' : ''}>${esc(text)}</option>`)).join('')}</select>`;
  }
  function monthOptions(value, blank) {
    const thisMonth = plan.today.slice(0, 7);
    const first = [thisMonth, plan.closing.start, value].filter(M.isMonth).sort()[0];
    const from = M.addMonths(first, -12);
    const months = [];
    for (let i = 0; i <= Math.max(84, M.monthsBetween(from, thisMonth) + 72); i++) months.push(M.addMonths(from, i));
    if (value && !months.includes(value)) months.push(value);
    return [['', blank], ...months.map((m) => [m, M.monthLabel(m, 'short')])];
  }
  function field(key, label, { help = '', placeholder = '', blank = 'Not set' } = {}) {
    const kind = M.FIELD_KINDS[key];
    const id = `f-${key}`;
    const value = state.fields[key];
    const control = kind === 'month'
      ? select(`fields.${key}`, value, monthOptions(value, blank), { id })
      : input(`fields.${key}`, value, { kind, placeholder, id, describedby: help ? `${id}-help` : '' });
    return `<div class="field"><label for="${id}">${esc(label)}</label>${control}${help ? `<p class="help" id="${id}-help">${esc(help)}</p>` : ''}</div>`;
  }
  const button = (act, label, { id = '', cls = 'quiet', aria = '' } = {}) =>
    `<button type="button" class="${cls}" data-act="${act}"${id ? ` data-id="${esc(id)}"` : ''}${aria ? ` aria-label="${esc(aria)}"` : ''}>${label}</button>`;
  const remove = (list, item, name) => button('remove', '&times;', { id: `${list}.${item.id}`, cls: 'remove', aria: `Remove ${name || 'this row'}` });

  /* ---------- shared pieces ---------- */

  const panel = (title, body, { note = '', action = '', cls = '' } = {}) =>
    `<section class="panel ${cls}">${title ? `<div class="panel-head"><h2>${title}</h2>${action}</div>` : ''}${note ? `<p class="note">${note}</p>` : ''}${body}</section>`;
  const ledger = (rows) => `<dl class="ledger">${rows.filter(Boolean).map(([label, value, cls = '', sub = '']) =>
    `<div class="${cls}"><dt>${label}${sub ? `<small>${sub}</small>` : ''}</dt><dd>${value}</dd></div>`).join('')}</dl>`;
  const facts = (items) => `<dl class="facts">${items.filter(Boolean).map(([label, value, sub = '']) =>
    `<div><dt>${label}</dt><dd>${value}</dd>${sub ? `<dd class="sub">${sub}</dd>` : ''}</div>`).join('')}</dl>`;

  /** One bar split into parts, with a legend that carries every name and amount. */
  function splitBar(parts, name) {
    const shown = parts.filter((part) => part.value > 0);
    const total = shown.reduce((sum, part) => sum + part.value, 0);
    if (!total) return '';
    return `<div class="split" role="img" aria-label="${esc(`${name}: ${shown.map((p) => `${p.label} ${money(p.value)}`).join(', ')}`)}">${shown.map((part) =>
      `<span class="s${part.slot}" style="flex-grow:${(part.value / total * 1000).toFixed(1)}" title="${esc(`${part.label}: ${money(part.value)}`)}"></span>`).join('')}</div>
      <ul class="legend">${shown.map((part) => `<li><i class="s${part.slot}"></i>${esc(part.label)}<b>${money(part.value)}</b><span>${percent(part.value / total * 100, 0)}</span></li>`).join('')}</ul>`;
  }
  const paymentParts = () => [
    { label: 'Principal & interest', value: plan.loan.pAndI, slot: 1 },
    { label: 'Property tax', value: plan.loan.tax, slot: 2 },
    { label: 'Insurance', value: plan.loan.insurance, slot: 3 },
    { label: 'HOA', value: plan.loan.hoa, slot: 4 },
    { label: 'PMI', value: plan.loan.pmi, slot: 5 }
  ];

  /* ---------- charts ---------- */

  function niceStep(range, target) {
    const rough = range / target;
    const power = Math.pow(10, Math.floor(Math.log10(rough)));
    return [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= rough);
  }
  const compact = (n) => (Math.abs(n) >= 1000 ? `${n < 0 ? '-' : ''}$${Math.round(Math.abs(n) / 1000)}K` : money(n));
  const charts = {};

  /**
   * series: [{ name, slot, values, dashedFrom }], all sharing `labels`.
   * marks: [{ index, text, value }] labelled points. divider: { index, text } a vertical event line.
   */
  function lineChart(id, { labels, ticks, series, marks = [], divider = null, height = 260, summary }) {
    const width = Math.max(300, chartWidth);
    const pad = { l: 48, r: 18, t: 26, b: 26 };
    const all = series.flatMap((s) => s.values);
    const low = Math.min(0, ...all), high = Math.max(1, ...all);
    const stepSize = niceStep(high - low, 4);
    const min = Math.floor(low / stepSize) * stepSize, max = Math.ceil(high / stepSize) * stepSize;
    const x = (i) => pad.l + (labels.length < 2 ? 0 : i / (labels.length - 1)) * (width - pad.l - pad.r);
    const y = (v) => pad.t + (max - v) / (max - min) * (height - pad.t - pad.b);
    const path = (values, from, to) => values.slice(from, to + 1).map((v, i) => `${i ? 'L' : 'M'}${x(from + i).toFixed(1)},${y(v).toFixed(1)}`).join('');
    let svg = '';
    for (let v = min; v <= max + stepSize / 2; v += stepSize) {
      svg += `<line class="${Math.abs(v) < 1 ? 'axis' : 'grid'}" x1="${pad.l}" x2="${width - pad.r}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text x="${pad.l - 8}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${compact(v)}</text>`;
    }
    ticks.forEach(([i, text]) => {
      const anchor = i === 0 ? 'start' : i === labels.length - 1 ? 'end' : 'middle';
      svg += `<text x="${x(i).toFixed(1)}" y="${height - 6}" text-anchor="${anchor}">${esc(text)}</text>`;
    });
    if (divider) {
      const dx = x(divider.index), left = dx > width * 0.7;
      svg += `<line class="divider" x1="${dx.toFixed(1)}" x2="${dx.toFixed(1)}" y1="${pad.t - 12}" y2="${height - pad.b}"/><text class="strong" x="${(dx + (left ? -6 : 6)).toFixed(1)}" y="${pad.t - 4}" text-anchor="${left ? 'end' : 'start'}">${esc(divider.text)}</text>`;
    }
    series.forEach((s) => {
      const last = s.values.length - 1;
      const split = s.dashedFrom ?? last;
      if (split > 0) svg += `<path class="line l${s.slot}" d="${path(s.values, 0, split)}"/>`;
      if (split < last) svg += `<path class="line forecast l${s.slot}" d="${path(s.values, Math.max(0, split), last)}"/>`;
    });
    marks.forEach((mark) => {
      const mx = x(mark.index), my = y(mark.value);
      // A label on the event line moves to its right so the line does not cross the text.
      const beside = divider && divider.index === mark.index && mx < width - 130;
      const anchor = mx > width - 90 ? 'end' : beside || mx < pad.l + 60 ? 'start' : 'middle';
      const below = my < pad.t + 24;
      svg += `<circle class="dot l${mark.slot || 1}" cx="${mx.toFixed(1)}" cy="${my.toFixed(1)}" r="4.5"/><text class="strong" x="${(mx + (beside ? 9 : 0)).toFixed(1)}" y="${(my + (below ? 20 : -11)).toFixed(1)}" text-anchor="${anchor}">${esc(mark.text)}</text>`;
    });
    charts[id] = { labels, series, xs: labels.map((_, i) => x(i)), ys: series.map((s) => s.values.map(y)), top: pad.t, bottom: height - pad.b, width };
    const keys = series.length > 1 || series[0].dashedFrom !== undefined
      ? `<ul class="keys">${series.map((s) => `<li><i class="k${s.slot}"></i>${esc(s.name)}</li>${s.dashedFrom !== undefined ? `<li><i class="k${s.slot} forecast"></i>Forecast</li>` : ''}`).join('')}</ul>` : '';
    return `${keys}<div class="chart" data-chart="${id}" style="height:${height}px"><svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" tabindex="0" role="img" aria-label="${esc(summary)}">${svg}<g class="hover"></g></svg><div class="tip" hidden></div></div>`;
  }

  function hoverChart(holder, index) {
    const chart = charts[holder.dataset.chart];
    const tip = holder.querySelector('.tip'), layer = holder.querySelector('.hover');
    if (index === null || !chart) { tip.hidden = true; layer.innerHTML = ''; delete holder.dataset.index; return; }
    const i = Math.min(chart.labels.length - 1, Math.max(0, index));
    holder.dataset.index = i;
    layer.innerHTML = `<line class="cross" x1="${chart.xs[i]}" x2="${chart.xs[i]}" y1="${chart.top}" y2="${chart.bottom}"/>` +
      chart.series.map((s, n) => (s.values[i] === undefined ? '' : `<circle class="dot l${s.slot}" cx="${chart.xs[i]}" cy="${chart.ys[n][i]}" r="4.5"/>`)).join('');
    tip.innerHTML = `<span>${esc(chart.labels[i])}</span>${chart.series.map((s) => (s.values[i] === undefined ? '' :
      `<div><i class="k${s.slot}"></i><b>${money(s.values[i])}</b>${chart.series.length > 1 ? esc(s.name) : ''}</div>`)).join('')}`;
    tip.hidden = false;
    const half = tip.offsetWidth / 2;
    tip.style.left = `${Math.min(chart.width - half, Math.max(half, chart.xs[i]))}px`;
  }

  function cashChart() {
    const thisMonth = plan.today.slice(0, 7);
    const from = state.home ? M.addMonths(thisMonth, -12) : '';
    const rows = plan.rows.filter((row) => row.kind !== 'contract' && row.label && row.month >= from);
    if (rows.length < 2) return '<p class="empty">Add your cash, savings and closing date to see the chart.</p>';
    const values = rows.map((row) => row.ending);
    const closingIndex = rows.findIndex((row) => row.kind === 'closing');
    const lastRecorded = rows.reduce((found, row, i) => (row.recorded ? i : found), 0);
    const lowFrom = Math.max(0, state.home ? rows.findIndex((row) => row.month >= thisMonth) : closingIndex);
    const lowIndex = values.reduce((best, v, i) => (i >= lowFrom && v < values[best] ? i : best), lowFrom);
    const end = rows.length - 1;
    const marks = [{ index: lowIndex, value: values[lowIndex], text: `Low ${money(values[lowIndex])}` }];
    if (end - lowIndex > 2) marks.push({ index: end, value: values[end], text: money(values[end]) });
    const every = Math.ceil(rows.length / Math.max(3, Math.floor(chartWidth / 90)));
    return lineChart('cash', {
      labels: rows.map((row) => row.label), series: [{ name: 'Recorded', slot: 1, values, dashedFrom: lastRecorded }], marks,
      ticks: rows.map((row, i) => [i, row.month ? M.monthLabel(row.month, 'short') : row.label]).filter(([i]) => i === end || (i % every === 0 && end - i >= every * 0.75)),
      divider: closingIndex > 0 ? { index: closingIndex, text: 'Closing' } : null,
      summary: `Cash at the end of each month, from ${rows[0].label} to ${rows[end].label}. Lowest point ${state.home ? 'ahead' : 'from closing on'}: ${money(values[lowIndex])} in ${rows[lowIndex].label}.`
    });
  }

  function loanChart() {
    const { rows, base, hasExtra, loan } = plan.loan;
    const longest = Math.max(rows.length, base.length);
    if (!longest) return '';
    const points = [0];
    for (let i = 12; i < longest; i += 12) points.push(i);
    points.push(longest);
    const read = (list) => points.map((n) => (n === 0 ? loan : list[n - 1]?.balance ?? 0));
    const first = base[0].month;
    const labels = points.map((n) => M.monthLabel(M.addMonths(first, Math.max(0, n - 1))));
    const gap = Math.max(5, Math.ceil(points.length / Math.max(3, Math.floor(chartWidth / 80)) / 5) * 5);
    return lineChart('loan', {
      labels, height: 230,
      series: [...(hasExtra ? [{ name: 'With extra payments', slot: 1, values: read(rows) }] : []), { name: hasExtra ? 'Regular payments only' : 'Balance', slot: hasExtra ? 4 : 1, values: read(base) }],
      ticks: points.map((n, i) => [i, M.addMonths(first, Math.max(0, n - 1)).slice(0, 4)]).filter(([i]) => i % gap === 0),
      summary: `Loan balance from ${money(loan)} to zero, paid off ${plan.loan.payoff ? M.monthLabel(plan.loan.payoff) : 'later than the original term'}.`
    });
  }

  /* ---------- overview ---------- */

  function comingUp(limit) {
    const items = M.upcoming(state, plan, plan.today, state.home ? 45 : 60);
    if (!items.length) return `<p class="empty">Nothing is due soon.${plan.closing.date ? '' : ' Add a closing date on the Purchase tab to put dates on your to-do list.'}</p>`;
    return `<ul class="agenda">${items.slice(0, limit).map((item) => {
      const late = item.due < plan.today;
      const box = item.type === 'task' || item.type === 'upkeep'
        ? `<input type="checkbox" data-act-change="${item.type === 'task' ? 'finish-task' : 'finish-upkeep'}" data-id="${esc(item.id)}" aria-label="Mark done: ${esc(item.text)}">` : '<span class="nobox"></span>';
      return `<li data-key="${esc(item.type + item.id)}">${box}<span>${esc(item.text)}${item.amount ? ` <b>${money(item.amount)}</b>` : ''}</span><time datetime="${item.due}"${late ? ' class="late"' : ''}>${dateLabel(item.due, false)}<small>${relativeDay(item.due)}</small></time></li>`;
    }).join('')}</ul>${items.length > limit ? `<p class="note">${plural(items.length - limit, 'more item')} on the <a href="#todo">To-do</a>${state.home ? ' and <a href="#upkeep">Upkeep</a> tabs' : ' tab'}.</p>` : ''}`;
  }

  const warningList = (list = plan.warnings) => (list.length ? `<ul class="warnings">${list.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : '');

  function viewWelcome() {
    return `<section class="panel welcome"><h1>Plan the purchase, then run the house</h1>
      <p>Enter your price, loan and savings to see what you need at closing and what is left afterwards. Once you close, the same plan tracks your loan, cash, projects and upkeep.</p>
      <div class="actions">${button('import', 'Import a saved file', { cls: 'primary' })}<a class="button" href="#purchase">Start with the price</a></div>
      <p class="note">Everything you type stays in this browser. Nothing is sent anywhere.</p></section>`;
  }

  function sideSwitch(side) {
    return `<div class="switch" role="group" aria-label="View">${[['buying', 'Before closing'], ['owning', 'After closing']].map(([key, label]) =>
      `<button type="button" data-act="side" data-id="${key}" aria-pressed="${side === key}">${label}</button>`).join('')}</div>`;
  }

  function viewOverview() {
    if (!plan.active) return viewWelcome();
    const side = ui.side || (state.home ? 'owning' : 'buying');
    const { core, loan, budget, closing } = plan;
    const left = budget.budgetIncome > 0 ? [`Left over each month`, money(budget.monthlyAvailableForSavings), 'after housing and your budget'] : null;
    let top;

    if (side === 'buying') {
      const spend = loan.pitia + budget.fixedExpenses + budget.flexibleExpenses;
      const months = spend > 0 && plan.cashAfterClosing > 0 ? ` That covers about ${(plan.cashAfterClosing / spend).toFixed(1)} months of bills and spending.` : '';
      const due = closing.date && !state.home && M.daysBetween(plan.today, closing.date) <= 3;
      top = `<div class="headline"><div><p class="lead">Cash left the day you close</p><p class="figure ${plan.buffer.level}">${money(plan.cashAfterClosing)}</p>
          <p>${plan.buffer.label}.${months}</p></div>
          ${state.home ? '' : button('closing', 'Record closing', { cls: due ? 'primary' : 'button' })}</div>
        ${facts([
          [state.home ? 'Closed' : 'Closing', closing.date ? dateLabel(closing.date) : closing.month ? M.monthLabel(closing.month) : 'No date yet', closing.date && !state.home ? relativeDay(closing.date) : ''],
          ['Cash to close', money(loan.cashToClose), `${money(core.priorDeposits)} already deposited`],
          ['Monthly payment', money(loan.pitia), `${percent(loan.rate, 3)} on ${money(loan.loan)}`],
          left
        ])}`;
    } else {
      const share = Math.min(100, Math.max(0, loan.equityPct));
      const now = plan.current && state.home ? plan.current : null;
      top = `${state.home ? '' : `<div class="banner"><p>This is a preview built from your plan. Record closing once you have the final figures.</p>${button('closing', 'Record closing', { cls: 'button' })}</div>`}
        <div class="headline"><div><p class="lead">${state.home ? 'Your equity' : 'Equity on day one'}</p><p class="figure">${money(loan.equity)}</p>
          <p>You own ${percent(loan.equityPct)} of ${money(loan.value)}. ${money(loan.balance)} is left on the loan.</p></div></div>
        <div class="meter" role="img" aria-label="${percent(share)} owned"><span style="width:${share.toFixed(1)}%"></span></div>
        ${facts([
          [state.home ? 'Next payment' : 'First payment', dateLabel(loan.nextPayment), `${money(loan.pitia - loan.hoa)}${loan.hoa ? `, plus ${money(loan.hoa)} HOA` : ''}`],
          now ? [now.recorded ? 'Cash, last recorded' : 'Cash, forecast', money(now.ending), `end of ${now.label}`] : ['Cash left the day you close', money(plan.cashAfterClosing), plan.buffer.label],
          plan.lowestAfter ? ['Lowest month ahead', money(plan.lowestAfter.ending), `end of ${plan.lowestAfter.label}`] : null,
          left
        ])}`;
    }
    return `<div class="title-row"><h1>${esc(state.fields.homeName || 'Overview')}</h1>${sideSwitch(side)}</div>
      ${warningList(plan.warnings.filter((w) => !w.startsWith(plan.buffer.label)))}
      ${panel('', top)}
      ${panel('Cash at the end of each month', cashChart(), { action: '<a href="#cash">Open cash plan</a>' })}
      <div class="columns">
        ${panel('Coming up', comingUp(6), { action: '<a href="#todo">All to-dos</a>' })}
        ${side === 'buying'
          ? panel('Monthly payment', splitBar(paymentParts(), 'Monthly payment'), { action: '<a href="#loan">Loan details</a>' })
          : panel('Projects and purchases', state.projects.length ? ledger([
              ['Still to spend', money(plan.projects.toSpend), 'total'], ['Spent so far', money(plan.projects.spent)],
              plan.projects.undated ? ['Planned without a month', money(plan.projects.undated), '', 'Not in the cash plan yet'] : null,
              plan.projects.ideas ? ['Ideas', money(plan.projects.ideas), '', 'Not in the cash plan'] : null
            ]) : '<p class="empty">Add furniture, blinds and renovations to see how they affect your cash.</p>', { action: '<a href="#projects">Open projects</a>' })}
      </div>`;
  }

  /* ---------- purchase ---------- */

  function viewPurchase() {
    const { core, closing, loan } = plan;
    const f = state.fields;
    const locked = state.home ? `<div class="banner"><p>You closed on ${dateLabel(state.home.closedOn)}. The Loan and Cash plan tabs now use your recorded figures. This page is your original plan.</p>${button('closing', 'Edit closing figures', { cls: 'button' })}</div>` : '';
    const group = (title, body) => `<fieldset><legend>${title}</legend><div class="fields">${body}</div></fieldset>`;
    return `<div class="title-row"><h1>Purchase</h1></div>${locked}<div class="columns wide-left"><div>${panel('', [
      group('Price', field('homeName', 'Home name', { placeholder: 'Shown on the overview' }) + field('base', 'Base price') + field('lot', 'Homesite premium') + field('structural', 'Structural options') + field('design', 'Design options')),
      group('Loan', field('down', 'Down payment') + field('lockRate', 'Interest rate') +
        (core.downPct > 0 && core.downPct < 20 ? field('pmiRate', 'PMI yearly rate', { placeholder: percent(M.ASSUMPTIONS.defaultPmiAnnualPct, 3), help: 'Applies below 20% down.' }) : '')),
      group('Closing costs and incentive',
        field('closingCosts', 'Closing costs', { help: 'Leave out points. They go below.' }) + field('buydown', 'Points to lower the rate') +
        field('flexCash', 'Builder or lender incentive') +
        field('closingCostCredit', 'Incentive for closing costs', { placeholder: `Auto: ${money(Math.min(core.closingCosts, core.totalIncentive))}`, help: 'Whatever is left goes to points.' }) +
        field('depositsPaid', 'Deposits already paid', { placeholder: `Estimate: ${money(core.priorDeposits)}`, help: 'Enter your receipts. The estimate is 5% of base and lot plus 20% of options.' })),
      group('Closing date',
        field('closingDate', 'Closing date', { help: 'Sets your to-do dates and cash plan.' }) +
        (closing.fromDate ? '' : field('monthsToClose', 'Or months until closing', { help: 'Used until you know the date.' }))),
      group('Monthly costs',
        field('taxOverride', 'Property tax per month', { placeholder: `Auto: ${money(core.autoMonthlyTax)}` }) +
        field('insurance', 'Insurance per month') + field('hoa', 'HOA per month') +
        (M.isBlank(f.taxOverride) ? field('assessmentRatio', 'Assessment ratio', { placeholder: '35%' }) + field('propertyTaxRate', 'Property tax rate', { placeholder: '3.66%', help: 'These defaults are only estimates. Check your county rate.' }) : ''))
    ].join(''))}</div>
    <div class="sticky">${panel('Cash to close', ledger([
      ['Purchase price', money(core.totalPrice)],
      [`Down payment (${percent(core.downPct)})`, money(core.downPaymentAmount), 'start'],
      ['Closing costs', money(core.closingCosts)],
      core.buydown ? ['Points', money(core.buydown)] : null,
      ['Deposits already paid', money(-core.priorDeposits), '', core.depositsRecorded ? '' : 'Estimated'],
      core.totalIncentive ? ['Incentive used', money(-core.incentiveUsed), '', core.unusedIncentive > 0.5 ? `${money(core.unusedIncentive)} goes unused` : 'All of it is used'] : null,
      ['Cash to close', money(core.cashToClose), 'total', core.buydownOutOfPocket > 0.5 ? `Includes ${money(core.buydownOutOfPocket)} of points the incentive does not cover` : '']
    ]))}${panel('Monthly payment', splitBar(state.home ? [
      { label: 'Principal & interest', value: core.pAndI, slot: 1 }, { label: 'Property tax', value: core.monthlyPropertyTax, slot: 2 },
      { label: 'Insurance', value: core.monthlyInsurance, slot: 3 }, { label: 'HOA', value: core.hoa, slot: 4 }, { label: 'PMI', value: core.pmiMonthly, slot: 5 }
    ] : paymentParts(), 'Monthly payment') + ledger([['Total each month', money(core.pitia), 'total', `${money(state.home ? core.loanAmount : loan.loan)} loan`]]))}</div></div>`;
  }

  /* ---------- cash plan ---------- */

  function cashRow(row) {
    const buying = row.phase === 'buying';
    const thisMonth = row.month === plan.today.slice(0, 7) && row.kind !== 'contract';
    const home = buying
      ? input(`actuals.costs.${row.key}`, state.actuals.costs[row.key] ?? '', { kind: 'money', placeholder: money(row.defaultHome), label: `Home costs, ${row.label}`, cls: 'num' })
      : `<span class="num">${money(row.home)}</span>`;
    return `<tr data-key="${row.key}" class="${row.kind}${thisMonth ? ' now' : ''}"><th scope="row">${esc(row.label)}${thisMonth ? '<small>This month</small>' : ''}</th>
      <td>${input(`actuals.events.${row.key}`, state.actuals.events[row.key] ?? '', { placeholder: row.defaultEvent, label: `What happens, ${row.label}` })}</td>
      <td class="num">${row.save === null ? '–' : money(row.save)}</td><td class="num">${home}</td><td class="num">${row.purchases ? money(row.purchases) : '–'}</td>
      <td class="num">${row.kind === 'contract' ? money(row.ending) : input(`actuals.endingBalances.${row.key}`, state.actuals.endingBalances[row.key] ?? '', { kind: 'money', placeholder: money(row.forecast), label: `Month-end cash, ${row.label}`, cls: `num${row.ending < 0 ? ' negative' : ''}` })}</td></tr>`;
  }

  function viewCash() {
    const recent = M.addMonths(plan.today.slice(0, 7), -2);
    const past = state.home ? plan.rows.filter((row) => row.month < recent) : [];
    const rows = plan.rows.filter((row) => ui.showPast || !past.includes(row));
    const { closing, budget, loan } = plan;
    const first = loan.firstPayment.slice(0, 7);
    const skipped = plan.after.filter((row) => row.month < first).map((row) => M.monthLabel(row.month));
    const story = plan.after.length ? `<p class="story">${[
      state.home ? (plan.current ? `${plan.current.recorded ? 'You recorded' : 'You should have about'} <b>${money(plan.current.ending)}</b> at the end of ${plan.current.label}.` : '') : `You have about <b>${money(plan.cashAfterClosing)}</b> the day you close.`,
      skipped.length && first >= plan.today.slice(0, 7) ? `${skipped.join(' and ')} has no mortgage payment. The first one is due ${dateLabel(loan.firstPayment)}.` : '',
      budget.budgetIncome > 0 ? `${state.home ? 'You' : 'From then on you'} keep about <b>${money(budget.monthlyAvailableForSavings)}</b> a month${!state.home && plan.inputs.monthlySave > 0 ? `, compared with ${money(plan.inputs.monthlySave)} before closing` : ''}.` : 'Fill in the <a href="#budget">Budget</a> tab so the months after closing include your income and spending.',
      plan.lowestAfter ? `Your lowest month-end ${state.home ? 'ahead' : 'after closing'} is <b>${money(plan.lowestAfter.ending)}</b> in ${plan.lowestAfter.label}.` : ''
    ].filter(Boolean).join(' ')}</p>` : '';
    return `<div class="title-row"><h1>Cash plan</h1></div>${warningList()}
      ${panel('', story + cashChart())}
      ${panel('Starting point', `<div class="fields three">${
        field('runwayStartMonth', 'Starting month', { blank: closing.fromDate ? 'This month' : 'Not set' }) + field('cash', 'Cash at the start') + field('monthlySave', 'Saved each month before closing') +
        field('preCloseSave', 'Closing month: saved before you wire', { placeholder: `All of it: ${money(plan.inputs.monthlySave)}`, help: 'Leave out paychecks that arrive after the wire.' }) +
        field('monthsAfter', state.home ? 'Months to look ahead' : 'Months to show after closing', { placeholder: '12' })}</div>`)}
      ${panel('Month by month', `${plan.rows.length ? `<div class="table-wrap"><table class="cash"><thead><tr><th scope="col">Month</th><th scope="col">What happens</th><th scope="col" class="num">Money saved</th><th scope="col" class="num">Home costs</th><th scope="col" class="num">Purchases</th><th scope="col" class="num">Month-end cash</th></tr></thead><tbody>${rows.map(cashRow).join('')}</tbody></table></div>` : '<p class="empty">Add your starting cash and monthly savings above.</p>'}
        ${plan.rows.length && !plan.after.length ? '<p class="note">Add a closing date on the <a href="#purchase">Purchase</a> tab to see the months after closing.</p>' : ''}`, {
        note: 'Grey numbers are forecasts. Type your real month-end balance over one and every later month updates. After closing, money saved is take-home pay minus your non-housing budget.',
        action: past.length ? button('past', ui.showPast ? 'Hide earlier months' : 'Show earlier months') : ''
      })}`;
  }

  /* ---------- loan ---------- */

  function viewLoan() {
    const { loan, refinance: refi, escrow } = plan;
    if (!(loan.loan > 0)) return `<div class="title-row"><h1>Loan</h1></div>${panel('', '<p class="empty">Enter the price and down payment on the <a href="#purchase">Purchase</a> tab first.</p>')}`;
    const payoffText = loan.payoff ? M.monthLabel(loan.payoff) : 'Not within this schedule';
    const refiText = !refi ? '<p class="empty">Enter a new rate to compare it with your loan.</p>'
      : refi.monthlySaving <= 0 ? `<p class="story">The new payment would be ${money(refi.newPayment)}, which is ${money(-refi.monthlySaving)} a month more than today.</p>`
        : `<p class="story">Principal and interest would drop by <b>${money(refi.monthlySaving)}</b> a month to ${money(refi.newPayment)}. ${refi.costs > 0 ? `You would earn back the costs in <b>${duration(refi.breakevenMonths)}</b>.` : ''} Over the full term you would pay ${money(Math.abs(refi.lifetimeSaving))} ${refi.lifetimeSaving >= 0 ? 'less' : 'more'}, costs included.</p>`;
    const escrowText = !escrow ? '<p class="empty">Enter the yearly bills when they arrive.</p>'
      : `<p class="story">Your payment sets aside ${money(escrow.collected)} a year and the bills come to ${money(escrow.bills)}. ${Math.abs(escrow.difference) < 12 ? 'They match.' : escrow.difference > 0 ? `You are ahead by <b>${money(escrow.difference)}</b>.` : `You are short by <b>${money(-escrow.difference)}</b>, so expect the payment to rise by about ${money(-escrow.difference / 12)} a month, plus any catch-up.`}</p>`;
    return `<div class="title-row"><h1>Loan</h1>${button('closing', state.home ? 'Edit closing figures' : 'Record closing', { cls: 'button' })}</div>
      ${state.home ? '' : '<div class="banner"><p>These numbers come from your plan until you record closing.</p></div>'}
      <div class="columns"><div>${panel('Where it stands', ledger([
        ['Balance', money(loan.balance), 'total'], ['Original loan', money(loan.loan), '', `${percent(loan.rate, 3)} for ${duration(loan.termMonths)}`],
        ['Home value', money(loan.value)], ['Your equity', money(loan.equity), '', percent(loan.equityPct)],
        [state.home ? 'Next payment' : 'First payment', dateLabel(loan.nextPayment)], ['Paid off', payoffText],
        loan.pmiRequestMonth ? ['Ask to remove PMI', M.monthLabel(loan.pmiRequestMonth), '', `Ends by itself around ${loan.pmiEndMonth ? M.monthLabel(loan.pmiEndMonth) : 'later'}`] : null
      ]) + `<div class="fields">${field('homeValue', 'Home value today', { placeholder: money(loan.price), help: 'Leave blank to use the purchase price.' })}${field('statementBalance', 'Balance on your latest statement', { help: 'Corrects the schedule.' })}${field('statementMonth', 'Statement month')}</div>`)}</div>
      <div>${panel('Monthly payment', splitBar(paymentParts(), 'Monthly payment') + ledger([['Total each month', money(loan.pitia), 'total']]))}</div></div>
      ${panel('Paying extra', `<div class="fields three">${field('extraMonthly', 'Extra each month')}${field('lumpAmount', 'One-time payment')}${field('lumpMonth', 'One-time payment month')}</div>
        <p class="story">${loan.hasExtra ? `You would finish <b>${duration(Math.max(0, loan.monthsSaved))} sooner</b>, in ${payoffText}, and save <b>${money(loan.interestSaved)}</b> in interest. These payments are included in your cash plan.` : `On regular payments you finish in ${payoffText} and pay ${money(loan.interest)} in interest.`}</p>
        ${loanChart()}
        <details><summary>Year-by-year table</summary><div class="table-wrap"><table><thead><tr><th scope="col">Year</th><th scope="col" class="num">Interest</th><th scope="col" class="num">Principal</th><th scope="col" class="num">Extra</th><th scope="col" class="num">Balance</th></tr></thead><tbody>${M.yearlySchedule(loan.rows).map((y) => `<tr><th scope="row">${y.year}</th><td class="num">${money(y.interest)}</td><td class="num">${money(y.principal)}</td><td class="num">${y.extra ? money(y.extra) : '–'}</td><td class="num">${money(y.balance)}</td></tr>`).join('')}</tbody></table></div></details>`)}
      <div class="columns">${panel('Refinance check', `<div class="fields">${field('refiRate', 'New rate')}${field('refiYears', 'New term in years', { placeholder: '30' })}${field('refiCosts', 'Cost to refinance')}</div>${refiText}`)}
      ${panel('Escrow check', `<div class="fields">${field('actualAnnualTax', 'Property tax bill for the year')}${field('actualAnnualInsurance', 'Insurance bill for the year')}</div>${escrowText}`, { note: 'On a new build, the first tax bills may cover only the land. The payment often jumps after the finished home is assessed.' })}</div>`;
  }

  /* ---------- budget ---------- */

  function viewBudget() {
    const { budget: b, loan } = plan;
    const f = state.fields;
    const names = [f.person1Name || 'Person 1', f.person2Name || 'Person 2'];
    const group = (key, title, sum1, sum2) => {
      const items = state.expenses.filter((e) => e.group === key);
      return `<tbody><tr class="section"><th scope="rowgroup" colspan="4">${title}</th></tr>${items.map((e) => `<tr data-key="${esc(e.id)}"><td>${input(`expenses.${e.id}.label`, e.label, { label: 'Expense name', placeholder: 'Name' })}</td>
        <td>${input(`expenses.${e.id}.p1`, e.p1, { kind: 'money', placeholder: '$0', cls: 'num', label: `${e.label || 'Expense'}, ${names[0]}` })}</td><td>${input(`expenses.${e.id}.p2`, e.p2, { kind: 'money', placeholder: '$0', cls: 'num', label: `${e.label || 'Expense'}, ${names[1]}` })}</td><td>${remove('expenses', e, e.label)}</td></tr>`).join('')}
        <tr class="sum"><td>${button('add-expense', 'Add expense', { id: key })}</td><td class="num">${money(sum1)}</td><td class="num">${money(sum2)}</td><td></td></tr></tbody>`;
    };
    return `<div class="title-row"><h1>Budget</h1></div><div class="columns wide-left">
      ${panel('Each month', `<div class="table-wrap"><table class="budget"><thead><tr><th scope="col"></th><th scope="col">${input('fields.person1Name', f.person1Name, { label: 'First person', placeholder: 'Person 1', cls: 'num' })}</th><th scope="col">${input('fields.person2Name', f.person2Name, { label: 'Second person', placeholder: 'Person 2', cls: 'num' })}</th><th scope="col"></th></tr></thead>
        <tbody><tr><th scope="row">Take-home pay</th><td>${input('fields.budgetIncomePerson1', f.budgetIncomePerson1, { kind: 'money', placeholder: '$0', cls: 'num', label: `Take-home pay, ${names[0]}` })}</td><td>${input('fields.budgetIncomePerson2', f.budgetIncomePerson2, { kind: 'money', placeholder: '$0', cls: 'num', label: `Take-home pay, ${names[1]}` })}</td><td></td></tr></tbody>
        ${group('fixed', 'Fixed', b.fixed1, b.fixed2)}${group('flexible', 'Flexible', b.flexible1, b.flexible2)}</table></div>`, { note: 'Leave out the mortgage, taxes, insurance and HOA. Your housing payment is added for you.' })}
      <div class="sticky">${panel('Where it goes', splitBar([
        { label: 'Housing', value: loan.pitia, slot: 1 }, { label: 'Fixed', value: b.fixedExpenses, slot: 2 }, { label: 'Flexible', value: b.flexibleExpenses, slot: 3 }, { label: 'Left over', value: b.monthlyAvailableForSavings, slot: 5 }
      ], 'Monthly budget') + ledger([
        ['Take-home pay', money(b.budgetIncome), '', b.budgetIncome > 0 ? `Housing takes ${percent(loan.pitia / b.budgetIncome * 100, 0)} of it` : ''],
        ['Left over', money(b.monthlyAvailableForSavings), `total ${b.monthlyAvailableForSavings < 0 ? 'danger' : ''}`]
      ]))}</div></div>`;
  }

  /* ---------- projects ---------- */

  function viewProjects() {
    const t = plan.projects;
    const options = [['planned', 'Planned'], ['ordered', 'Ordered'], ['done', 'Done'], ['idea', 'Idea']];
    const row = (p) => `<tr data-key="${esc(p.id)}" class="${p.status}"><td>${input(`projects.${p.id}.name`, p.name, { label: 'Project or purchase', placeholder: 'What is it?' })}</td>
      <td>${input(`projects.${p.id}.area`, p.area, { label: `Room, ${p.name}`, placeholder: 'Room' })}</td>
      <td>${select(`projects.${p.id}.status`, p.status, options, { label: `Status, ${p.name}` })}</td>
      <td>${select(`projects.${p.id}.month`, p.month, monthOptions(p.month, 'No month'), { label: `Month paid, ${p.name}` })}</td>
      <td>${input(`projects.${p.id}.cost`, p.cost, { kind: 'money', placeholder: '$0', cls: 'num', label: `Estimate, ${p.name}` })}</td>
      <td>${input(`projects.${p.id}.paid`, p.paid, { kind: 'money', placeholder: '–', cls: 'num', label: `Actual price, ${p.name}` })}</td>
      <td>${input(`projects.${p.id}.reimbursed`, p.reimbursed, { kind: 'money', placeholder: '–', cls: 'num', label: `Paid back to you, ${p.name}` })}</td>
      <td class="center"><input type="checkbox" data-bind="projects.${esc(p.id)}.improvement"${p.improvement ? ' checked' : ''} aria-label="Permanent improvement, ${esc(p.name)}"></td><td>${remove('projects', p, p.name)}</td></tr>`;
    return `<div class="title-row"><h1>Projects and purchases</h1>${button('add-project', 'Add project', { cls: 'primary' })}</div>
      ${panel('', facts([
        ['Still to spend', money(t.toSpend), 'planned and ordered'], ['Spent', money(t.spent), 'marked done'],
        ['Ideas', money(t.ideas), 'not in the cash plan'], ['Added to cost basis', money(t.improvements), 'finished improvements']
      ]))}
      ${panel('', state.projects.length ? `<div class="table-wrap"><table class="projects"><thead><tr><th scope="col">Project or purchase</th><th scope="col">Room</th><th scope="col">Status</th><th scope="col">Month</th><th scope="col" class="num">Estimate</th><th scope="col" class="num">Actual</th><th scope="col" class="num">Paid back</th><th scope="col" class="center">Improvement</th><th scope="col"></th></tr></thead><tbody>${state.projects.map(row).join('')}</tbody></table></div>
        <div class="actions">${button('sort-projects', 'Sort by month')}</div>` : '<p class="empty">List furniture, blinds, appliances and renovations. Anything with a month comes out of your cash plan.</p>', {
        note: 'Anything planned, ordered or done with a month counts in the cash plan. If its month passes before it is done, it moves to the current month. Tick Improvement for permanent work such as flooring or landscaping, and keep those receipts: it can lower the tax when you sell.' })}`;
  }

  /* ---------- upkeep ---------- */

  let orders = {};
  /** Sorts a list, but holds the order still while you are editing inside it. */
  function steady(name, items, keyOf) {
    const editing = document.activeElement?.closest?.(`[data-list="${name}"]`) && document.activeElement.type !== 'checkbox';
    const sorted = [...items].sort((a, b) => ((keyOf(a) || '9999') < (keyOf(b) || '9999') ? -1 : (keyOf(a) || '9999') > (keyOf(b) || '9999') ? 1 : 0));
    if (editing && orders[name]) {
      const position = (item) => { const i = orders[name].indexOf(item.id); return i < 0 ? 1e9 : i; };
      sorted.sort((a, b) => position(a) - position(b));
    }
    orders[name] = sorted.map((item) => item.id);
    return sorted;
  }
  const dueCell = (due) => (due ? `<span class="${due < plan.today && state.home ? 'late' : ''}">${dateLabel(due)}<small>${relativeDay(due).replace(' late', state.home ? ' late' : ' ago')}</small></span>` : '<span class="muted">Needs a closing date</span>');

  function viewUpkeep() {
    const { closing } = plan;
    const upkeep = steady('upkeep', state.upkeep, (item) => M.upkeepDue(item, closing));
    return `<div class="title-row"><h1>Upkeep and warranty</h1>${closing.date ? button('calendar', 'Download calendar reminders', { cls: 'button' }) : ''}</div>
      ${panel('Upkeep', `<div class="table-wrap"><table class="upkeep" data-list="upkeep"><thead><tr><th scope="col">Job</th><th scope="col" class="num">Every (months)</th><th scope="col">Last done</th><th scope="col">Next due</th><th scope="col"></th><th scope="col"></th></tr></thead><tbody>${upkeep.map((u) => `<tr data-key="${esc(u.id)}"><td>${input(`upkeep.${u.id}.text`, u.text, { label: 'Job', placeholder: 'What needs doing?' })}</td>
        <td>${input(`upkeep.${u.id}.every`, u.every, { kind: 'integer', cls: 'num short', label: `Months between, ${u.text}` })}</td><td>${input(`upkeep.${u.id}.last`, u.last, { kind: 'date', label: `Last done, ${u.text}` })}</td><td>${dueCell(M.upkeepDue(u, closing))}</td>
        <td>${button('upkeep-today', 'Done today', { id: u.id, aria: `Done today: ${u.text}` })}</td><td>${remove('upkeep', u, u.text)}</td></tr>`).join('')}</tbody></table></div><div class="actions">${button('add-upkeep', 'Add job')}</div>`, { note: 'Starting suggestions for a new build. Your appliance and HVAC manuals have the exact intervals.' })}
      <div class="columns">${panel('Warranties', `<div class="table-wrap"><table class="small"><thead><tr><th scope="col">Covers</th><th scope="col">Ends</th><th scope="col"></th></tr></thead><tbody>${state.warranties.map((w) => `<tr data-key="${esc(w.id)}"><td>${input(`warranties.${w.id}.what`, w.what, { label: 'What it covers', placeholder: 'Appliance or system' })}</td>
        <td>${input(`warranties.${w.id}.ends`, M.warrantyEnds(w, closing), { kind: 'date', label: `Warranty ends, ${w.what}` })}</td><td>${remove('warranties', w, w.what)}</td></tr>`).join('')}</tbody></table></div><div class="actions">${button('add-warranty', 'Add warranty')}</div>`, { note: 'The builder terms here (1, 2 and 10 years from closing) are common ones. Check them against your warranty.' })}
      ${panel('Items for the builder', `${state.issues.length ? `<div class="table-wrap"><table class="small"><thead><tr><th scope="col">Problem</th><th scope="col">Room</th><th scope="col">Reported</th><th scope="col">Status</th><th scope="col"></th></tr></thead><tbody>${state.issues.map((i) => `<tr data-key="${esc(i.id)}" class="${i.status}"><td>${input(`issues.${i.id}.text`, i.text, { label: 'Problem', placeholder: 'What is wrong?' })}</td><td>${input(`issues.${i.id}.area`, i.area, { label: `Room, ${i.text}`, placeholder: 'Room' })}</td>
        <td>${input(`issues.${i.id}.reported`, i.reported, { kind: 'date', label: `Date reported, ${i.text}` })}</td><td>${select(`issues.${i.id}.status`, i.status, M.ISSUE_STATUSES.map((s) => [s, STATUS_LABELS[s]]), { label: `Status, ${i.text}` })}</td><td>${remove('issues', i, i.text)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">Log walk-through and warranty problems here so nothing is missed before coverage ends.</p>'}<div class="actions">${button('add-issue', 'Add problem')}</div>`)}</div>`;
  }

  /* ---------- to-do ---------- */

  function viewTodo() {
    const done = state.tasks.filter((t) => t.done).length;
    const groups = M.TASK_GROUPS.map((name) => {
      const all = state.tasks.filter((t) => t.group === name);
      const items = steady(`todo-${name}`, all, (t) => M.taskDue(t, plan.closing)).filter((t) => !(ui.hideDone && t.done));
      return panel(name, `${items.length ? `<ul class="tasks" data-list="todo-${esc(name)}">${items.map((t) => {
        const due = M.taskDue(t, plan.closing);
        const late = due && !t.done && due < plan.today;
        return `<li data-key="${esc(t.id)}" class="${t.done ? 'done' : ''}${late ? ' overdue' : ''}"><input type="checkbox" data-bind="tasks.${esc(t.id)}.done"${t.done ? ' checked' : ''} aria-label="Done: ${esc(t.text)}">
          <div>${wrapping(`tasks.${t.id}.text`, t.text, { label: 'To-do', placeholder: 'What needs doing?' })}${wrapping(`tasks.${t.id}.note`, t.note, { label: `Note for ${t.text}`, placeholder: 'Add a note', cls: 'subtle' })}</div>
          <div class="when">${input(`tasks.${t.id}.due`, due, { kind: 'date', label: `Due date, ${t.text}` })}${late ? `<small class="late">${relativeDay(due)}</small>` : ''}</div>${remove('tasks', t, t.text)}</li>`;
      }).join('')}</ul>` : `<p class="empty">${all.length ? 'All done.' : 'Nothing here yet.'}</p>`}<div class="actions">${button('add-task', 'Add to-do', { id: name })}</div>`, { action: `<span class="muted">${all.filter((t) => t.done).length} of ${all.length} done</span>` });
    });
    if (state.home) groups.push(...groups.splice(0, 2));
    return `<div class="title-row"><h1>To-do</h1><label class="check"><input type="checkbox" data-act-change="hide-done"${ui.hideDone ? ' checked' : ''}> Hide finished (${done})</label></div>
      <p class="note">${plan.closing.date ? 'Suggested dates follow your closing date until you change them.' : 'Add a closing date on the <a href="#purchase">Purchase</a> tab and these get suggested dates.'}</p>${groups.join('')}`;
  }

  const VIEWS = { overview: viewOverview, purchase: viewPurchase, cash: viewCash, loan: viewLoan, budget: viewBudget, projects: viewProjects, upkeep: viewUpkeep, todo: viewTodo };

  /* ---------- updating the page without losing focus or half-typed values ---------- */

  function morph(from, to) {
    const keyed = [...to.children].some((c) => c.dataset?.key);
    if (keyed) {
      const existing = new Map([...from.children].filter((c) => c.dataset?.key).map((c) => [c.dataset.key, c]));
      const wanted = new Set([...to.children].map((c) => c.dataset?.key).filter(Boolean));
      existing.forEach((node, key) => { if (!wanted.has(key)) node.remove(); });
      [...to.children].forEach((node, i) => {
        const match = existing.get(node.dataset?.key);
        const current = from.children[i];
        if (match && match !== current) from.insertBefore(match, current || null);
        else if (!match && node.dataset?.key) from.insertBefore(node.cloneNode(true), current || null);
      });
    }
    const a = [...from.childNodes], b = [...to.childNodes];
    b.forEach((next, i) => {
      const current = a[i];
      if (!current) { from.appendChild(next.cloneNode(true)); return; }
      if (current.nodeType !== next.nodeType || current.nodeName !== next.nodeName || current.id !== next.id) { current.replaceWith(next.cloneNode(true)); return; }
      if (next.nodeType !== 1) { if (current.nodeValue !== next.nodeValue) current.nodeValue = next.nodeValue; return; }
      [...current.attributes].forEach(({ name }) => { if (!next.hasAttribute(name) && !(name === 'open' && current.nodeName === 'DETAILS')) current.removeAttribute(name); });
      [...next.attributes].forEach(({ name, value }) => { if (current.getAttribute(name) !== value) current.setAttribute(name, value); });
      if (current.nodeName === 'INPUT') {
        if (current.type === 'checkbox') current.checked = next.hasAttribute('checked');
        else if (current !== document.activeElement) { const v = next.getAttribute('value') ?? ''; if (current.value !== v) current.value = v; }
        return;
      }
      if (current.nodeName === 'TEXTAREA') {
        if (current !== document.activeElement && current.value !== next.value) current.value = next.value;
        return;
      }
      morph(current, next);
      if (current.nodeName === 'SELECT') { const chosen = next.querySelector('option[selected]'); current.value = chosen ? chosen.value : ''; }
    });
    a.slice(b.length).forEach((extra) => extra.remove());
  }

  function render() {
    plan = M.buildPlan(state);
    const view = $('view');
    chartWidth = Math.min(1160, view.clientWidth || 800) - (window.innerWidth < 700 ? 34 : 50);
    const order = state.home ? OWNING_ORDER : BUYING_ORDER;
    const nav = document.createElement('nav');
    nav.innerHTML = order.map((key) => `<a href="#${key}"${key === tab ? ' aria-current="page"' : ''}>${TABS[key]}</a>`).join('');
    const next = document.createElement('main');
    next.innerHTML = VIEWS[tab]();
    const focused = document.activeElement;
    morphing = true;
    morph($('tabs'), nav);
    morph(view, next);
    if (focused && focused !== document.activeElement && focused.isConnected && focused !== document.body) focused.focus({ preventScroll: true });
    morphing = false;
    view.querySelectorAll('textarea').forEach((el) => { el.style.height = 'auto'; el.style.height = `${el.scrollHeight + 2}px`; });
    document.title = `${TABS[tab]} · ${state.fields.homeName || 'Home Planner'}`;
    $('saved').textContent = saveFailed ? 'Not saved. Export a file to keep your changes.' : plan.active ? 'Saved in this browser' : '';
    $('saved').classList.toggle('late', saveFailed);
  }

  /** Waits for the current event to finish, so pressing Tab has already moved focus before the page updates. */
  let timer = 0;
  function schedule() {
    if (!timer) timer = setTimeout(() => { timer = 0; render(); }, 0);
  }

  /* ---------- saving ---------- */

  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state));
      localStorage.setItem(UI_KEY, JSON.stringify(ui));
      saveFailed = false;
    } catch (err) { saveFailed = true; }
  }
  const changed = () => { save(); schedule(); };
  function load() {
    try {
      const saved = localStorage.getItem(STORE_KEY);
      if (saved) state = M.normalizeState(JSON.parse(saved));
      ui = { ...ui, ...JSON.parse(localStorage.getItem(UI_KEY) || '{}') };
    } catch (err) { state = M.emptyState(); }
  }

  let toastTimer = 0;
  function toast(message, undoTo) {
    const box = $('toast');
    box.innerHTML = `<span>${esc(message)}</span>${undoTo ? '<button type="button" id="undo">Undo</button>' : ''}`;
    box.hidden = false;
    if (undoTo) $('undo').onclick = () => { state = JSON.parse(undoTo); box.hidden = true; changed(); };
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { box.hidden = true; }, undoTo ? 12000 : 5000);
  }
  /** Makes a change that can be taken back. */
  function undoable(message, change) {
    const before = JSON.stringify(state);
    change();
    changed();
    toast(message, before);
  }

  function download(name, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function exportFile() {
    const now = new Date();
    const time = [now.getHours(), now.getMinutes(), now.getSeconds()].map((n) => String(n).padStart(2, '0')).join('');
    const name = `home-buying-planner-state-${M.localToday(now)}-${time}.json`;
    download(name, JSON.stringify(M.exportState(state, plan.today, now), null, 2), 'application/json');
    toast(`Exported ${name}`);
  }
  async function importFile(file) {
    if (!file) return;
    try {
      const next = M.normalizeState(JSON.parse(await file.text()));
      undoable(`Imported ${file.name}`, () => { state = next; ui.side = ''; orders = {}; });
    } catch (err) {
      toast(err instanceof SyntaxError ? 'That file is not valid JSON. Choose a file exported from this planner.' : err.message);
    }
  }

  /* ---------- record closing ---------- */

  function openClosing() {
    const { loan, closing } = plan;
    const h = state.home || {};
    const cents = (n) => M.formatInput(Math.round(n * 100) / 100, 'money');
    const row = (name, label, value, kind, help = '') => `<div class="field"><label for="c-${name}">${label}</label><input id="c-${name}" name="${name}" type="${kind === 'date' ? 'date' : 'text'}" data-kind="${kind}"${kind === 'date' ? '' : ' inputmode="decimal"'} value="${esc(value)}" required autocomplete="off">${help ? `<p class="help">${help}</p>` : ''}</div>`;
    const dialog = $('closing-dialog');
    dialog.innerHTML = `<form method="dialog"><h2>${state.home ? 'Edit closing figures' : 'Record closing'}</h2>
      <p>Copy these from your Closing Disclosure. They replace the estimates everywhere, and the planner switches to its after-closing layout.</p>
      <div class="fields">${[
        row('closedOn', 'Closing date', h.closedOn || closing.date || plan.today, 'date'),
        row('firstPayment', 'First payment due', loan.firstPayment, 'date'),
        row('price', 'Sale price', cents(loan.price), 'money'), row('loan', 'Loan amount', cents(loan.loan), 'money'),
        row('rate', 'Interest rate', M.formatInput(loan.rate, 'percent'), 'percent'), row('termYears', 'Term in years', loan.termMonths / 12, 'number'),
        row('cashPaid', 'Cash you brought to closing', cents(loan.cashToClose), 'money', 'The final wire, without earlier deposits.'),
        row('tax', 'Property tax per month', cents(loan.tax), 'money'), row('insurance', 'Insurance per month', cents(loan.insurance), 'money'),
        row('pmi', 'PMI per month', cents(loan.pmi), 'money'), row('hoa', 'HOA per month', cents(loan.hoa), 'money')
      ].join('')}</div><p class="error" role="alert"></p>
      <div class="actions"><button type="submit" class="primary" value="save">${state.home ? 'Save figures' : 'Record closing'}</button><button type="button" class="button" data-close>Cancel</button>
      ${state.home ? '<button type="button" class="quiet push" data-reopen>Go back to planning</button>' : ''}</div></form>`;
    const form = dialog.querySelector('form');
    dialog.querySelector('[data-close]').onclick = () => dialog.close();
    const reopen = dialog.querySelector('[data-reopen]');
    if (reopen) reopen.onclick = () => { dialog.close(); undoable('Closing figures removed', () => { state.home = null; ui.side = ''; }); };
    form.onsubmit = (event) => {
      event.preventDefault();
      const values = Object.fromEntries(new FormData(form));
      const bad = [...form.elements].find((el) => el.name && el.dataset.kind !== 'date' && !(M.parseNumber(el.value) >= 0));
      const zero = ['price', 'loan', 'termYears'].map((n) => form.elements[n]).find((el) => !(M.parseNumber(el.value) > 0));
      const problem = bad || zero || (values.firstPayment <= values.closedOn ? form.elements.firstPayment : null);
      if (problem) {
        form.querySelector('.error').textContent = problem.name === 'firstPayment' ? 'The first payment must come after the closing date.' : `Check "${problem.labels[0].textContent}". It needs a number${problem === zero ? ' above zero' : ''}.`;
        problem.focus();
        return;
      }
      const first = !state.home;
      dialog.close();
      undoable(first ? 'Closing recorded. Welcome home!' : 'Closing figures saved', () => {
        state.home = values;
        if (!first) return;
        state.tasks.forEach((task) => { if (/closing figures in this planner/i.test(task.text)) task.done = true; });
        ui.side = '';
        tab = 'overview';
        history.replaceState(null, '', '#overview');
        window.scrollTo(0, 0);
      });
    };
    dialog.showModal();
  }

  /* ---------- actions ---------- */

  function focusNew(path) { render(); document.querySelector(`[data-bind="${path}"]`)?.focus(); }
  const ACTIONS = {
    import: () => $('import-file').click(),
    export: exportFile,
    closing: openClosing,
    side: (id) => { ui.side = id; changed(); },
    past: () => { ui.showPast = !ui.showPast; changed(); },
    remove: (id) => {
      const [list, itemId] = id.split('.');
      const item = state[list].find((entry) => entry.id === itemId);
      const name = item.name || item.text || item.what || item.label || 'Empty row';
      undoable(`Removed "${name}"`, () => { state[list] = state[list].filter((entry) => entry.id !== itemId); });
    },
    'add-expense': (group) => { const id = M.newId('x'); state.expenses.push({ id, group, label: '', p1: '', p2: '' }); save(); focusNew(`expenses.${id}.label`); },
    'add-project': () => { const id = M.newId('p'); state.projects.push({ id, name: '', area: '', status: 'planned', month: '', cost: '', paid: '', reimbursed: '', improvement: false }); save(); focusNew(`projects.${id}.name`); },
    'sort-projects': () => { state.projects.sort((a, b) => ((a.month || '9999') < (b.month || '9999') ? -1 : (a.month || '9999') > (b.month || '9999') ? 1 : 0)); changed(); },
    'add-task': (group) => { const id = M.newId('t'); state.tasks.push({ id, group, text: '', offset: null, due: '', done: false, note: '' }); save(); focusNew(`tasks.${id}.text`); },
    'add-upkeep': () => { const id = M.newId('u'); state.upkeep.push({ id, text: '', every: '12', month: null, last: '' }); save(); focusNew(`upkeep.${id}.text`); },
    'add-warranty': () => { const id = M.newId('w'); state.warranties.push({ id, what: '', months: null, ends: '' }); save(); focusNew(`warranties.${id}.what`); },
    'add-issue': () => { const id = M.newId('i'); state.issues.push({ id, text: '', area: '', reported: plan.today, status: 'open' }); save(); focusNew(`issues.${id}.text`); },
    'upkeep-today': (id) => { const item = state.upkeep.find((u) => u.id === id); undoable(`Marked done: ${item.text}`, () => { item.last = plan.today; }); },
    'finish-upkeep': (id) => ACTIONS['upkeep-today'](id),
    'finish-task': (id) => { const item = state.tasks.find((t) => t.id === id); undoable(`Marked done: ${item.text}`, () => { item.done = true; }); },
    'hide-done': () => { ui.hideDone = !ui.hideDone; changed(); },
    calendar: () => { download('home-upkeep.ics', M.buildCalendar(state, plan.closing), 'text/calendar'); toast('Open the downloaded file to add the reminders to your calendar.'); },
    theme: () => {
      const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = theme;
      try { localStorage.setItem(THEME_KEY, theme); } catch (err) { /* the theme just will not be remembered */ }
      labelTheme();
    },
    clear: () => {
      if (!confirm('Clear everything in this browser? Export a file first if you want to keep it.')) return;
      undoable('Cleared', () => { state = M.emptyState(); ui = { side: '', showPast: false, hideDone: false }; orders = {}; });
    }
  };
  function labelTheme() { $('theme').textContent = document.documentElement.dataset.theme === 'dark' ? 'Light mode' : 'Dark mode'; }

  /* ---------- events ---------- */

  document.addEventListener('click', (event) => {
    const el = event.target.closest('[data-act]');
    if (el) ACTIONS[el.dataset.act](el.dataset.id || '');
  });
  document.addEventListener('input', (event) => {
    const el = event.target;
    if (!el.dataset?.bind) return;
    setPath(el.dataset.bind, el.type === 'checkbox' ? el.checked : el.value);
    changed();
  });
  document.addEventListener('change', (event) => {
    const act = event.target.dataset?.actChange;
    if (act) ACTIONS[act](event.target.dataset.id || '');
  });
  const NUMERIC = ['money', 'percent', 'integer'];
  document.addEventListener('focusin', (event) => {
    const el = event.target;
    if (morphing || !NUMERIC.includes(el.dataset?.kind) || M.isBlank(el.value)) return;
    const n = M.parseNumber(el.value);
    if (Number.isFinite(n)) { el.value = String(n); el.select(); }
  });
  document.addEventListener('focusout', (event) => {
    const el = event.target;
    if (morphing || !el.dataset?.kind) return;
    if (el.dataset.bind) schedule();
    else if (NUMERIC.includes(el.dataset.kind)) el.value = M.formatInput(el.value, el.dataset.kind);
  });

  document.addEventListener('pointermove', (event) => {
    const holder = event.target.closest?.('.chart');
    document.querySelectorAll('.chart').forEach((c) => { if (c !== holder && c.dataset.index !== undefined && !c.contains(document.activeElement)) hoverChart(c, null); });
    if (!holder) return;
    const px = event.clientX - holder.getBoundingClientRect().left;
    const { xs } = charts[holder.dataset.chart];
    hoverChart(holder, xs.reduce((best, x, i) => (Math.abs(x - px) < Math.abs(xs[best] - px) ? i : best), 0));
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.target.nodeName === 'TEXTAREA') { event.preventDefault(); event.target.blur(); return; }
    const holder = event.target.closest?.('.chart');
    if (!holder || !['ArrowLeft', 'ArrowRight', 'Escape'].includes(event.key)) return;
    event.preventDefault();
    if (event.key === 'Escape') hoverChart(holder, null);
    else hoverChart(holder, Number(holder.dataset.index ?? -1) + (event.key === 'ArrowRight' ? 1 : -1));
  });

  $('import-file').addEventListener('change', (event) => { importFile(event.target.files[0]); event.target.value = ''; });
  function route() {
    const key = location.hash.slice(1);
    const next = TABS[key] ? key : 'overview';
    const moved = next !== tab;
    tab = next;
    render();
    if (moved) window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', route);
  window.addEventListener('resize', schedule);
  // Another tab saved newer data, or the day changed while this tab was in the background.
  window.addEventListener('storage', (event) => { if (event.key === STORE_KEY) { load(); schedule(); } });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) schedule(); });

  load();
  labelTheme();
  route();
})();
