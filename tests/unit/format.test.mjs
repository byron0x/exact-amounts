import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspect } from 'node:util';
import { formatAmount } from '../../src/format.js';
import { parseAmount } from '../../src/parse.js';

const MAX = (1n << 256n) - 1n;
const UNITS = 1234567890000000000000n; // 1,234.56789 at 18 decimals

/** Amounts of every size: the ends, each power of ten with its two neighbours, and a fixed pseudo-random run. */
function amounts(run) {
  const list = [0n, 1n, MAX - 1n, MAX];
  for (let k = 0; k < 78; k += 1) list.push(10n ** BigInt(k) - 1n, 10n ** BigInt(k), 10n ** BigInt(k) + 1n);
  let state = 88172645463325252n;
  for (let i = 0; i < run; i += 1) {
    state = (state * 6364136223846793005n + 1442695040888963407n) & MAX;
    list.push(state >> BigInt((i * 37) % 256));
  }
  return list;
}

test('the table of section 3', () => {
  const rows = [
    [0n, 18, undefined, '0'],
    [1500000000000000000n, 18, undefined, '1.5'],
    [UNITS, 18, undefined, '1,234.56789'],
    [UNITS, 18, { group: false }, '1234.56789'],
    [UNITS, 18, { places: 2 }, '1,234.56'],
    [1999n, 3, { places: 2 }, '1.99'],
    [2000000n, 6, undefined, '2'],
    [1n, 18, { places: 2 }, '<0.01'],
    [999999n, 6, { places: 0 }, '<1'],
  ];
  for (const [units, decimals, options, text] of rows) assert.equal(formatAmount(units, decimals, options), text);
});

test('units that are not a bigint are a TypeError (F1)', () => {
  for (const units of [1, 1.5, '1', null, undefined, true, {}, [1n], Object(1n)]) {
    assert.throws(() => formatAmount(units, 18), TypeError, inspect(units));
  }
});

test('decimals is an integer from 0 to 36 (B1, F2)', () => {
  for (const decimals of ['18', 18n, 1.5, NaN, Infinity, undefined, null, true, [18], new Number(18)]) {
    assert.throws(() => formatAmount(1n, decimals), TypeError, inspect(decimals));
  }
  for (const decimals of [-1, 37, 1e9, Number.MIN_SAFE_INTEGER]) {
    assert.throws(() => formatAmount(1n, decimals), RangeError, inspect(decimals));
  }
  assert.equal(formatAmount(7n, 0), '7');
  assert.equal(formatAmount(7n, -0), '7');
  assert.equal(formatAmount(1n, 36), `0.${'0'.repeat(35)}1`);
});

test('units go from 0 to 2^256 - 1 (B2, F3)', () => {
  for (const units of [-1n, -MAX, MAX + 1n, 1n << 300n]) {
    assert.throws(() => formatAmount(units, 18), RangeError, inspect(units));
  }
  assert.equal(formatAmount(0n, 36), '0');
  assert.equal(formatAmount(MAX - 1n, 0, { group: false }), String(MAX - 1n));
});

test('the largest amount keeps every digit at every decimals (B2, F7)', () => {
  const digits = String(MAX);
  for (let decimals = 0; decimals <= 36; decimals += 1) {
    const point = digits.length - decimals;
    const text = decimals === 0 ? digits : `${digits.slice(0, point)}.${digits.slice(point)}`;
    assert.equal(formatAmount(MAX, decimals, { group: false }), text);
    assert.equal(formatAmount(MAX, decimals).replaceAll(',', ''), text);
  }
});

test('the rule that comes first decides what is thrown (B3)', () => {
  assert.throws(() => formatAmount(1, 37), TypeError, 'F1 before the range of F2');
  assert.throws(() => formatAmount(-1n, 1.5), TypeError, 'F2 before F3');
  assert.throws(() => formatAmount(-1n, 18, null), RangeError, 'F3 before F4');
  assert.throws(() => formatAmount(MAX + 1n, 18, { digits: 2 }), RangeError, 'F3 before F4');
  assert.throws(() => formatAmount(-1n, 18, { group: 'yes' }), RangeError, 'F3 before F6');
  assert.throws(() => formatAmount(1n, 37, null), RangeError, 'F2 before F4');
  assert.throws(() => formatAmount(1n, 37, { places: '2' }), RangeError, 'F2 before F5');
  assert.throws(() => formatAmount(1n, 2, { places: 3, digits: 2 }), TypeError, 'F4 before F5');
  assert.throws(() => formatAmount(1n, 2, { digits: 2, places: 3 }), TypeError, 'F4 before F5');
  assert.throws(() => formatAmount(1n, 2, { places: 3, group: 'yes' }), RangeError, 'F5 before F6');
  assert.throws(() => formatAmount(1n, 2, { group: 'yes', places: 3 }), RangeError, 'F5 before F6');
});

