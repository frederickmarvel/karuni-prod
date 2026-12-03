import test from 'node:test';
import assert from 'node:assert/strict';
import {benefit, seed} from '../lib/promotions.mjs';
import {quote} from '../public/pricing-offer.mjs';

test('published tier benefits and effective model discounts use the backend amounts', () => {
  const offers = seed.tiers.map(({amount}) => quote({amount, ...benefit(seed, amount)}));
  assert.deepEqual(offers.map(offer => offer.total), [10100, 25750, 52500, 110000, 280000, 575000, 1200000]);
  assert.deepEqual(offers.at(-1), {amount: 1000000, bonus: 200000, total: 1200000, factor: 5 / 6});
});
