/**
 * The merchant's own figures for Sidekick, read from the Vivollo API the embedded app reads
 * (`/embedded/v1`). The API is not on the app's domain, so Shopify's token is sent by hand;
 * it names the store, and the API answers for no other.
 *
 * Read only. Every answer is a short summary with the app page that has the rest.
 */
const API = 'https://api.vivollo.com/embedded/v1';

const PERIODS = ['7d', '30d', '90d'];

/** Sidekick skips a tool that is slow; an answer later than this is no use to it. */
const TIMEOUT_MS = 5000;

/** Enough to name what matters, far under Sidekick's 4,000 tokens an answer. */
const ROWS = 5;
const QUESTIONS = 10;
const QUESTION_LENGTH = 200;

const UNAVAILABLE = {
  results: [],
  error: 'Vivollo could not be read right now. The merchant can open the app instead.',
  url: 'app://',
};

/** @param {{idToken: () => Promise<string>, fetcher?: typeof fetch}} host */
export function createTools({idToken, fetcher = (...request) => fetch(...request)}) {
  const read = async (path) => {
    const response = await fetcher(`${API}${path}`, {
      headers: {Accept: 'application/json', Authorization: `Bearer ${await idToken()}`},
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    if (!response.ok) {
      throw new Error(`Vivollo answered ${response.status}`);
    }

    return (await response.json()).data;
  };

  const answering = (run) => async (input) => {
    try {
      return await run(input ?? {});
    } catch (error) {
      console.error('Vivollo tool failed', error);
      return UNAVAILABLE;
    }
  };

  return {
    get_chat_report: answering(async ({period}) => {
      const days = PERIODS.includes(period) ? period : '30d';
      const [overview, detail] = await Promise.all([
        read(`/overview?period=${days}`),
        read(`/reports?period=${days}`),
      ]);

      return {results: [chatReport(days, overview, detail)]};
    }),

    get_unanswered_questions: answering(async () => ({
      results: (await read('/knowledge/questions')).slice(0, QUESTIONS).map((row) => ({
        question: String(row.question).slice(0, QUESTION_LENGTH),
        conversations: row.conversations,
        last_asked_at: row.last_asked_at,
        url: 'app://assistant',
      })),
    })),
  };
}

function chatReport(period, overview, detail) {
  const {metrics, live} = overview;

  return {
    period,
    url: 'app://revenue',
    conversations: figure(metrics.conversations),
    solved_without_staff: figure(metrics.automation_rate),
    handed_to_staff: figure(metrics.handovers),
    sales_from_assistant: money(metrics.revenue_direct, overview.currency),
    sales_helped_by_assistant: money(metrics.revenue_assisted, overview.currency),
    satisfaction_percent: detail.satisfaction.value,
    asked_about: detail.topics.rows
      .slice(0, ROWS)
      .map(({label, count}) => ({topic: label, conversations: count})),
    best_sellers_in_chat: detail.best_sellers
      .slice(0, ROWS)
      .map(({title, orders}) => ({product: title, orders})),
    waiting_for_a_reply_now: {customers: live.handovers_pending.count, url: 'app://conversations'},
  };
}

/** A figure the API holds back (the plan, or too little data) is null, never zero. */
function figure(metric) {
  if (metric?.status !== 'ok' || metric.value === null) return null;

  return {
    value: metric.value,
    unit: metric.unit,
    previous: metric.previous,
    change: change(metric),
  };
}

/** Money arrives in minor units; every currency a store settles in here has two digits. */
function money(metric, currency) {
  const known = figure(metric);
  if (known === null) return null;

  return {
    ...known,
    value: known.value / 100,
    previous: known.previous === null ? null : known.previous / 100,
    unit: currency,
    orders: metric.orders ?? null,
  };
}

/** `delta` as the merchant reads it: "+17%" of the last period, or "+4 points". */
function change({delta, delta_kind: kind}) {
  if (delta === null || delta === undefined) return null;

  const size = kind === 'points' ? Math.round(delta) : Math.round(delta * 100);

  return `${size > 0 ? '+' : ''}${size}${kind === 'points' ? ' points' : '%'}`;
}