test('no options, undefined and an empty object all mean every default (F4)', () => {
  const empty = [undefined, {}, Object.create(null), { places: undefined, group: undefined }];
  for (const options of empty) assert.equal(formatAmount(UNITS, 18, options), '1,234.56789', inspect(options));
  const bare = Object.assign(Object.create(null), { places: 2, group: false });
  assert.equal(formatAmount(UNITS, 18, bare), '1234.56');
});

test('options that are not a plain object are a TypeError (F4)', () => {
  class Options { places = 2; }
  const refused = [
    null, [], [2], () => {}, new Map([['places', 2]]), new Date(0), new Options(), Object.create({}),
    Object.setPrototypeOf([], null), Object.setPrototypeOf([], Object.prototype),
    Object.create({ places: 2 }), 'places', 2, 2n, true, Symbol('places'), new String('places'),
  ];
  for (const options of refused) assert.throws(() => formatAmount(UNITS, 18, options), TypeError, inspect(options));
});

test('a key that is not places or group is a TypeError, whatever its value (F4)', () => {
  for (const options of [{ digits: 2 }, { digits: undefined }, { places: 2, Places: 2 }, { '': 1 }, { 0: 1 }]) {
    assert.throws(() => formatAmount(UNITS, 18, options), TypeError, inspect(options));
  }
});

test('only own enumerable string keys count (F4)', () => {
  const symbol = { [Symbol('digits')]: 2, places: 2 };
  assert.equal(formatAmount(UNITS, 18, symbol), '1,234.56');
  const hidden = Object.defineProperties({}, { digits: { value: 2 }, places: { value: 0 }, group: { value: 'no' } });
  assert.equal(formatAmount(UNITS, 18, hidden), '1,234.56789');

  // Keys every object inherits must not count either.
  const inherited = { places: 0, group: false, digits: 2 };
  let texts;
  try {
    Object.assign(Object.prototype, inherited);
    texts = [formatAmount(UNITS, 18), formatAmount(UNITS, 18, {}), formatAmount(UNITS, 18, { places: 2 })];
  } finally {
    for (const key of Object.keys(inherited)) delete Object.prototype[key];
  }
  assert.deepEqual(texts, ['1,234.56789', '1,234.56789', '1,234.56']);
});

test('places is an integer from 0 to decimals (F5)', () => {
  for (const places of ['2', 2n, 1.5, NaN, Infinity, null, true, [2], new Number(2)]) {
    assert.throws(() => formatAmount(UNITS, 18, { places }), TypeError, inspect(places));
  }
  for (const places of [-1, 19, 1e9]) {
    assert.throws(() => formatAmount(UNITS, 18, { places }), RangeError, inspect(places));
  }
  assert.throws(() => formatAmount(7n, 0, { places: 1 }), RangeError);
  assert.equal(formatAmount(7n, 0, { places: 0 }), '7');
  assert.equal(formatAmount(1999n, 3, { places: -0 }), '1');
  assert.equal(formatAmount(1999n, 3, { places: 3 }), '1.999');
});

test('group is true or false (F6)', () => {
  for (const group of [0, 1, 'true', 'false', '', null, NaN, {}, new Boolean(true)]) {
    assert.throws(() => formatAmount(UNITS, 18, { group }), TypeError, inspect(group));
  }
  assert.equal(formatAmount(UNITS, 18, { group: true }), '1,234.56789');
  assert.equal(formatAmount(UNITS, 18, { group: false }), '1234.56789');
});

test('commas go between groups of three in the whole part, and nowhere else (F7)', () => {
  const wholes = [[0n, '0'], [999n, '999'], [1000n, '1,000'], [12345n, '12,345'], [999999n, '999,999'],
    [1000000n, '1,000,000'], [1234567890n, '1,234,567,890']];
  for (const [whole, text] of wholes) {
    assert.equal(formatAmount(whole, 0), text);
    assert.equal(formatAmount(whole, 0, { group: false }), String(whole));
    assert.equal(formatAmount(whole * 10000000n + 1234567n, 7), `${text}.1234567`);
  }
});

