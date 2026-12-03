import {test} from 'node:test';
import assert from 'node:assert/strict';
import {benefit, configuration, effectiveStatus, hasAward, publicCampaign, seed, simulate} from '../lib/promotions.mjs';
import {idrToMicroCredits} from '../lib/payments/money.mjs';

test('Inflora tiers, exact award, threshold matching, fixed bonuses and cap', () => {
  const config = configuration(seed);
  assert.deepEqual(config.tiers.map(({amount}) => benefit(config, amount).bonusIdr), [100,750,2500,10000,30000,75000,200000]);
  assert.equal(benefit(config, 275000), null);
  assert.equal(hasAward(configuration({...config,cap:0})),false);
  const next = configuration({...config, match:'threshold', cap:25000});
  assert.deepEqual(benefit(next, 275000), {tier:250000, bonusIdr:25000});
  assert.deepEqual(benefit(next, 10001), {tier:10000, bonusIdr:100});
  const fixed = configuration({...next, tiers:[{amount:10000,bps:null,fixed:330,featured:true}]});
  assert.deepEqual(benefit(fixed, 12345), {tier:10000, bonusIdr:330});
  assert.equal(idrToMicroCredits(330, '2.75'), 120000000);
  assert.equal(idrToMicroCredits(1, '3'), 333333);
});

test('Campaign validates duplicates, invalid values and time windows', () => {
  const tier = seed.tiers[0];
  for (const tiers of [[tier,tier],[{...tier,amount:999}],[{...tier,bps:10001}],[{...tier,bps:100.01}]]) {
    assert.throws(() => configuration({...seed,tiers}), {code:400});
  }
  const config = configuration({...seed,starts:'2026-12-02T10:00+07:00',ends:'2026-12-02T11:00+07:00'});
  assert.equal(config.starts, '2026-12-02T03:00:00.000Z');
  const row = {status:'scheduled',config};
  assert.equal(effectiveStatus(row, Date.parse('2026-12-02T02:59Z')), 'scheduled');
  assert.equal(effectiveStatus(row, Date.parse('2026-12-02T03:00Z')), 'active');
  assert.equal(effectiveStatus(row, Date.parse('2026-12-02T04:00Z')), 'expired');
  assert.equal(effectiveStatus({...row,status:'paused'}, Date.parse('2026-12-02T03:00Z')), 'paused');
  const output = publicCampaign(row);
  assert.equal(output.packages.length,7);
  assert.equal('internalDescription' in output,false);
  assert.equal('budget' in output,false);
});

test('Planning assumptions reproduce the seven launch examples', () => {
  const rows = simulate(configuration(seed));
  assert.deepEqual(rows.map(t => t.hpp),[294,749,1528,3201,8148,16733,34920]);
  assert.deepEqual(rows.map(t => t.contribution),[9606,24001,47972,95799,239352,478267,955080]);
  assert.equal(simulate(seed,{tokenCostIdrPerMillion:100}).at(-1).hpp,1200);
  assert.throws(() => simulate(seed,{feeBps:-1}),{code:400});
});
