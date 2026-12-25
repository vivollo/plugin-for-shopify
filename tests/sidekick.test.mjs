import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';

import {createTools} from '../extensions/vivollo-sidekick/src/tools.js';

/* The Sidekick tools: what they read, what they say, and Shopify's limits on both. */

const file = (path) => readFileSync(new URL(`../extensions/vivollo-sidekick/${path}`, import.meta.url), 'utf8');

const metric = (value, more = {}) => ({status: 'ok', value, previous: value, delta: 0.165, delta_kind: 'relative', unit: 'count', ...more});
const withheld = {status: 'withheld', value: null, previous: null, delta: null, delta_kind: null, unit: 'currency', orders: null};
const ANSWERS = {
  '/overview': {
    currency: 'EUR',
    metrics: {
      conversations: metric(1284),
      automation_rate: metric(0.82, {delta: 4, delta_kind: 'points', unit: 'ratio'}),
      handovers: metric(231, {delta: null}),
      revenue_direct: metric(420050, {unit: 'currency', previous: null, orders: 37}),
      revenue_assisted: withheld,
    },
    live: {handovers_pending: {count: 3, oldest_at: null}},
  },
  '/reports': {
    satisfaction: {value: 86.4},
    topics: {rows: Array.from({length: 6}, (_, index) => ({id: String(index), label: `Topic ${index}`, count: 9 - index}))},
    best_sellers: [{id: 'p1', title: 'Bora Raincoat', orders: 9}],
  },
  '/knowledge/questions': Array.from({length: 40}, (_, index) => ({id: String(index), question: 'q'.repeat(900), conversations: 40 - index, last_asked_at: '2026-12-24T17:42:00Z'})),
};

function toolsOn(answers = ANSWERS, status = 200) {
  const asked = [];
  const fetcher = async (url, {headers}) => {
    asked.push({url, authorization: headers.Authorization});

    return {ok: status === 200, status, json: async () => ({data: answers[new URL(url).pathname.replace('/embedded/v1', '')]})};
  };

  return {asked, tools: createTools({idToken: async () => 'token', fetcher})};
}

test('the report asks for the period named, with the store\'s own token', async () => {
  const {asked, tools} = toolsOn();
  await tools.get_chat_report({period: '7d'});

  assert.deepEqual(asked, [
    {url: 'https://api.vivollo.com/embedded/v1/overview?period=7d', authorization: 'Bearer token'},
    {url: 'https://api.vivollo.com/embedded/v1/reports?period=7d', authorization: 'Bearer token'},
  ]);
});

test('a period there is none of is the last 30 days', async () => {
  const {asked, tools} = toolsOn();
  await tools.get_chat_report({period: '30d&x=1'});
  await tools.get_chat_report();

  assert.ok(asked.every(({url}) => url.endsWith('?period=30d')));
});

test('the report is a summary, and what is held back is null', async () => {
  const {results: [report]} = await toolsOn().tools.get_chat_report({});

  assert.deepEqual(report.conversations, {value: 1284, unit: 'count', previous: 1284, change: '+17%'});
  assert.equal(report.solved_without_staff.change, '+4 points');
  assert.equal(report.handed_to_staff.change, null);
  // 420050 minor units are 4,200.50 euros.
  assert.deepEqual(report.sales_from_assistant, {value: 4200.5, unit: 'EUR', previous: null, change: '+17%', orders: 37});
  assert.equal(report.sales_helped_by_assistant, null);
  assert.equal(report.asked_about.length, 5);
  assert.deepEqual(report.waiting_for_a_reply_now, {customers: 3, url: 'app://conversations'});
});

test('an API that refuses is an answer without results, never a throw', async () => {
  const quiet = console.error;
  console.error = () => {};
  const {tools} = toolsOn(ANSWERS, 403);

  for (const run of Object.values(tools)) {
    const answer = await run({});
    assert.deepEqual(answer.results, []);
    assert.ok(answer.error);
  }
  console.error = quiet;
});

test('answers stay under Shopify\'s 4,000 tokens', async () => {
  const {tools} = toolsOn();

  for (const run of Object.values(tools)) {
    assert.ok(JSON.stringify(await run({})).length < 8000);
  }
});

test('every tool declared is registered, within Shopify\'s limits', () => {
  const declared = JSON.parse(file('tools.json'));

  assert.deepEqual(declared.map(({name}) => name), Object.keys(toolsOn().tools));
  for (const {name, description} of declared) {
    assert.ok(name.length <= 64 && description.length <= 512, name);
  }
  assert.ok(file('instructions.md').length < 2048 * 3);
});