test('the fraction is cut, never rounded, and loses the zeros at its end (F7)', () => {
  assert.equal(formatAmount(999999999999999999n, 18, { places: 17 }), '0.99999999999999999');
  assert.equal(formatAmount(1999999999999999999n, 18, { places: 0 }), '1');
  assert.equal(formatAmount(1995n, 3, { places: 2 }), '1.99');
  assert.equal(formatAmount(1200900n, 6, { places: 3 }), '1.2');
  assert.equal(formatAmount(1000900n, 6, { places: 3 }), '1');
  assert.equal(formatAmount(1000000n, 6), '1');
  assert.equal(formatAmount(10n, 2), '0.1');
  assert.equal(formatAmount(1n, 2), '0.01');
  assert.equal(formatAmount(100100n, 3), '100.1');
});

test('dust is "<" and the smallest amount the places can show (F8)', () => {
  const step = 10n ** 16n; // 0.01 at 18 decimals
  assert.equal(formatAmount(step - 1n, 18, { places: 2 }), '<0.01');
  assert.equal(formatAmount(step, 18, { places: 2 }), '0.01');
  assert.equal(formatAmount(10n ** 18n - 1n, 18, { places: 0 }), '<1');
  assert.equal(formatAmount(10n ** 18n, 18, { places: 0 }), '1');
  assert.equal(formatAmount(9n, 18, { places: 17 }), '<0.00000000000000001');
  assert.equal(formatAmount(9n, 36, { places: 35, group: false }), `<0.${'0'.repeat(34)}1`);
  assert.equal(formatAmount(1n, 18), '0.000000000000000001');
  assert.throws(() => parseAmount('<0.01', 18), RangeError);
});

test('zero is "0" and never dust, at every decimals and places (F7, F8)', () => {
  for (let decimals = 0; decimals <= 36; decimals += 1) {
    for (let places = 0; places <= decimals; places += 1) assert.equal(formatAmount(0n, decimals, { places }), '0');
  }
});

test('the arguments are left as they were, and the answer does not change (B4)', () => {
  const options = Object.freeze({ places: 2, group: false });
  assert.equal(formatAmount(UNITS, 18, options), '1234.56');
  assert.equal(formatAmount(UNITS, 18, options), '1234.56');
  assert.deepEqual(options, { places: 2, group: false });
});

test('nothing global is changed: the last match of a regular expression stays as it was (B4)', () => {
  const calls = [
    () => formatAmount(UNITS, 18),
    () => formatAmount(UNITS, 18, { places: 2, group: false }),
    () => formatAmount(1000n, 3),
    () => formatAmount(1n, 18, { places: 2 }),
  ];
  for (const call of calls) {
    /probe/.test('probe');
    call();
    assert.equal(RegExp.lastMatch, 'probe');
  }
});

test('an option behind an accessor is read once: the value checked is the value used (F5, F6)', () => {
  const reads = { places: 0, group: 0 };
  const options = {
    get places() { reads.places += 1; return reads.places === 1 ? 2 : 99; },
    get group() { reads.group += 1; return reads.group === 1 ? false : 'no'; },
  };
  assert.equal(formatAmount(UNITS, 18, options), '1234.56');
  assert.deepEqual(reads, { places: 1, group: 1 });
});

test('nothing is lost: the text reads back to the same amount, in groups or plain (T1)', () => {
  for (const units of amounts(200)) {
    for (let decimals = 0; decimals <= 36; decimals += 1) {
      for (const group of [true, false]) {
        const text = formatAmount(units, decimals, { group });
        if (parseAmount(text, decimals) !== units) assert.fail(`${units} at ${decimals} decimals is written ${text}`);
      }
    }
  }
});

test('nothing is invented: at any places the text is not above the amount, and under one step below (T2)', () => {
  for (const units of amounts(40)) {
    for (let decimals = 0; decimals <= 36; decimals += 1) {
      for (let places = 0; places <= decimals; places += 1) {
        const step = 10n ** BigInt(decimals - places);
        const text = formatAmount(units, decimals, { places });
        const shown = text.startsWith('<') ? 0n : parseAmount(text, decimals);
        const dust = text.startsWith('<') && units > 0n && parseAmount(text.slice(1), decimals) === step;
        const exact = shown <= units && units - shown < step;
        if (!exact || (shown === 0n && units > 0n && !dust)) {
          assert.fail(`${units} at ${decimals} decimals and ${places} places is written ${text}`);
        }
      }
    }
  }
});
