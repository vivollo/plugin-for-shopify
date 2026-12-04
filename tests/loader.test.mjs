/*
 * The storefront loader (extensions/vivollo-chat-widget/assets/loader.js), run as Shopify
 * serves it: a classic script in a page. A small fake window/document stands in for the
 * browser so the suite needs nothing beyond Node (`npm test`).
 *
 * Kept outside the extension on purpose: a theme app extension may hold only assets/,
 * blocks/, locales/ and snippets/, and the CLI refuses to deploy any other folder.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const SOURCE = readFileSync(
  new URL("../extensions/vivollo-chat-widget/assets/loader.js", import.meta.url),
  "utf8"
);

const WIDGET = {
  script: "https://cdn.vivollo.com/widget/v2/widget.js",
  tenant_id: "tenant-1",
  channel_id: "42",
};

const CONTEXT = JSON.stringify({
  v: 1,
  shop: "acme.myshopify.com",
  page_type: "product",
  product_id: "123",
  variant_id: "456",
  customer_id: null,
  country: "US",
  language: "en",
  root: "/",
});

/** A page the loader can run in, and what it did there. */
function page({ readyState = "loading", answer = { status: 200, body: WIDGET }, context = CONTEXT, shopifyShop, idle = false } = {}) {
  const requests = [];
  const appended = [];
  const listeners = {};

  const document = {
    readyState,
    head: { appendChild: (node) => appended.push(node) },
    body: { appendChild: (node) => appended.push(node) },
    getElementById: (id) => (id === "vivollo-storefront" && context !== null ? { textContent: context } : null),
    querySelector: (selector) =>
      selector === "script[data-vivollo-chat-widget]"
        ? appended.find((node) => "data-vivollo-chat-widget" in node.attributes) ?? null
        : null,
    createElement: (tag) => ({
      tag,
      attributes: {},
      setAttribute(name, value) {
        this.attributes[name] = value;
      },
    }),
  };

  const window = {
    location: { hostname: "shop.example.com" },
    URL,
    setTimeout: (fn) => setTimeout(fn, 0),
    addEventListener: (type, fn) => {
      (listeners[type] ??= []).push(fn);
    },
    fetch: (url, init) => {
      requests.push({ url: new URL(url), init });
      return Promise.resolve({
        status: answer.status,
        json: () => Promise.resolve(answer.body),
      });
    },
  };
  if (idle) {
    window.requestIdleCallback = (fn, options) => {
      window.idleOptions = options;
      setTimeout(fn, 0);
    };
  }
  if (shopifyShop) {
    window.Shopify = { shop: shopifyShop };
  }

  const context_ = vm.createContext({ window, document, JSON, String, encodeURIComponent });
  const run = () => vm.runInContext(SOURCE, context_);
  const fire = async (type) => {
    document.readyState = "complete";
    (listeners[type] ?? []).forEach((fn) => fn());
    await settle();
  };

  return { window, document, requests, appended, run, fire };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

test("asks nothing before the page's load event", async () => {
  const p = page();
  p.run();
  await settle();
  assert.equal(p.requests.length, 0);

  await p.fire("load");
  assert.equal(p.requests.length, 1);
});

test("asks once, naming the host, the shop and the chat block", async () => {
  const p = page({ readyState: "complete", idle: true });
  p.run();
  await settle();

  assert.equal(p.requests.length, 1);
  const { url, init } = p.requests[0];
  assert.equal(url.origin + url.pathname, "https://api.vivollo.com/storefront/v1/shopify/widget");
  assert.equal(url.searchParams.get("host"), "shop.example.com");
  assert.equal(url.searchParams.get("shop"), "acme.myshopify.com");
  assert.equal(url.searchParams.get("block"), "chat");
  assert.equal(url.searchParams.has("preview"), false);
  assert.equal(init.credentials, "omit");
  assert.equal(init.referrerPolicy, "origin");
  assert.equal(p.window.idleOptions.timeout, 3000);
});

test("adds the widget from the CDN with consent-gated tracking", async () => {
  const p = page({ readyState: "complete" });
  p.run();
  await settle();

  assert.equal(p.appended.length, 1);
  const script = p.appended[0];
  const src = new URL(script.src);
  assert.equal(script.tag, "script");
  assert.equal(script.async, true);
  assert.ok("data-vivollo-chat-widget" in script.attributes);
  assert.equal(src.origin + src.pathname, WIDGET.script);
  assert.equal(src.searchParams.get("tenantId"), "tenant-1");
  assert.equal(src.searchParams.get("channelId"), "42");
  assert.equal(src.searchParams.get("tracking"), "false");
  assert.equal(src.searchParams.get("trackingConsent"), "1");
});

test("refuses a script from anywhere but /widget/ on the Vivollo CDN", async () => {
  for (const script of [
    "https://evil.example.com/widget.js",
    "http://cdn.vivollo.com/widget/v2/widget.js",
    "https://cdn.vivollo.com.evil.example/widget.js",
    "https://cdn.vivollo.com/uploads/evil.js",
    "javascript:alert(1)",
    "not a url",
  ]) {
    const p = page({ readyState: "complete", answer: { status: 200, body: { ...WIDGET, script } } });
    p.run();
    await settle();
    assert.equal(p.appended.length, 0, script);
  }
});

test("marks the theme editor and theme previews as a preview", async () => {
  for (const shopify of [{ designMode: true }, { theme: { role: "unpublished" } }, { theme: { role: "development" } }]) {
    const p = page({ readyState: "complete" });
    p.window.Shopify = shopify;
    p.run();
    await settle();
    assert.equal(p.requests[0].url.searchParams.get("preview"), "1", JSON.stringify(shopify));
  }

  const live = page({ readyState: "complete" });
  live.window.Shopify = { designMode: false, theme: { role: "main" } };
  live.run();
  await settle();
  assert.equal(live.requests[0].url.searchParams.has("preview"), false);
});

test("refuses ids that are not plain ids", async () => {
  const p = page({ readyState: "complete", answer: { status: 200, body: { ...WIDGET, channel_id: '"><img src=x>' } } });
  p.run();
  await settle();
  assert.equal(p.appended.length, 0);
});

test("leaves the page as it was when the API answers 204 or fails", async () => {
  const empty = page({ readyState: "complete", answer: { status: 204, body: null } });
  empty.run();
  await settle();
  assert.equal(empty.requests.length, 1);
  assert.equal(empty.appended.length, 0);

  const down = page({ readyState: "complete" });
  down.window.fetch = () => Promise.reject(new TypeError("Failed to fetch"));
  down.run();
  await settle();
  assert.equal(down.appended.length, 0);
});

test("a second copy of the loader does nothing", async () => {
  const p = page({ readyState: "complete" });
  p.run();
  p.run();
  await settle();
  assert.equal(p.requests.length, 1);
  assert.equal(p.appended.length, 1);
});

test("a widget already on the page wins", async () => {
  const p = page({ readyState: "complete" });
  p.window.Vivollo = {};
  p.run();
  await settle();
  assert.equal(p.requests.length, 0);
  assert.equal(p.appended.length, 0);
});

test("falls back to Shopify.shop, and drops a shop that is not a myshopify domain", async () => {
  const fallback = page({ readyState: "complete", context: "{not json", shopifyShop: "acme.myshopify.com" });
  fallback.run();
  await settle();
  assert.equal(fallback.requests[0].url.searchParams.get("shop"), "acme.myshopify.com");

  const foreign = page({ readyState: "complete", context: JSON.stringify({ shop: "evil.example.com" }) });
  foreign.run();
  await settle();
  assert.equal(foreign.requests[0].url.searchParams.has("shop"), false);
  assert.equal(foreign.requests[0].url.searchParams.get("block"), "chat");
});

test("stays within the 10 KB a theme app extension script should weigh", () => {
  assert.ok(Buffer.byteLength(SOURCE) <= 10 * 1024, `${Buffer.byteLength(SOURCE)} bytes`);
});

test("is ES5: it parses as a script with no let, const, arrows or template literals", () => {
  assert.doesNotThrow(() => new vm.Script(SOURCE));
  const code = SOURCE.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  assert.doesNotMatch(code, /\b(let|const|class)\s|=>|`/);
});
