import {animateOffer, watchCampaigns} from './pricing-offer.mjs';

const $ = id => document.getElementById(id);
const format = new Intl.NumberFormat('id-ID', {maximumFractionDigits: 2});
const rp = amount => 'Rp' + format.format(amount);
const pct = tier => 100 * tier.bonusIdr / tier.amount;
const jakarta = new Intl.DateTimeFormat('en-GB', {dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta'});
function el(tag, text, className) {
  const node = document.createElement(tag);
  node.textContent = text ?? '';
  if (className) node.className = className;
  return node;
}
function option(select, value, label) {
  const item = el('option', label);
  item.value = value;
  select.append(item);
}

if (location.pathname === '/') {
  const request = async path => {
    const response = await fetch('/api/public/' + path);
    if (!response.ok) throw Error('Unable to load ' + path);
    return response.json();
  };
  const tierSelect = $('inflora-price-tier');
  let campaigns = [], pricing, animation;
  function renderPrices() {
    if (!pricing) return;
    const host = $('inflora-model-prices');
    const search = $('inflora-model-search').value.trim().toLowerCase();
    const family = $('inflora-model-family').value;
    const ratio = Number(tierSelect.value) || 1;
    host.replaceChildren();
    for (const model of pricing.models) {
      if (/saycol/i.test([model.name, model.id, model.family].join(' '))) continue;
      if ((family && model.family !== family) || ![model.name, model.id].some(x => x.toLowerCase().includes(search))) continue;
      const card = el('article', null, 'promo-card');
      card.append(el('h3', model.name), el('p', model.family + ' · ' + model.modality + ' · ' + model.availability));
      if (model.maxIn) card.append(el('p', 'Maximum input ' + format.format(model.maxIn) + ' tokens'));
      for (const [label, rate] of [['Input', model.input], ['Output', model.output], ['Cached input', model.cachedInput]]) {
        if (rate == null) continue;
        const standard = rate / 1e6 * pricing.idrPerCredit;
        card.append(el('p', label + ' · ' + rp(standard) + ' / ' + model.unit));
        if (ratio > 1) card.append(el('p', 'Effective cost ' + rp(standard / ratio) + ' / ' + model.unit));
      }
      host.append(card);
    }
    if (!host.children.length) host.append(el('p', 'No matching available models.'));
  }
  for (const id of ['inflora-model-search', 'inflora-model-family', 'inflora-price-tier']) $(id).addEventListener('input', renderPrices);
  function renderCampaigns() {
    const host = $('promotions');
    host.replaceChildren();
    tierSelect.replaceChildren();
    option(tierSelect, 1, 'Standard pricing');
    const now = Date.now();
    for (const campaign of campaigns.filter(c => !c.ends || Date.parse(c.ends) > now)) {
      const panel = el('section', null, 'window');
      panel.append(el('div', campaign.name.toUpperCase(), 'bar'));
      const inside = el('div', null, 'inside');
      const max = Math.max(...campaign.packages.map(pct));
      const ticket = el('div', null, 'promo-ticket');
      const marquee = el('div', null, 'kp-marquee'), track = el('div', null, 'kp-track');
      const message = campaign.name + ' · Up to ' + format.format(max) + '% extra credit';
      const duplicate = el('span', message);
      duplicate.setAttribute('aria-hidden', 'true');
      track.append(el('span', message), duplicate);
      marquee.append(track);
      const counter = el('strong'), meter = el('progress'), pause = el('button');
      counter.setAttribute('aria-hidden', 'true');
      meter.setAttribute('aria-hidden', 'true');
      pause.type = 'button';
      meter.max = max;
      const frame = tier => {
        counter.textContent = '+' + format.format(pct(tier)) + '% · ' + rp(tier.totalIdr) + ' credit';
        meter.value = pct(tier);
      };
      frame(campaign.packages.find(tier => pct(tier) === max));
      animation.push(animateOffer({host: panel, button: pause, tiers: () => campaign.packages, render: frame}));
      ticket.append(marquee, counter, meter, pause);
      ticket.append(el('h2', 'Get up to ' + format.format(max) + '% extra AI credits.'), el('p', campaign.description));
      if (campaign.audience === 'first') ticket.append(el('p', 'First deposit only'));
      if (campaign.audience === 'returning') ticket.append(el('p', 'For returning depositors'));
      if (campaign.starts) ticket.append(el('p', 'Starts ' + jakarta.format(new Date(campaign.starts)) + ' WIB'));
      if (campaign.ends) {
        const end = new Date(campaign.ends), countdown = el('span');
        ticket.append(el('p', 'Ends ' + jakarta.format(end) + ' WIB'), countdown);
        const tick = () => {
          if (!countdown.isConnected) return;
          const mins = Math.ceil((end.getTime() - Date.now()) / 60000);
          if (mins <= 0) { countdown.textContent = 'Offer ended'; return; }
          countdown.textContent = Math.floor(mins / 60) + 'h ' + (mins % 60) + 'm remaining';
          setTimeout(tick, 1000);
        };
        setTimeout(tick, 0);
      }
      const cards = el('div', null, 'promo-cards');
      for (const tier of campaign.packages) {
        const best = pct(tier) === max;
        const card = el('article', null, 'promo-card' + (best || tier.featured ? ' featured' : ''));
        if (best || tier.featured) card.append(el('small', best ? 'Maximum bonus' : 'Featured package'));
        card.append(el('h3', rp(tier.amount)), el('strong', '+' + format.format(pct(tier)) + '%', 'rate'),
          el('p', '+' + rp(tier.bonusIdr) + ' bonus'), el('p', rp(tier.totalIdr) + ' total credit'));
        const link = el('a', 'Choose top-up', 'btn primary');
        link.href = '/dashboard?deposit=' + tier.amount + '#top-up';
        card.append(link);
        cards.append(card);
        option(tierSelect, tier.totalIdr / tier.amount, campaign.name + ' · ' + rp(tier.amount));
      }
      inside.append(ticket, cards, el('p', 'Eligibility is checked at checkout.'));
      panel.append(inside);
      host.append(panel);
    }
    host.hidden = !host.children.length;
    $('inflora-nav').hidden = host.hidden;
    $('inflora-compare').hidden = host.hidden;
    renderPrices();
  }
  animation = [];
  watchCampaigns('landing', data => {
    if (JSON.stringify(data) === JSON.stringify(campaigns)) return;
    for (const dispose of animation.splice(0)) dispose();
    campaigns = data;
    renderCampaigns();
  });
  request('pricing').then(data => {
    pricing = data;
    for (const family of [...new Set(pricing.models.map(model => model.family))].sort()) option($('inflora-model-family'), family, family);
    $('inflora-pricing').hidden = false;
    renderPrices();
  }).catch(() => {});
}
