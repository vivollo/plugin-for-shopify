/*
 * Vivollo storefront loader (Shopify app embed `chat`).
 *
 * Shopify adds this file to the page only while the merchant has the app embed switched on
 * in the theme editor, so the embed itself is the "block is placed" signal: nothing here
 * runs, and nothing is asked, on a store that has not turned it on.
 *
 * After the page's `load` event (and once the browser is idle) it asks the Vivollo API once
 * which chat channel serves this storefront, naming the host the shopper is on, the store's
 * myshopify domain from the embed's page context, and `block=chat`. The answer is cached by
 * the browser for five minutes. A 200 names the widget bundle and two ids; the loader adds
 * the bundle's script tag exactly as the panel's embed snippet does, with
 * `tracking=false&trackingConsent=1` so the widget tracks nobody until the store's cookie
 * banner allows analytics. Any other answer (store not installed, widget off, unknown host,
 * API down) adds nothing. The bundle is accepted only from the Vivollo CDN.
 *
 * Plain ES5 on purpose: Shopify serves this file as is, and it stays well under the 10 KB
 * a theme app extension's script should weigh.
 */
(function (window, document) {
  "use strict";

  var API = "https://api.vivollo.com";
  var WIDGET_PATH = "/storefront/v1/shopify/widget";
  /** Where the widget bundle may come from; any other origin or path in the answer is ignored. */
  var SCRIPT_ORIGINS = ["https://cdn.vivollo.com"];
  var SCRIPT_PATH = "/widget/";
  /** The block name the API expects from a loader that runs only where the embed is on. */
  var BLOCK = "chat";
  var CONTEXT_ID = "vivollo-storefront";
  var ID = /^[A-Za-z0-9_-]{1,64}$/;
  var SHOP = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/;

  // A second copy of this loader does nothing; a widget already on the page wins (`ask`).
  if (window.__vivolloShopifyLoader) {
    return;
  }
  window.__vivolloShopifyLoader = true;

  if (typeof window.fetch !== "function" || typeof window.URL !== "function") {
    return;
  }

  function widgetPresent() {
    return !!(window.Vivollo || document.querySelector("script[data-vivollo-chat-widget]"));
  }

  /**
   * Whether this page is the theme editor or a theme preview rather than the live storefront:
   * the API then answers the widget without counting it as the merchant's placed embed.
   */
  function isPreview() {
    var shopify = window.Shopify;

    if (!shopify) {
      return false;
    }

    return shopify.designMode === true || !!(shopify.theme && shopify.theme.role !== "main");
  }

  /** The store's myshopify domain, from the embed's page context or Shopify's own global. */
  function shopDomain() {
    var shop = null;
    var element = document.getElementById(CONTEXT_ID);

    if (element) {
      try {
        var context = JSON.parse(element.textContent || "null");
        if (context && typeof context.shop === "string") {
          shop = context.shop;
        }
      } catch (_error) {
        shop = null;
      }
    }

    if (!shop && window.Shopify && typeof window.Shopify.shop === "string") {
      shop = window.Shopify.shop;
    }

    shop = shop ? String(shop).toLowerCase() : null;

    return shop && SHOP.test(shop) ? shop : null;
  }

  /**
   * The widget's script address from the API's answer, or "" when the answer is not one we
   * load: the bundle must be https under /widget/ on the Vivollo CDN and both ids plain ids. The answer's
   * own query is dropped and only ours is set. Called again at the script sink itself so
   * the allow-list sits right before it (`shopify app security check`, UNSAFE_INNERHTML).
   */
  var widgetSrc = {};
  widgetSrc.sanitize = function (answer) {
    var url;

    if (!answer || typeof answer.script !== "string") {
      return "";
    }
    if (typeof answer.tenant_id !== "string" || !ID.test(answer.tenant_id)) {
      return "";
    }
    if (typeof answer.channel_id !== "string" || !ID.test(answer.channel_id)) {
      return "";
    }

    try {
      url = new window.URL(answer.script);
    } catch (_error) {
      return "";
    }

    if (url.protocol !== "https:" || SCRIPT_ORIGINS.indexOf(url.origin) === -1) {
      return "";
    }
    if (url.pathname.indexOf(SCRIPT_PATH) !== 0) {
      return "";
    }

    url.search = "";
    url.hash = "";
    url.searchParams.set("tenantId", answer.tenant_id);
    url.searchParams.set("channelId", answer.channel_id);
    // An older bundle reads only `tracking` and stays off; a newer one waits for consent.
    url.searchParams.set("tracking", "false");
    url.searchParams.set("trackingConsent", "1");

    return url.toString();
  };

  function addWidget(answer) {
    var script;

    if (widgetSrc.sanitize(answer) === "" || widgetPresent()) {
      return;
    }

    script = document.createElement("script");
    script.src = widgetSrc.sanitize(answer);
    script.async = true;
    script.setAttribute("data-vivollo-chat-widget", "");
    (document.body || document.head).appendChild(script);
  }

  function ask() {
    var shop;
    var query;

    if (widgetPresent()) {
      return;
    }

    shop = shopDomain();
    query =
      "?host=" +
      encodeURIComponent(window.location.hostname) +
      (shop ? "&shop=" + encodeURIComponent(shop) : "") +
      "&block=" +
      BLOCK +
      (isPreview() ? "&preview=1" : "");

    window
      .fetch(API + WIDGET_PATH + query, {
        credentials: "omit",
        referrerPolicy: "origin",
        headers: { Accept: "application/json" },
      })
      .then(function (response) {
        return response.status === 200 ? response.json() : null;
      })
      .then(addWidget)
      .catch(function () {
        /* the storefront stays as it was */
      });
  }

  /** Once the page has loaded, when the browser has a moment to spare. */
  function whenIdle() {
    if (typeof window.requestIdleCallback === "function") {
      window.requestIdleCallback(ask, { timeout: 3000 });
    } else {
      window.setTimeout(ask, 1);
    }
  }

  if (document.readyState === "complete") {
    whenIdle();
  } else {
    window.addEventListener("load", whenIdle, false);
  }
})(window, document);
