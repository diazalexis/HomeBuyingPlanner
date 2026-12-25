/*
 * Home Planner: all calculations and data shapes, with no page code.
 * Loaded by index.html as a plain script (window.HomeModel) and by the tests as a Node module.
 *
 * Months are 'YYYY-MM' strings and dates are 'YYYY-MM-DD' strings, so nothing shifts with time zones.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HomeModel = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const VERSION = 6;
  const ASSUMPTIONS = {
    assessmentRatioPct: 35,
    propertyTaxRatePct: 3.66,
    defaultPmiAnnualPct: 0.115,
    loanTermMonths: 360
  };

  // Every single-value input, and how it is read and shown.
  const FIELD_KINDS = {
    homeName: 'text',
    base: 'money', lot: 'money', structural: 'money', design: 'money',
    down: 'percent', lockRate: 'percent', flexCash: 'money', buydown: 'money',
    closingCostCredit: 'money', closingCosts: 'money', depositsPaid: 'money',
    cash: 'money', monthlySave: 'money', preCloseSave: 'money',
    monthsToClose: 'integer', closingDate: 'date', runwayStartMonth: 'month', monthsAfter: 'integer',
    taxOverride: 'money', assessmentRatio: 'percent', propertyTaxRate: 'percent',
    pmiRate: 'percent', insurance: 'money', hoa: 'money',
    person1Name: 'text', person2Name: 'text',
    budgetIncomePerson1: 'money', budgetIncomePerson2: 'money',
    homeValue: 'money', statementBalance: 'money', statementMonth: 'month',
    extraMonthly: 'money', lumpAmount: 'money', lumpMonth: 'month',
    refiRate: 'percent', refiYears: 'integer', refiCosts: 'money',
    actualAnnualTax: 'money', actualAnnualInsurance: 'money'
  };

  // [name used in files up to version 5, label, group]
  const EXPENSES = [
    ['AutoPayment', 'Auto payment', 'fixed'],
    ['Garbage', 'Garbage', 'fixed'],
    ['Water', 'Water', 'fixed'],
    ['Sewer', 'Sewer', 'fixed'],
    ['GasElectric', 'Gas & electric', 'fixed'],
    ['InternetCable', 'Internet & cable', 'fixed'],
    ['Phone', 'Phone', 'fixed'],
    ['FixedMisc', 'Misc', 'fixed'],
    ['Groceries', 'Groceries', 'flexible'],
    ['RestaurantsBars', 'Restaurants & bars', 'flexible'],
    ['Entertainment', 'Entertainment & recreation', 'flexible'],
    ['Personal', 'Personal', 'flexible'],
    ['Pets', 'Pets', 'flexible'],
    ['Shopping', 'Shopping', 'flexible'],
    ['FlexibleMisc', 'Misc', 'flexible']
  ];

  const TASK_GROUPS = ['Before closing', 'Closing week', 'First two months', 'First year', 'Later'];

  // [group, days from closing (null = no date), text]
  const DEFAULT_TASKS = [
    ['Before closing', -45, 'Compare homeowners insurance quotes'],
    ['Before closing', -16, 'Choose insurance and send the declaration page to the lender'],
    ['Before closing', -14, 'Hold off on new credit, financing and job changes until the loan funds'],
    ['Before closing', -10, 'Schedule power, gas, water and internet to start on closing day'],
    ['Before closing', -9, 'Builder orientation: test everything and list what needs fixing'],
    ['Closing week', -3, 'Check the Closing Disclosure against this plan'],
    ['Closing week', -2, 'Final walk-through: confirm the listed items were fixed'],
    ['Closing week', -2, 'Confirm wire instructions by calling a number you already had'],
    ['Closing week', -2, 'Send closing funds and sign'],
    ['Closing week', 0, 'Pick up keys and save the signed closing package'],
    ['First two months', 1, 'Record the final closing figures in this planner'],
    ['First two months', 1, 'Confirm every utility is in your name'],
    ['First two months', 1, 'Register for the builder warranty portal'],
    ['First two months', 2, 'Reset garage and door codes'],
    ['First two months', 3, 'Get the mailbox key and file a change of address'],
    ['First two months', 7, 'Photograph every room and appliance for insurance'],
    ['First two months', 14, 'Update your address: employers, banks, license, vehicles, voter record'],
    ['First two months', 21, 'Set up mortgage autopay and confirm the first payment date'],
    ['First two months', 30, 'Builder 30-day check-in: submit your list'],
    ['First two months', 45, 'Check primary-residence property tax status with the county'],
    ['First two months', 60, 'Record a homestead declaration if your state offers one'],
    ['First year', 90, 'Watch for a letter moving your loan to a new servicer'],
    ['First year', 180, 'Compare escrow with the actual tax and insurance bills'],
    ['First year', 320, 'Walk the whole house and report defects before the first-year warranty ends'],
    ['First year', 330, 'Compare insurance quotes before renewal'],
    ['Later', null, 'Keep the Closing Disclosure and yearly Form 1098 with your tax records']
  ];

  // `month` marks a seasonal job: it is first due on the 1st of that month.
  const DEFAULT_UPKEEP = [
    { text: 'Test smoke and carbon monoxide alarms', every: 1 },
    { text: 'Replace the HVAC filter', every: 3 },
    { text: 'Clean the range hood and dishwasher filters', every: 3 },
    { text: 'Replace the refrigerator water filter', every: 6 },
    { text: 'Check gutters, grading and drainage around the foundation', every: 6 },
    { text: 'Test and lubricate garage doors', every: 6 },
    { text: 'Flush or descale the water heater', every: 12 },
    { text: 'Clean the dryer vent all the way to the outside', every: 12 },
    { text: 'Inspect exterior caulk, paint and bathroom grout', every: 12 },
    { text: 'Service the air conditioning before summer', every: 12, month: 4 },
    { text: 'Service the furnace before winter', every: 12, month: 9 },
    { text: 'Shut off and drain irrigation and hose bibs', every: 12, month: 10 }
  ];

  const DEFAULT_WARRANTIES = [
    { what: 'Workmanship and materials', months: 12 },
    { what: 'Plumbing, electrical and HVAC systems', months: 24 },
    { what: 'Structural', months: 120 }
  ];

  /* ---------- numbers ---------- */

  function parseNumber(value) {
    const cleaned = String(value ?? '').replace(/[^0-9.\-]/g, '');
    return cleaned === '' ? NaN : Number(cleaned);
  }
  const isBlank = (value) => String(value ?? '').trim() === '';
  const numberOr = (value, fallback) => {
    const n = parseNumber(value);
    return Number.isFinite(n) ? n : fallback;
  };
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

  function pmt(principal, annualRatePct, months = ASSUMPTIONS.loanTermMonths) {
    const r = annualRatePct / 100 / 12;
    if (!Number.isFinite(principal) || !Number.isFinite(annualRatePct) || principal <= 0) return NaN;
    if (r === 0) return principal / months;
    return principal * r / (1 - Math.pow(1 + r, -months));
  }

  /* ---------- months and dates ---------- */

  const pad = (n) => String(n).padStart(2, '0');
  const isMonth = (value) => /^\d{4}-(0[1-9]|1[0-2])$/.test(value || '');
  function isDate(value) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '');
    if (!m) return false;
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
  }
  const monthIndex = (month) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
  const monthFromIndex = (index) => `${String(Math.floor(index / 12)).padStart(4, '0')}-${pad((index % 12) + 1)}`;
  const addMonths = (month, count) => monthFromIndex(monthIndex(month) + count);
  const monthsBetween = (from, to) => monthIndex(to) - monthIndex(from);

  const toDate = (iso) => new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)));
  const fromDate = (date) => date.toISOString().slice(0, 10);
  function addDays(iso, days) {
    const date = toDate(iso);
    date.setUTCDate(date.getUTCDate() + days);
    return fromDate(date);
  }
  function addMonthsToDate(iso, count) {
    const month = addMonths(iso.slice(0, 7), count);
    const lastDay = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate();
    return `${month}-${pad(Math.min(Number(iso.slice(8, 10)), lastDay))}`;
  }
  const daysBetween = (from, to) => Math.round((toDate(to) - toDate(from)) / 86400000);
  function localToday(now = new Date()) {
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  }
  function monthLabel(month, style = 'long') {
    return new Intl.DateTimeFormat(undefined, { month: style, year: 'numeric', timeZone: 'UTC' }).format(toDate(`${month}-01`));
  }

  /* ---------- state ---------- */

  let idCounter = 0;
  function newId(prefix) {
    idCounter += 1;
    return `${prefix}${Date.now().toString(36)}${idCounter.toString(36)}`;
  }

  function emptyState() {
    const fields = {};
    Object.keys(FIELD_KINDS).forEach((key) => { fields[key] = ''; });
    return {
      version: VERSION,
      fields,
      expenses: EXPENSES.map(([key, label, group]) => ({ id: `x${key}`, group, label, p1: '', p2: '' })),
      actuals: { endingBalances: {}, costs: {}, events: {} },
      home: null,
      projects: [],
      tasks: DEFAULT_TASKS.map(([group, offset, text], i) => ({ id: `t${i + 1}`, group, offset, text, due: '', done: false, note: '' })),
      upkeep: DEFAULT_UPKEEP.map((item, i) => ({ id: `u${i + 1}`, text: item.text, every: String(item.every), month: item.month || null, last: '' })),
      warranties: DEFAULT_WARRANTIES.map((item, i) => ({ id: `w${i + 1}`, what: item.what, months: item.months, ends: '' })),
      issues: []
    };
  }

  const str = (value) => (value === null || value === undefined || typeof value === 'object' ? '' : String(value));
  const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  const cleanMap = (source, skip) => {
    const out = {};
    if (isObject(source)) {
      Object.entries(source).forEach(([key, value]) => {
        if (key !== skip && /^[\w-]+$/.test(key) && !isBlank(str(value))) out[key] = str(value);
      });
    }
    return out;
  };

  function cleanList(source, prefix, shape) {
    if (!Array.isArray(source)) return null;
    const seen = new Set();
    return source.filter(isObject).map((item) => {
      let id = str(item.id);
      if (!/^[\w-]+$/.test(id) || seen.has(id)) id = newId(prefix);
      seen.add(id);
      return { id, ...shape(item) };
    });
  }

  const oneOf = (value, options) => (options.includes(value) ? value : options[0]);
  const PROJECT_STATUSES = ['planned', 'ordered', 'done', 'idea'];
  const ISSUE_STATUSES = ['open', 'scheduled', 'fixed'];
  const HOME_KEYS = ['closedOn', 'price', 'loan', 'rate', 'termYears', 'cashPaid', 'firstPayment', 'tax', 'insurance', 'pmi', 'hoa'];

  /** Turns any file this planner has ever exported (versions 1 to 6) into a complete current state. */
  function normalizeState(data) {
    if (!isObject(data)) throw new Error('This file does not contain planner data.');
    const state = emptyState();
    const source = isObject(data.fields) ? data.fields : data;
    const known = Object.keys(FIELD_KINDS).some((key) => key in source);
    if (!known) throw new Error('This file does not contain planner data.');

    Object.keys(FIELD_KINDS).forEach((key) => { state.fields[key] = str(source[key]).trim(); });
    if (!isMonth(state.fields.runwayStartMonth)) {
      const joined = `${str(source.runwayStartYear)}-${str(source.runwayStartMonth)}`;
      state.fields.runwayStartMonth = isMonth(joined) ? joined : '';
    }
    ['statementMonth', 'lumpMonth'].forEach((key) => { if (!isMonth(state.fields[key])) state.fields[key] = ''; });
    if (!isDate(state.fields.closingDate)) state.fields.closingDate = '';

    // Early files itemized closing costs, or only kept the calculated total.
    if (isBlank(state.fields.closingCosts) && isObject(data.closingCostBreakdown)) {
      const total = Object.values(data.closingCostBreakdown).map(parseNumber).filter(Number.isFinite).reduce((a, b) => a + b, 0);
      if (total > 0) state.fields.closingCosts = String(total);
    }
    if (isBlank(state.fields.closingCosts) && Number.isFinite(data.outputs?.core?.closingCosts)) {
      state.fields.closingCosts = String(data.outputs.core.closingCosts);
    }

    const expenses = cleanList(data.expenses, 'x', (item) => ({
      group: oneOf(item.group, ['fixed', 'flexible']), label: str(item.label), p1: str(item.p1), p2: str(item.p2)
    }));
    if (expenses) state.expenses = expenses;
    else {
      state.expenses = EXPENSES.map(([key, label, group]) => ({
        id: `x${key}`, group, label, p1: str(source[`expense${key}Person1`]), p2: str(source[`expense${key}Person2`])
      }));
    }

    const actuals = isObject(data.runway?.actuals) ? data.runway.actuals : (isObject(data.actuals) ? data.actuals : {});
    state.actuals = {
      endingBalances: cleanMap(actuals.endingBalances, 'reservation'),
      costs: cleanMap(actuals.costs, 'start'),
      events: cleanMap(actuals.events)
    };

    if (isObject(data.home) && isDate(data.home.closedOn)) {
      state.home = {};
      HOME_KEYS.forEach((key) => { state.home[key] = str(data.home[key]); });
    }
    state.projects = cleanList(data.projects, 'p', (item) => ({
      name: str(item.name), area: str(item.area), status: oneOf(item.status, PROJECT_STATUSES),
      month: isMonth(item.month) ? item.month : '', cost: str(item.cost), paid: str(item.paid),
      reimbursed: str(item.reimbursed), improvement: item.improvement === true
    })) || state.projects;
    state.tasks = cleanList(data.tasks, 't', (item) => ({
      group: oneOf(item.group, TASK_GROUPS), text: str(item.text), offset: Number.isFinite(item.offset) ? item.offset : null,
      due: isDate(item.due) ? item.due : '', done: item.done === true, note: str(item.note)
    })) || state.tasks;
    state.upkeep = cleanList(data.upkeep, 'u', (item) => ({
      text: str(item.text), every: str(item.every), month: item.month >= 1 && item.month <= 12 ? Math.floor(item.month) : null,
      last: isDate(item.last) ? item.last : ''
    })) || state.upkeep;
    state.warranties = cleanList(data.warranties, 'w', (item) => ({
      what: str(item.what), months: Number.isFinite(item.months) ? item.months : null, ends: isDate(item.ends) ? item.ends : ''
    })) || state.warranties;
    state.issues = cleanList(data.issues, 'i', (item) => ({
      text: str(item.text), area: str(item.area), reported: isDate(item.reported) ? item.reported : '', status: oneOf(item.status, ISSUE_STATUSES)
    })) || state.issues;
    return state;
  }

  /* ---------- purchase ---------- */

  function readInputs(fields) {
    const optional = (key) => (isBlank(fields[key]) ? NaN : numberOr(fields[key], 0));
    return {
      base: numberOr(fields.base, 0), lot: numberOr(fields.lot, 0),
      structural: numberOr(fields.structural, 0), design: numberOr(fields.design, 0),
      downPct: numberOr(fields.down, 0), ratePct: numberOr(fields.lockRate, 0),
      pmiRatePct: numberOr(fields.pmiRate, ASSUMPTIONS.defaultPmiAnnualPct),
      flexCash: numberOr(fields.flexCash, 0), buydown: numberOr(fields.buydown, 0),
      closingCostCredit: optional('closingCostCredit'), closingCosts: numberOr(fields.closingCosts, 0),
      depositsPaid: optional('depositsPaid'),
      cash: numberOr(fields.cash, 0), monthlySave: numberOr(fields.monthlySave, 0), preCloseSave: optional('preCloseSave'),
      taxOverride: optional('taxOverride'),
      assessmentRatioPct: numberOr(fields.assessmentRatio, ASSUMPTIONS.assessmentRatioPct),
      propertyTaxRatePct: numberOr(fields.propertyTaxRate, ASSUMPTIONS.propertyTaxRatePct),
      insurance: numberOr(fields.insurance, 0), hoa: numberOr(fields.hoa, 0)
    };
  }

  function calculatePurchase(source) {
    const totalPrice = source.base + source.lot + source.structural + source.design;
    const downPct = clamp(source.downPct, 0, 100) / 100;
    const ratePct = Math.max(0, source.ratePct);
    const loanAmount = Math.max(0, totalPrice * (1 - downPct));
    const downPaymentAmount = Math.max(0, totalPrice * downPct);

    const autoMonthlyTax = totalPrice * (source.assessmentRatioPct / 100) * (source.propertyTaxRatePct / 100) / 12;
    const monthlyPropertyTax = Math.max(0, Number.isFinite(source.taxOverride) ? source.taxOverride : autoMonthlyTax);
    const monthlyInsurance = Math.max(0, source.insurance);
    const hoa = Math.max(0, source.hoa);
    const pAndI = pmt(loanAmount, ratePct);
    const pmiRatePct = downPct > 0 && downPct < 0.20 ? Math.max(0, source.pmiRatePct) : 0;
    const pmiMonthly = loanAmount * (pmiRatePct / 100) / 12;
    const pitia = (Number.isFinite(pAndI) ? pAndI : 0) + monthlyPropertyTax + monthlyInsurance + pmiMonthly + hoa;

    // The incentive pays closing costs first, then points. Anything left over is lost.
    const closingCosts = Math.max(0, source.closingCosts);
    const totalIncentive = Math.max(0, source.flexCash);
    const buydown = Math.max(0, source.buydown);
    const requestedCredit = Number.isFinite(source.closingCostCredit) ? Math.max(0, source.closingCostCredit) : closingCosts;
    const closingCostCredit = Math.min(requestedCredit, closingCosts, totalIncentive);
    const buydownCredit = Math.min(buydown, Math.max(0, totalIncentive - closingCostCredit));
    const buydownOutOfPocket = Math.max(0, buydown - buydownCredit);
    const incentiveUsed = closingCostCredit + buydownCredit;
    const unusedIncentive = Math.max(0, totalIncentive - incentiveUsed);

    const formulaDesignDeposit = source.design * 0.20;
    const formulaDeposits = source.base * 0.05 + source.lot * 0.05 + source.structural * 0.20 + formulaDesignDeposit;
    const depositsRecorded = Number.isFinite(source.depositsPaid);
    const priorDeposits = depositsRecorded ? Math.max(0, source.depositsPaid) : formulaDeposits;
    const designDeposit = Math.min(formulaDesignDeposit, priorDeposits);
    const contractDeposit = priorDeposits - designDeposit;
    const cashToClose = Math.max(0, downPaymentAmount + closingCosts + buydown - priorDeposits - incentiveUsed);

    return {
      totalPrice, downPct: downPct * 100, ratePct, loanAmount, downPaymentAmount,
      autoMonthlyTax, monthlyPropertyTax, taxMethod: Number.isFinite(source.taxOverride) ? 'Manual override' : 'Auto formula',
      monthlyInsurance, hoa, pAndI, pmiRatePct, pmiMonthly, pitia,
      closingCosts, totalIncentive, buydown, buydownCredit, buydownOutOfPocket, closingCostCredit, incentiveUsed, unusedIncentive,
      depositsRecorded, contractDeposit, designDeposit, priorDeposits, cashToClose
    };
  }

  function bufferStatus(value) {
    if (!Number.isFinite(value)) return { label: 'Not available yet', level: '' };
    if (value < 0) return { label: 'Not enough cash', level: 'danger' };
    if (value < 10000) return { label: 'Very thin buffer', level: 'danger' };
    if (value < 20000) return { label: 'Tight but workable buffer', level: 'warn' };
    if (value < 30000) return { label: 'Moderate buffer', level: '' };
    return { label: 'Strong buffer', level: 'good' };
  }

  /* ---------- timing ---------- */

  function closingInfo(state, today) {
    const { closingDate, runwayStartMonth, monthsToClose } = state.fields;
    const date = state.home ? state.home.closedOn : (isDate(closingDate) ? closingDate : '');
    let start = isMonth(runwayStartMonth) ? runwayStartMonth : '';
    if (date) {
      const month = date.slice(0, 7);
      const thisMonth = today.slice(0, 7);
      if (!start) start = thisMonth < month ? thisMonth : month;
      return { date, month, start, monthsToClose: Math.max(0, monthsBetween(start, month) + 1), fromDate: true };
    }
    const count = Math.max(0, Math.floor(numberOr(monthsToClose, 0)));
    const month = start ? addMonths(start, Math.max(0, count - 1)) : '';
    return { date: '', month, start, monthsToClose: count, fromDate: false };
  }

  /* ---------- budget and projects ---------- */

  function calculateBudget(state, pitia) {
    const sum = (group, key) => state.expenses.filter((e) => e.group === group).reduce((total, e) => total + numberOr(e[key], 0), 0);
    const income1 = numberOr(state.fields.budgetIncomePerson1, 0);
    const income2 = numberOr(state.fields.budgetIncomePerson2, 0);
    const fixed1 = sum('fixed', 'p1'), fixed2 = sum('fixed', 'p2');
    const flexible1 = sum('flexible', 'p1'), flexible2 = sum('flexible', 'p2');
    const budgetIncome = income1 + income2;
    const fixedExpenses = fixed1 + fixed2;
    const flexibleExpenses = flexible1 + flexible2;
    return {
      income1, income2, fixed1, fixed2, flexible1, flexible2,
      budgetIncome, fixedExpenses, flexibleExpenses,
      savedBeforeHousing: budgetIncome - fixedExpenses - flexibleExpenses,
      monthlyAvailableForSavings: budgetIncome - pitia - fixedExpenses - flexibleExpenses
    };
  }

  /** What a project takes out of your cash: the price paid (or estimated) minus money you get back. */
  function projectNet(project) {
    const price = isBlank(project.paid) ? numberOr(project.cost, 0) : numberOr(project.paid, 0);
    return Math.max(0, price - numberOr(project.reimbursed, 0));
  }

  function projectTotals(projects) {
    const totals = { toSpend: 0, spent: 0, undated: 0, ideas: 0, improvements: 0 };
    projects.forEach((project) => {
      const net = projectNet(project);
      if (project.status === 'done') totals.spent += net;
      else if (project.status === 'idea') totals.ideas += net;
      else {
        totals.toSpend += net;
        if (!project.month) totals.undated += net;
      }
      if (project.status === 'done' && project.improvement) totals.improvements += net;
    });
    return totals;
  }

  function purchasesByMonth(projects, thisMonth) {
    const byMonth = {};
    projects.forEach((project) => {
      if (project.status === 'idea' || !project.month) return;
      // Something still unpaid after its month has passed is money you have yet to spend.
      const slipped = project.status !== 'done' && project.month < thisMonth;
      const month = slipped ? thisMonth : project.month;
      byMonth[month] = (byMonth[month] || 0) + projectNet(project);
    });
    return byMonth;
  }

  /* ---------- loan ---------- */

  function loanFacts(state, core, closing, today) {
    const home = state.home || {};
    const pick = (key, fallback) => numberOr(home[key], fallback);
    const closingMonth = closing.month || today.slice(0, 7);
    // Lenders skip the first partial month: closing in January means a first payment on March 1.
    const firstPayment = isDate(home.firstPayment) ? home.firstPayment : `${addMonths(closingMonth, 2)}-01`;
    const loan = pick('loan', core.loanAmount);
    const rate = pick('rate', core.ratePct);
    const termMonths = Math.max(1, Math.round(pick('termYears', 30) * 12));
    const pAndI = numberOr(pmt(loan, rate, termMonths), 0);
    const tax = pick('tax', core.monthlyPropertyTax);
    const insurance = pick('insurance', core.monthlyInsurance);
    const pmi = pick('pmi', core.pmiMonthly);
    const hoa = pick('hoa', core.hoa);
    return {
      closed: Boolean(state.home), price: pick('price', core.totalPrice), loan, rate, termMonths, firstPayment,
      cashToClose: pick('cashPaid', core.cashToClose),
      pAndI, tax, insurance, pmi, hoa, pitia: pAndI + tax + insurance + pmi + hoa
    };
  }

  /** Month-by-month payoff. `anchor` restarts the math from a real statement balance. */
  function amortize({ loan, rate, termMonths, firstMonth, extraMonthly = 0, lumpAmount = 0, lumpMonth = '', anchor = null }) {
    const rows = [];
    if (!(loan > 0)) return rows;
    const payment = pmt(loan, rate, termMonths);
    const r = rate / 100 / 12;
    let balance = loan;
    if (anchor && anchor.month < firstMonth) balance = anchor.balance;
    // An anchored balance can outlast the original term, so allow some slack, but never loop forever.
    for (let n = 1; n <= termMonths + 120 && balance > 0.005; n++) {
      const month = addMonths(firstMonth, n - 1);
      const interest = balance * r;
      const principal = Math.min(balance, payment - interest);
      let extra = Math.max(0, extraMonthly) + (month === lumpMonth ? Math.max(0, lumpAmount) : 0);
      extra = Math.min(extra, balance - principal);
      balance = Math.max(0, balance - principal - extra);
      if (anchor && anchor.month === month) balance = Math.max(0, anchor.balance);
      if (balance < 0.005) balance = 0;
      rows.push({ n, month, interest, principal, extra, balance });
    }
    return rows;
  }

  const balanceAt = (rows, month, startingLoan) => {
    let balance = startingLoan;
    for (const row of rows) {
      if (row.month > month) break;
      balance = row.balance;
    }
    return balance;
  };
  const totalInterest = (rows) => rows.reduce((sum, row) => sum + row.interest, 0);

  function yearlySchedule(rows) {
    const years = [];
    rows.forEach((row) => {
      const year = row.month.slice(0, 4);
      let entry = years[years.length - 1];
      if (!entry || entry.year !== year) {
        entry = { year, interest: 0, principal: 0, extra: 0, balance: 0 };
        years.push(entry);
      }
      entry.interest += row.interest;
      entry.principal += row.principal;
      entry.extra += row.extra;
      entry.balance = row.balance;
    });
    return years;
  }

  function calculateLoan(state, facts, today) {
    const f = state.fields;
    const firstMonth = facts.firstPayment.slice(0, 7);
    const thisMonth = today.slice(0, 7);
    const statement = numberOr(f.statementBalance, NaN);
    const anchor = Number.isFinite(statement) && statement >= 0 && isMonth(f.statementMonth) ? { balance: statement, month: f.statementMonth } : null;
    const terms = { loan: facts.loan, rate: facts.rate, termMonths: facts.termMonths, firstMonth, anchor };
    const extraMonthly = numberOr(f.extraMonthly, 0);
    const lumpAmount = numberOr(f.lumpAmount, 0);
    const base = amortize(terms);
    const rows = amortize({ ...terms, extraMonthly, lumpAmount, lumpMonth: f.lumpMonth });
    const hasExtra = extraMonthly > 0 || (lumpAmount > 0 && isMonth(f.lumpMonth));

    const startBalance = anchor && anchor.month < firstMonth ? anchor.balance : facts.loan;
    const balance = facts.closed ? balanceAt(rows, thisMonth, startBalance) : facts.loan;
    const value = numberOr(f.homeValue, facts.price);
    const payoff = rows.length && rows[rows.length - 1].balance === 0 ? rows[rows.length - 1].month : '';
    const pmiAt = (share) => (facts.pmi > 0 ? (rows.find((row) => row.balance <= facts.price * share) || {}).month || '' : '');

    let nextPayment = facts.firstPayment;
    if (today > nextPayment) {
      const thisDue = addMonthsToDate(facts.firstPayment, monthsBetween(firstMonth, thisMonth));
      nextPayment = thisDue >= today ? thisDue : addMonthsToDate(thisDue, 1);
    }

    return {
      ...facts, rows, base, hasExtra, balance, value,
      equity: value - balance, equityPct: value > 0 ? (value - balance) / value * 100 : 0, nextPayment,
      payoff, basePayoff: base.length ? base[base.length - 1].month : '',
      interest: totalInterest(rows), baseInterest: totalInterest(base),
      interestSaved: totalInterest(base) - totalInterest(rows), monthsSaved: base.length - rows.length,
      pmiRequestMonth: pmiAt(0.80), pmiEndMonth: pmiAt(0.78)
    };
  }

  function calculateRefinance(state, loan, today) {
    const newRate = numberOr(state.fields.refiRate, NaN);
    if (!Number.isFinite(newRate) || newRate < 0 || !(loan.balance > 0)) return null;
    const years = Math.max(1, numberOr(state.fields.refiYears, 30));
    const costs = Math.max(0, numberOr(state.fields.refiCosts, 0));
    const thisMonth = today.slice(0, 7);
    const remaining = loan.closed ? loan.base.filter((row) => row.month > thisMonth) : loan.base;
    const newPayment = pmt(loan.balance, newRate, years * 12);
    const monthlySaving = loan.pAndI - newPayment;
    const newInterest = newPayment * years * 12 - loan.balance;
    return {
      newPayment, monthlySaving, costs, years,
      breakevenMonths: monthlySaving > 0 ? Math.ceil(costs / monthlySaving) : null,
      lifetimeSaving: totalInterest(remaining) - newInterest - costs
    };
  }

  function calculateEscrow(state, facts) {
    const f = state.fields;
    if (isBlank(f.actualAnnualTax) && isBlank(f.actualAnnualInsurance)) return null;
    const collected = (facts.tax + facts.insurance) * 12;
    const bills = numberOr(f.actualAnnualTax, facts.tax * 12) + numberOr(f.actualAnnualInsurance, facts.insurance * 12);
    return { collected, bills, difference: collected - bills, monthlyNeeded: bills / 12 };
  }

  /* ---------- cash plan ---------- */

  function buildRunway(state, inputs, core, closing, facts, purchases) {
    const { cash, monthlySave } = inputs;
    const { monthsToClose, start } = closing;
    if (![cash, monthlySave, monthsToClose, core.priorDeposits, core.cashToClose].some((v) => v !== 0)) return [];
    const rows = [];
    let balance = cash;
    const push = ({ key, kind, month, label, event, cost, save, preSave }) => {
      const spent = kind === 'contract' ? 0 : (purchases[month] || 0);
      const costOverride = parseNumber(state.actuals.costs[key]);
      const home = Number.isFinite(costOverride) ? Math.max(0, costOverride) : cost;
      const actual = parseNumber(state.actuals.endingBalances[key]);
      const forecast = balance + (save || 0) - home - spent;
      const row = {
        key, kind, phase: 'buying', month, label, event: state.actuals.events[key] ?? event, defaultEvent: event,
        save, home, defaultHome: cost, purchases: spent, forecast,
        recorded: Number.isFinite(actual), ending: Number.isFinite(actual) ? actual : forecast
      };
      if (kind === 'closing') row.lowPoint = balance + (preSave || 0) - home - spent;
      rows.push(row);
      balance = row.ending;
    };
    const at = (offset, fallback) => (start ? { month: addMonths(start, offset), label: monthLabel(addMonths(start, offset)) } : { month: '', label: fallback });
    const preSave = Number.isFinite(inputs.preCloseSave) ? inputs.preCloseSave : monthlySave;

    push({ key: 'contract', kind: 'contract', ...at(0, 'Process start'), event: 'Start of process', cost: core.contractDeposit, save: null });
    for (let i = 1; i <= monthsToClose; i++) {
      const isClosing = i === monthsToClose;
      const isDesign = i === 2;
      // A two-month plan has the design deposit and closing in the same month.
      push({
        key: `month-${i}`, kind: isClosing ? 'closing' : (isDesign ? 'deposit' : 'saving'), ...at(i - 1, `Month ${i}`),
        event: isClosing ? 'Closing' : (isDesign ? 'Design deposit' : 'Savings month'),
        cost: (isDesign ? core.designDeposit : 0) + (isClosing ? facts.cashToClose : 0),
        save: monthlySave || null, preSave
      });
    }
    if (monthsToClose === 0) {
      push({ key: 'closing', kind: 'closing', ...at(0, 'Closing'), event: 'Closing', cost: facts.cashToClose, save: null });
    }
    return rows;
  }

  function buildAfterClosing(state, budget, closing, loan, purchases, startBalance, thisMonth) {
    if (!closing.month || !Number.isFinite(startBalance)) return [];
    const f = state.fields;
    // Always look ahead from today, however long ago closing was.
    const elapsed = Math.max(0, monthsBetween(closing.month, thisMonth));
    const count = elapsed + clamp(Math.floor(numberOr(f.monthsAfter, 12)), 1, 60);
    const firstMonth = loan.firstPayment.slice(0, 7);
    const rows = [];
    let balance = startBalance;
    for (let i = 1; i <= count; i++) {
      const month = addMonths(closing.month, i);
      const scheduled = loan.rows.find((row) => row.month === month);
      const pmi = loan.pmiEndMonth && month > loan.pmiEndMonth ? 0 : loan.pmi;
      const mortgage = month >= firstMonth ? (scheduled ? loan.pAndI : 0) + loan.tax + loan.insurance + pmi : 0;
      const extra = scheduled ? scheduled.extra : 0;
      const home = mortgage + loan.hoa + extra;
      const spent = purchases[month] || 0;
      const event = month === firstMonth ? 'First mortgage payment' : (month < firstMonth ? 'No mortgage payment yet' : 'Mortgage payment');
      const actual = parseNumber(state.actuals.endingBalances[month]);
      const forecast = balance + budget.savedBeforeHousing - home - spent;
      rows.push({
        key: month, kind: 'owning', phase: 'owning', month, label: monthLabel(month),
        event: state.actuals.events[month] ?? event, defaultEvent: event,
        save: budget.savedBeforeHousing, home, purchases: spent, forecast,
        recorded: Number.isFinite(actual), ending: Number.isFinite(actual) ? actual : forecast
      });
      balance = rows[rows.length - 1].ending;
    }
    return rows;
  }

  /* ---------- dates that need attention ---------- */

  function taskDue(task, closing) {
    if (task.due) return task.due;
    return closing.date && task.offset !== null ? addDays(closing.date, task.offset) : '';
  }

  function upkeepDue(item, closing) {
    const every = Math.floor(numberOr(item.every, 0));
    if (every < 1) return '';
    if (item.last) return addMonthsToDate(item.last, every);
    if (!closing.date) return '';
    if (item.month) {
      const year = Number(closing.date.slice(0, 4));
      const thisYear = `${year}-${pad(item.month)}-01`;
      return thisYear > closing.date ? thisYear : `${year + 1}-${pad(item.month)}-01`;
    }
    return addMonthsToDate(closing.date, every);
  }

  function warrantyEnds(item, closing) {
    if (item.ends) return item.ends;
    return closing.date && item.months ? addMonthsToDate(closing.date, item.months) : '';
  }

  function upcoming(state, plan, today, days = 45) {
    const limit = addDays(today, days);
    const items = [];
    state.tasks.forEach((task) => {
      if (state.home && TASK_GROUPS.indexOf(task.group) < 2) return; // Closing is over, so these no longer matter.
      const due = taskDue(task, plan.closing);
      if (!task.done && due && due <= limit) items.push({ type: 'task', id: task.id, text: task.text, due });
    });
    if (state.home) {
      if (plan.loan.nextPayment <= limit && plan.loan.balance > 0) {
        items.push({ type: 'payment', id: 'payment', text: 'Mortgage payment', due: plan.loan.nextPayment, amount: plan.loan.pitia - plan.loan.hoa });
      }
      state.upkeep.forEach((item) => {
        const due = upkeepDue(item, plan.closing);
        if (due && due <= limit) items.push({ type: 'upkeep', id: item.id, text: item.text, due });
      });
      state.warranties.forEach((item) => {
        const due = warrantyEnds(item, plan.closing);
        if (due && due >= today && due <= addDays(today, 60)) items.push({ type: 'warranty', id: item.id, text: `Warranty ends: ${item.what}`, due });
      });
    }
    return items.sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0));
  }

  /* ---------- everything together ---------- */

  function hasData(state) {
    const typed = Object.entries(state.fields).some(([key, value]) => FIELD_KINDS[key] !== 'text' && !isBlank(value));
    return typed || Boolean(state.home) || state.projects.length > 0 ||
      state.expenses.some((e) => !isBlank(e.p1) || !isBlank(e.p2)) ||
      Object.values(state.actuals).some((map) => Object.values(map).some((value) => !isBlank(value)));
  }

  function buildPlan(state, today = localToday()) {
    const inputs = readInputs(state.fields);
    const core = calculatePurchase(inputs);
    const closing = closingInfo(state, today);
    const facts = loanFacts(state, core, closing, today);
    const loan = calculateLoan(state, facts, today);
    const budget = calculateBudget(state, facts.pitia);
    const thisMonth = today.slice(0, 7);
    const purchases = purchasesByMonth(state.projects, thisMonth);
    const before = buildRunway(state, inputs, core, closing, facts, purchases);
    const closingRow = before.find((row) => row.kind === 'closing') || null;
    const after = buildAfterClosing(state, budget, closing, loan, purchases, closingRow ? closingRow.ending : NaN, thisMonth);
    const rows = [...before, ...after];
    const cashAfterClosing = closingRow ? closingRow.lowPoint : NaN;
    const ahead = after.filter((row) => row.month >= thisMonth);
    const lowestAfter = ahead.reduce((low, row) => (!low || row.ending < low.ending ? row : low), null);
    const current = rows.filter((row) => row.month && row.month <= thisMonth && row.kind !== 'contract').pop() || null;

    const buffer = bufferStatus(cashAfterClosing);
    const warnings = [];
    if (!state.home && closingRow && (buffer.level === 'danger' || buffer.level === 'warn')) warnings.push(`${buffer.label} on closing day.`);
    if (inputs.downPct < 0 || inputs.downPct > 100) warnings.push('Down payment must be between 0% and 100%.');
    if (inputs.ratePct < 0) warnings.push('The rate cannot be negative.');
    if (Number.isFinite(inputs.closingCostCredit) && inputs.closingCostCredit > inputs.flexCash) warnings.push('The closing-cost credit is larger than the incentive, so it is capped.');
    if (closing.fromDate && closing.start > closing.month) warnings.push('The starting month is after the closing date.');
    if (budget.budgetIncome > 0 && budget.monthlyAvailableForSavings < 0) warnings.push('Your monthly budget is negative once housing is included.');
    const firstNegative = ahead.find((row) => row.ending < 0);
    if (firstNegative && budget.budgetIncome > 0) warnings.push(`Cash drops below zero in ${firstNegative.label}.`);

    return {
      today, active: hasData(state), inputs, core, closing, loan, budget, before, after, rows, closingRow,
      cashAfterClosing, buffer, lowestAfter, current,
      projects: projectTotals(state.projects),
      refinance: calculateRefinance(state, loan, today),
      escrow: calculateEscrow(state, facts),
      warnings
    };
  }

  /* ---------- export ---------- */

  function formatInput(value, kind) {
    if (isBlank(value)) return '';
    const n = parseNumber(value);
    if (!Number.isFinite(n)) return String(value);
    if (kind === 'money') {
      const whole = Math.abs(n - Math.round(n)) < 0.005;
      return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 }).format(n);
    }
    if (kind === 'percent') return `${n.toLocaleString('en-US', { maximumFractionDigits: 3 })}%`;
    if (kind === 'integer') return String(Math.max(0, Math.floor(n)));
    return String(value);
  }

  function exportState(state, today = localToday(), now = new Date()) {
    const plan = buildPlan(state, today);
    const fields = {};
    Object.entries(state.fields).forEach(([key, value]) => { fields[key] = formatInput(value, FIELD_KINDS[key]); });
    const { rows, base, ...loan } = plan.loan;
    return {
      ...state, version: VERSION, fields,
      warnings: plan.warnings,
      outputs: {
        generatedAt: now.toISOString(), assumptions: ASSUMPTIONS, core: plan.core, budget: plan.budget, closing: plan.closing,
        cashAfterClosing: Number.isFinite(plan.cashAfterClosing) ? plan.cashAfterClosing : null, buffer: plan.buffer,
        loan, projects: plan.projects, refinance: plan.refinance, escrow: plan.escrow, timeline: { rows: plan.rows }
      }
    };
  }

  /** Repeating calendar reminders for upkeep, plus one per warranty. */
  function buildCalendar(state, closing, now = new Date()) {
    const text = (value) => String(value).replace(/\\/g, '\\\\').replace(/([,;])/g, '\\$1').replace(/\r?\n/g, ' ');
    const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
    const events = [];
    const add = (id, title, date, rule) => {
      events.push('BEGIN:VEVENT', `UID:${id}@home-planner`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${date.replace(/-/g, '')}`,
        `SUMMARY:${text(title)}`, ...(rule ? [`RRULE:${rule}`] : []), 'END:VEVENT');
    };
    state.upkeep.forEach((item) => {
      const due = upkeepDue(item, closing);
      if (due && item.text) add(item.id, item.text, due, `FREQ=MONTHLY;INTERVAL=${Math.floor(numberOr(item.every, 1))}`);
    });
    state.warranties.forEach((item) => {
      const ends = warrantyEnds(item, closing);
      if (ends && item.what) add(item.id, `Warranty ends in 30 days: ${item.what}`, addDays(ends, -30));
    });
    return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Home Planner//EN', ...events, 'END:VCALENDAR', ''].join('\r\n');
  }

  return {
    VERSION, ASSUMPTIONS, FIELD_KINDS, TASK_GROUPS, PROJECT_STATUSES, ISSUE_STATUSES,
    parseNumber, numberOr, isBlank, formatInput, pmt, newId,
    isMonth, isDate, addMonths, monthsBetween, addDays, addMonthsToDate, daysBetween, localToday, monthLabel, toDate,
    emptyState, normalizeState, readInputs, calculatePurchase, bufferStatus,
    amortize, balanceAt, totalInterest, yearlySchedule, projectNet,
    taskDue, upkeepDue, warrantyEnds, upcoming, buildPlan, exportState, buildCalendar
  };
});
