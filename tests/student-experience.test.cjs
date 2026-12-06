const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '../final/index.html'), 'utf8');
function survey(answers) {
  const scope = { document: { getElementById() {} } };
  vm.runInNewContext(html.slice(html.indexOf('var $=function'), html.indexOf('function openResult')), scope);
  scope.ans = answers;
  return scope;
}

test('highest and lowest responses preserve 100-point weighting', () => {
  for (const [value, total] of [[4, 100], [0, 0]]) {
    const result = survey(Array(20).fill(value)).compute();
    assert.equal(result.total, total);
    assert.equal(result.totalMax, 100);
    assert.equal(result.ds.join(','), value ? '20,25,20,20,15' : '0,0,0,0,0');
  }
});

test('one skipped question uses the mean without reducing the dimension maximum', () => {
  const answers = Array(20).fill(4);
  answers[0] = -1;
  const result = survey(answers).compute();
  assert.equal(result.total, 100);
  assert.equal(result.totalMax, 100);
  assert.equal(result.means[0], 5);
  assert.equal(result.valid[0], 3);
});

test('two skipped questions exclude a dimension from both numerator and denominator', () => {
  const answers = Array(20).fill(4);
  answers[0] = answers[1] = -1;
  const result = survey(answers).compute();
  assert.equal(result.total, 80);
  assert.equal(result.totalMax, 80);
  assert.equal(result.included[0], false);
  assert.equal(result.means[0], 5);
});

test('all skipped or unanswered responses yield no score rather than a zero assessment', () => {
  for (const value of [-1, null]) {
    const result = survey(Array(20).fill(value)).compute();
    assert.equal(result.total, null);
    assert.equal(result.totalMax, 0);
    assert.ok(result.ds.every(v => v === null));
  }
});

test('sparse responses report means without inventing an aggregate', () => {
  const answers = Array(20).fill(-1);
  answers[0] = 2;
  const result = survey(answers).compute();
  assert.equal(result.means[0], 2.5);
  assert.equal(result.total, null);
  assert.equal(result.totalMax, 0);
});

test('ring keeps a single turn when dimensions are excluded and handles no data', () => {
  for (const answers of [Array(20).fill(4), [-1, -1, ...Array(18).fill(4)], Array(20).fill(-1)]) {
    const scope = survey(answers);
    const arcs = [];
    const context = { clearRect() {}, beginPath() {}, stroke() {}, arc(...args) { arcs.push(args); } };
    scope.drawRing({ getContext() { return context; } }, scope.compute(), 1);
    for (const arc of arcs) assert.ok(arc.every(Number.isFinite));
    if (scope.compute().totalMax) {
      const segments = arcs.slice(1);
      assert.ok(Math.abs(segments.reduce((sum, a) => sum + a[4] - a[3], 0) - 2 * Math.PI) < 1e-10);
    } else assert.equal(arcs.length, 1);
  }
});

test('radar plots finite response coordinates at every animation position', () => {
  const scope = survey(Array(20).fill(4));
  const points = [];
  const context = {
    clearRect() {}, beginPath() {}, closePath() {}, stroke() {}, fill() {}, fillText() {},
    moveTo(...args) { points.push(args); }, lineTo(...args) { points.push(args); },
    arc(...args) { points.push(args); }
  };
  for (const progress of [0, 0.5, 1]) {
    scope.drawRadar({ getContext() { return context; } }, scope.compute().ds, progress);
  }
  assert.ok(points.length > 0);
  assert.ok(points.every(point => point.every(Number.isFinite)));
});

test('chart buffers are allocated once and reused over animation frames', () => {
  const scope = survey(Array(20).fill(4));
  const context = { clearRect() {}, beginPath() {}, stroke() {}, arc() {} };
  let width = 0, height = 0, allocations = 0;
  const canvas = {
    get width() { return width; }, set width(value) { width = value; allocations++; },
    get height() { return height; }, set height(value) { height = value; allocations++; },
    getContext() { return context; }
  };
  for (const progress of [0, 0.25, 0.5, 0.75, 1]) scope.drawRing(canvas, scope.compute(), progress);
  assert.equal(allocations, 2);
});
