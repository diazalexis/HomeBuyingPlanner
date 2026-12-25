// Run with: node --test
// All figures are made up. Do not paste real plans here: this repo is public.
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../model.js');

const near = (actual, expected, tolerance = 0.01) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not within ${tolerance} of ${expected}`);

function sample(fields = {}, extra = {}) {
  const state = M.emptyState();
  Object.assign(state.fields, {
    base: '$400,000', lot: '$20,000', structural: '$30,000', design: '$10,000', down: '20%', lockRate: '6%',
    closingCosts: '$12,000', flexCash: '$15,000', buydown: '$5,000', taxOverride: '$400', insurance: '$100', hoa: '$50',
    cash: '$90,000', monthlySave: '$4,000', runwayStartMonth: '2030-01', monthsToClose: '6',
    budgetIncomePerson1: '$5,000', budgetIncomePerson2: '$4,000', ...fields
  });
  state.expenses[0].p1 = '$1,500';
  state.expenses[8].p2 = '$1,000';
  return Object.assign(state, extra);
}
const plan = (state, today = '2030-03-10') => M.buildPlan(state, today);

test('cash to close: incentive pays closing costs first, then points', () => {
  const { core } = plan(sample());
  assert.equal(core.totalPrice, 460000);
  assert.equal(core.loanAmount, 368000);
  assert.equal(core.priorDeposits, 400000 * 0.05 + 20000 * 0.05 + 30000 * 0.2 + 10000 * 0.2);
  assert.equal(core.closingCostCredit, 12000);
  assert.equal(core.buydownCredit, 3000);
  assert.equal(core.buydownOutOfPocket, 2000);
  assert.equal(core.cashToClose, 92000 + 12000 + 5000 - 29000 - 15000);
});

test('recorded deposits replace the estimate', () => {
  const { core, before } = plan(sample({ depositsPaid: '$28,500' }));
  assert.equal(core.priorDeposits, 28500);
  assert.equal(core.cashToClose, 65500);
  assert.equal(before[0].home + before[2].home, 28500);
});

test('payment math, PMI only below 20% down, and a 0% rate', () => {
  near(M.pmt(100000, 6, 360), 599.55);
  assert.equal(M.pmt(36000, 0, 360), 100);
  assert.equal(plan(sample()).core.pmiMonthly, 0);
  assert.ok(plan(sample({ down: '10', pmiRate: '0.5' })).core.pmiMonthly > 0);
});

test('a closing date sets the timeline, and matches the same count of months', () => {
  const byCount = plan(sample());
  const byDate = plan(sample({ monthsToClose: '', closingDate: '2030-06-20' }));
  assert.equal(byCount.closing.month, '2030-06');
  assert.equal(byDate.closing.monthsToClose, 6);
  assert.deepEqual(byDate.before, byCount.before);
});

test('closing-day cash leaves out paychecks that arrive after the wire', () => {
  const all = plan(sample());
  const some = plan(sample({ preCloseSave: '$1,000' }));
  assert.equal(all.cashAfterClosing, all.closingRow.ending);
  assert.equal(some.cashAfterClosing, all.cashAfterClosing - 3000);
  assert.equal(some.closingRow.ending, all.closingRow.ending);
});

test('a recorded balance carries into every later month', () => {
  const state = sample();
  const before = plan(state);
  state.actuals.endingBalances['month-3'] = '$100,000';
  const after = plan(state);
  assert.equal(after.before[3].ending, 100000);
  near(after.after.at(-1).ending - before.after.at(-1).ending, 100000 - before.before[3].ending);
});

test('after closing: HOA only until the first payment, then the full payment', () => {
  const { after, loan, budget } = plan(sample({ closingDate: '2030-06-20' }));
  assert.equal(loan.firstPayment, '2030-08-01');
  assert.equal(after[0].month, '2030-07');
  assert.equal(after[0].home, 50);
  near(after[1].home, loan.pitia);
  near(after[1].ending - after[0].ending, budget.monthlyAvailableForSavings);
});

test('projects reduce cash in their month, after money paid back; ideas do not count', () => {
  const project = (id, extra) => ({ id, name: id, area: '', status: 'planned', month: '2030-07', cost: '$2,000', paid: '', reimbursed: '', improvement: false, ...extra });
  const base = plan(sample());
  const result = plan(sample({}, { projects: [project('a', { reimbursed: '500' }), project('b', { status: 'idea' }), project('c', { status: 'done', paid: '900', improvement: true })] }));
  assert.equal(result.after[0].purchases, 1500 + 900);
  near(base.after[0].ending - result.after[0].ending, 2400);
  assert.equal(result.projects.toSpend, 1500);
  assert.equal(result.projects.improvements, 900);
});

test('unpaid purchases whose month has passed move to the current month', () => {
  const late = { id: 'a', name: '', area: '', status: 'ordered', month: '2030-07', cost: '2000', paid: '', reimbursed: '', improvement: false };
  const rows = (status) => plan(sample({}, { projects: [{ ...late, status }] }), '2030-09-05').after;
  const spent = (list, month) => list.find((r) => r.month === month).purchases;
  assert.deepEqual([spent(rows('ordered'), '2030-07'), spent(rows('ordered'), '2030-09')], [0, 2000]);
  assert.deepEqual([spent(rows('done'), '2030-07'), spent(rows('done'), '2030-09')], [2000, 0]);
});

test('years after closing, the plan still looks a full year ahead', () => {
  const { after, lowestAfter } = plan(sample({ closingDate: '2030-06-20' }), '2033-02-10');
  assert.equal(after.at(-1).month, '2034-02');
  assert.ok(lowestAfter.month >= '2033-02');
});

test('pre-closing to-dos stop asking for attention once closing is recorded', () => {
  const home = { closedOn: '2030-06-20', loan: '360000', rate: '5.5', firstPayment: '2030-08-01' };
  const state = sample({}, { home });
  const items = M.upcoming(state, plan(state, '2030-07-25'), '2030-07-25');
  assert.ok(items.length > 0);
  const early = state.tasks.filter((t) => ['Before closing', 'Closing week'].includes(t.group)).map((t) => t.id);
  assert.ok(!items.some((item) => item.type === 'task' && early.includes(item.id)));
  assert.ok(items.some((item) => item.type === 'payment' && item.due === '2030-08-01'));
});

test('loan pays off on schedule, and extra payments shorten it', () => {
  const regular = plan(sample());
  assert.equal(regular.loan.rows.length, 360);
  assert.equal(regular.loan.rows.at(-1).balance, 0);
  near(regular.loan.rows.reduce((sum, r) => sum + r.principal, 0), 368000, 0.05);
  const extra = plan(sample({ extraMonthly: '$300', lumpAmount: '$10,000', lumpMonth: '2031-01' }));
  assert.ok(extra.loan.monthsSaved > 60);
  assert.ok(extra.loan.interestSaved > 50000);
  near(extra.after[1].home, regular.after[1].home + 300);
});

test('a statement balance corrects the schedule from that month on', () => {
  const state = sample({ statementBalance: '$300,000', statementMonth: '2031-01' });
  const { loan } = plan(state);
  assert.equal(M.balanceAt(loan.rows, '2031-01', loan.loan), 300000);
  assert.ok(loan.rows.length < 360);
});

test('recorded closing figures replace the estimates', () => {
  const home = { closedOn: '2030-06-20', price: '455000', loan: '360000', rate: '5.5', termYears: '30', cashPaid: '61000', firstPayment: '2030-08-01', tax: '410', insurance: '90', pmi: '0', hoa: '55' };
  const before = plan(sample({}, { home }), '2030-07-15');
  assert.equal(before.closingRow.home, 61000);
  near(before.loan.pitia, M.pmt(360000, 5.5, 360) + 555);
  assert.equal(before.loan.balance, 360000);
  assert.equal(before.loan.nextPayment, '2030-08-01');
  const later = plan(sample({}, { home }), '2031-02-02');
  assert.ok(later.loan.balance < 360000);
  assert.equal(later.loan.nextPayment, '2031-03-01');
  assert.equal(later.loan.equity, 455000 - later.loan.balance);
});

test('refinance and escrow checks', () => {
  const { refinance, escrow } = plan(sample({ refiRate: '5', refiCosts: '4000', actualAnnualTax: '6000' }));
  near(refinance.newPayment, M.pmt(368000, 5, 360));
  assert.equal(refinance.breakevenMonths, Math.ceil(4000 / refinance.monthlySaving));
  assert.equal(escrow.difference, (400 + 100) * 12 - (6000 + 1200));
  assert.equal(plan(sample()).refinance, null);
});

test('to-do and upkeep dates follow closing, month ends clamp, and seasonal jobs wait for their month', () => {
  const closing = { date: '2030-01-31' };
  assert.equal(M.taskDue({ due: '', offset: -2 }, closing), '2030-01-29');
  assert.equal(M.taskDue({ due: '2030-05-05', offset: -2 }, closing), '2030-05-05');
  assert.equal(M.upkeepDue({ every: '1', last: '', month: null }, closing), '2030-02-28');
  assert.equal(M.upkeepDue({ every: '12', last: '', month: 10 }, closing), '2030-10-01');
  assert.equal(M.upkeepDue({ every: '12', last: '2031-03-04', month: 10 }, closing), '2032-03-04');
  assert.equal(M.upkeepDue({ every: '', last: '', month: null }, closing), '');
  assert.equal(M.warrantyEnds({ ends: '', months: 24 }, closing), '2032-01-31');
});

test('files from version 5 and earlier import, including split start months and itemized closing costs', () => {
  const state = M.normalizeState({
    version: 5,
    fields: { base: '$400,000', runwayStartMonth: '01', runwayStartYear: '2030', monthsToClose: '3', expenseGroceriesPerson2: '$600', closingCosts: '' },
    closingCostBreakdown: { title: '$1,000', lender: '$2,500' },
    actuals: { endingBalances: { 'month-1': '$9', reservation: '$5' }, costs: { start: '$1' }, events: {} }
  });
  assert.equal(state.fields.runwayStartMonth, '2030-01');
  assert.equal(state.fields.closingCosts, '3500');
  assert.equal(state.expenses.find((e) => e.label === 'Groceries').p2, '$600');
  assert.deepEqual(state.actuals.endingBalances, { 'month-1': '$9' });
  assert.deepEqual(state.actuals.costs, {});
  assert.ok(state.tasks.length > 20);
});

test('export and import round-trip without changing any result', () => {
  const state = sample({ insurance: '70.50', closingDate: '2030-06-20', homeName: 'Test house' });
  state.projects.push({ id: 'p1', name: 'Blinds', area: 'All', status: 'planned', month: '2030-07', cost: '2600', paid: '', reimbursed: '', improvement: true });
  state.tasks[0].done = true;
  const again = M.normalizeState(JSON.parse(JSON.stringify(M.exportState(state, '2030-03-10'))));
  assert.equal(again.fields.insurance, '$70.50');
  assert.deepEqual(plan(again).rows, plan(state).rows);
  assert.deepEqual(again.tasks, state.tasks);
  assert.deepEqual(again.projects, state.projects);
});

test('bad files are rejected or cleaned', () => {
  assert.throws(() => M.normalizeState([]), /planner data/);
  assert.throws(() => M.normalizeState({ hello: 1 }), /planner data/);
  const state = M.normalizeState({ fields: { base: '1', closingDate: '2030-02-31' }, projects: [{ id: 'a.b', status: 'nope', month: '2030-99' }, { id: 'x' }, { id: 'x' }, null] });
  assert.equal(state.fields.closingDate, '');
  assert.equal(state.projects[0].status, 'planned');
  assert.equal(state.projects[0].month, '');
  assert.equal(new Set(state.projects.map((p) => p.id)).size, 3);
  assert.ok(state.projects.every((p) => /^[\w-]+$/.test(p.id)));
});

test('an empty plan calculates without errors', () => {
  const result = plan(M.emptyState());
  assert.equal(result.active, false);
  assert.deepEqual(result.rows, []);
  assert.equal(result.loan.rows.length, 0);
});

test('calendar file has repeating events and escapes text', () => {
  const state = M.emptyState();
  state.upkeep = [{ id: 'u1', text: 'Filters; vents, and more', every: '3', month: null, last: '' }];
  const ics = M.buildCalendar(state, { date: '2030-06-20' }, new Date(Date.UTC(2030, 0, 1)));
  assert.match(ics, /DTSTART;VALUE=DATE:20300920\r\nSUMMARY:Filters\\; vents\\, and more\r\nRRULE:FREQ=MONTHLY;INTERVAL=3/);
  assert.equal(ics.match(/BEGIN:VEVENT/g).length, 4);
});
