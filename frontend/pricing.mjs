import {animateOffer, publicData, quote, watchCampaigns} from './pricing-offer.mjs';

const $ = id => document.getElementById(id);
const rp = value => 'Rp' + new Intl.NumberFormat('id-ID', {maximumFractionDigits: 4}).format(value);
const percentage = fraction => new Intl.NumberFormat('en', {maximumFractionDigits: 2, style: 'percent'}).format(fraction);
let catalog, entries = [], selected;

function draw() {
  if (!catalog) return;
  const body = $('kp-rows');
  body.replaceChildren();
  const search = $('kp-search').value.trim().toLowerCase();
  const provider = $('kp-provider').value;
  const sort = $('kp-sort').value;
  const factor = selected ? quote(selected.tier).factor : 1;
  const models = catalog.models.filter(model => (!provider || model.family === provider)
    && [model.id, model.name, model.family].join(' ').toLowerCase().includes(search));
  if (sort) models.sort((a, b) => a[sort] - b[sort]);
  for (const model of models) {
    const row = body.insertRow();
    row.insertCell().textContent = model.name === model.id ? model.id : model.name + ' / ' + model.id;
    row.insertCell().textContent = model.family;
    for (const rate of [model.input, model.output]) {
      const cell = row.insertCell();
      cell.className = 'num';
      const standard = rate * catalog.idrPerCredit / 1e6;
      cell.textContent = rp(standard);
      if (selected) {
        const effective = document.createElement('small');
        effective.textContent = rp(standard * factor) + ' effective';
        cell.append(effective);
      }
    }
  }
  $('kp-status').textContent = models.length ? models.length + ' published models'
    : catalog.models.length ? 'No matching published models.' : 'No published models are available.';
  $('kp-effective-note').hidden = !selected;
}

function select(entry) {
  selected = entry;
  for (const item of entries) item.button.setAttribute('aria-pressed', String(item === entry));
  const receipt = $('kp-receipt');
  receipt.replaceChildren();
  if (entry) {
    const {amount, bonus, total, factor} = quote(entry.tier);
    for (const [label, value] of [['Deposit', rp(amount)], ['Extra credit', rp(bonus)],
      ['Total credit', rp(total)], ['Effective savings', percentage(1 - factor)]]) {
      const row = document.createElement('div'), title = document.createElement('span'), detail = document.createElement('b');
      title.textContent = label;
      detail.textContent = value;
      row.append(title, detail);
      receipt.append(row);
    }
    $('kp-terms').textContent = [entry.campaign.audience === 'first' ? 'First deposit only.' :
      entry.campaign.audience === 'returning' ? 'For returning depositors.' : '',
      'Eligibility is checked at checkout.'].filter(Boolean).join(' ');
    $('kp-checkout').href = '/dashboard?deposit=' + amount + '#top-up';
  }
  draw();
}

function showFrame({tier}) {
  const fraction = tier.bonusIdr / tier.amount;
  $('kp-animated').textContent = '+' + percentage(fraction);
  $('kp-animated-text').textContent = rp(tier.amount) + ' → ' + rp(tier.totalIdr) + ' credit';
  $('kp-meter').style.width = Math.min(100, fraction * 100) + '%';
}

animateOffer({host: document.body, button: $('kp-pause'), tiers: () => entries, render: showFrame});
watchCampaigns('pricing', campaigns => {
  const old = selected;
  entries = [];
  $('kp-tiers').replaceChildren();
  for (const campaign of campaigns) {
    for (const tier of campaign.packages) {
      const button = document.createElement('button'), bonus = document.createElement('strong');
      const entry = {campaign, tier, button};
      bonus.textContent = '+' + percentage(tier.bonusIdr / tier.amount);
      button.type = 'button';
      button.append(rp(tier.amount), bonus, rp(tier.totalIdr) + ' credit');
      if (campaigns.length > 1) button.append(' · ' + campaign.name);
      button.onclick = () => select(entry);
      $('kp-tiers').append(button);
      entries.push(entry);
    }
  }
  const best = entries.reduce((max, item) => !max ||
    item.tier.bonusIdr / item.tier.amount > max.tier.bonusIdr / max.tier.amount ? item : max, null);
  for (const id of ['kp-marquee', 'kp-ticket', 'offers']) $(id).hidden = !best;
  if (best) {
    const message = best.campaign.name + ' · Up to ' + percentage(best.tier.bonusIdr / best.tier.amount) + ' extra credit';
    $('kp-name').textContent = message;
    $('kp-description').textContent = best.campaign.description;
    $('kp-message').textContent = $('kp-repeat').textContent = message;
    showFrame(best);
  }
  select(entries.find(entry => entry.campaign.code === old?.campaign.code && entry.tier.amount === old.tier.amount) ?? best);
});

for (const id of ['kp-search', 'kp-provider', 'kp-sort']) $(id).addEventListener('input', draw);
try {
  const data = await publicData('pricing');
  if (!Array.isArray(data.models) || !Number.isFinite(data.idrPerCredit) || data.idrPerCredit <= 0) throw Error('Invalid catalog');
  catalog = data;
  for (const family of [...new Set(data.models.map(model => model.family))].sort()) {
    $('kp-provider').add(new Option(family, family));
  }
  draw();
} catch {
  $('kp-status').textContent = 'Published pricing is temporarily unavailable. Reload to retry.';
}
