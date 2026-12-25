# Vivollo for Shopify

The Shopify side of the Vivollo app: its configuration and its theme app extension. There is
no app server in this repository.

| Part | Served by |
| --- | --- |
| Embedded admin panel (`application_url`) | Vivollo panel (core-ui), `https://apps.vivollo.com/shopify` |
| Privacy notices, `app/uninstalled`, `app/scopes_update` | Vivollo API (core-api), `POST /marketplace/notices/shopify` |
| Product, order, shop and subscription webhooks | Vivollo API, `POST /marketplace/webhooks/shopify/events` |
| Storefront chat | This repository's app embed, which loads the widget from `cdn.vivollo.com` |

Nothing here reaches a store until it is deployed with the Shopify CLI.

## Layout

```
shopify.app.toml            development app (staging); see "Configurations"
shopify.app.prod.toml       the public app
extensions/vivollo-chat-widget/
  shopify.extension.toml    theme app extension (keep its uid)
  blocks/chat.liquid        the app embed; handle `chat`
  assets/loader.js          storefront loader (ES5, under 10 KB)
  locales/*.schema.json     theme editor copy, English and Turkish
extensions/vivollo-sidekick/
  shopify.extension.toml    Sidekick data extension (target `admin.app.tools.data`)
  tools.json                the tools' names, descriptions and inputs
  instructions.md           how Sidekick should use and read them
  src/                      the tools; plain JavaScript, no dependency
tests/*.test.mjs            loader and Sidekick tests (`npm test`)
```

A theme app extension may only contain `assets/`, `blocks/`, `locales/` and `snippets/`; the
CLI refuses to deploy anything else, which is why the tests live in `tests/`.

## The app embed

`blocks/chat.liquid` is an app embed block (`target: body`). Shopify turns app embeds off by
default; the merchant switches it on in the theme editor, or follows the panel's deep link:

```
https://{shop}.myshopify.com/admin/themes/current/editor?context=apps&template=index&activateAppId={client_id}/chat
```

**Never rename `blocks/chat.liquid`.** The embed's handle is the file name. The deep link,
core-api's `marketplace.platforms.shopify.embed_handle`, and every store that switched the
embed on are bound to `chat`. (The loader's `block=chat` query parameter is a separate
constant, `StorefrontWidgets::BLOCK` in core-api.)

While the embed is on, every storefront page gets:

1. A page context block for the widget's Shopify driver. It contains only ids and codes, each
   printed with `| json`. Ids are strings, because Shopify's numeric ids can exceed what a
   JavaScript number holds exactly:

   ```html
   <script type="application/json" id="vivollo-storefront">
     {"v":1,"shop":"acme.myshopify.com","page_type":"product","product_id":"123",
      "variant_id":"456","customer_id":null,"country":"US","language":"en","root":"/"}
   </script>
   ```

   | Key | Liquid | Note |
   | --- | --- | --- |
   | `v` | — | Shape version; bump it on a breaking change |
   | `shop` | `shop.permanent_domain` | The myshopify domain, which never changes with the storefront domain |
   | `page_type` | `request.page_type` | `index`, `product`, `collection`, `cart`, … |
   | `product_id` | `product.id` | Numeric id as a string, on product pages only; `null` elsewhere |
   | `variant_id` | `product.selected_or_first_available_variant.id` | String; the variant when the page rendered; the driver follows `?variant=` after that |
   | `customer_id` | `customer.id` | Numeric id as a string, when the shopper is logged in; `null` otherwise |
   | `country` | `localization.country.iso_code` | The market's country |
   | `language` | `request.locale.iso_code` | The storefront language |
   | `root` | `routes.root_url` | Locale-aware root, such as `/` or `/fr` |

   The embed reads no shop metafield and prints no text a merchant or shopper typed.

2. `assets/loader.js`, added by the block's schema (`"javascript"`, an async script). After
   the page's `load` event, once the browser is idle, it asks once:

   ```
   GET https://api.vivollo.com/storefront/v1/shopify/widget?host={location.hostname}&shop={myshopify domain}&block=chat[&preview=1]
   ```

   `preview=1` is added in the theme editor (`Shopify.designMode`) and on theme previews
   (`Shopify.theme.role` other than `main`), so the API can answer without counting the page
   as the live storefront. The request sends no cookies and only the page's origin as referrer.

   A 200 answers `{script, tenant_id, channel_id}`. The loader then adds the bundle, but only
   from `https://cdn.vivollo.com/widget/…`, with `tenantId`, `channelId`, `tracking=false` and
   `trackingConsent=1`. Any other answer (204, error, network failure) adds nothing. The
   answer is cached for five minutes by the API's `Cache-Control`. A second copy of the
   loader, or a widget already on the page (`window.Vivollo` or
   `script[data-vivollo-chat-widget]`), stops it. A store that pasted the panel's embed
   snippet into its theme therefore never asks, so the panel never records a sighting of the
   embed there; the merchant should remove the snippet and switch the embed on instead.

## Sidekick

`extensions/vivollo-sidekick` lets the merchant ask Shopify's assistant about their chat: how
it did over 7, 30 or 90 days, and which questions the assistant could not answer. The tools
only read, from the API the embedded app reads (`https://api.vivollo.com/embedded/v1`), with
the ID token Shopify gives the extension; answers link into the app with `app://` addresses.
Like the loader, they always ask the production API, which takes only the public app's token,
so on the development app they answer that Vivollo could not be read.

The summary Shopify routes questions by is `[sidekick] extensions_summary` in both TOML files.
Change it with the tools. Sidekick skips slow tools, and takes at most 4,000 tokens an answer.

## Configurations

Both TOML files have the same structure. `shopify.app.prod.toml` is the public app (Partner
record `8de2b02d…`); `shopify.app.toml` is a separate development app pointed at staging. This
keeps `shopify app dev` and `shopify app deploy` without `--config prod` from changing the
public app.

### Access scopes

Both files request the same scopes, all in `scopes` (none in `optional_scopes`).

| Scope | Why |
| --- | --- |
| `read_products` | Catalogue sync and product answers |
| `read_orders` | Order status answers (needs protected customer data approval) |
| `write_discounts` | Coupons the assistant creates |
| `read_legal_policies` | Policy answers |
| `read_online_store_pages` | Store page answers |
| `read_markets` | The domains each market serves the storefront on |
| `unauthenticated_read_product_listings` | The widget's cart reads its products and variants through the Storefront API |
| `unauthenticated_read_checkouts` | The widget's cart (Storefront API `cart` reads) |
| `unauthenticated_write_checkouts` | The widget's cart (Storefront API cart mutations) |

The three `unauthenticated_*` scopes let the Vivollo API create the store's public Storefront
access token (`storefrontAccessTokenCreate`). Without the token a password-locked store, which
includes every development store, refuses the cart with "Online Store channel is locked". An
installed store is asked to approve new scopes when its owner next opens the app; until then
the Vivollo API calls the Storefront API without a token, as before.

### Before the first production deploy (blockers)

Do not run `npm run deploy:prod` until all three are done:

1. **`handle`** in `shopify.app.prod.toml` is set (it is commented out now) to the app's handle
   from the Dev Dashboard. The same value goes into core-api's `SHOPIFY_APP_HANDLE` and
   core-ui's `NEXT_PUBLIC_SHOPIFY_APP_HANDLE`.
2. **The production media host** (chat images and attachments) is added to
   `network_access.allowed_sources` in `shopify.app.prod.toml`.
3. **Widget 2.23.0 (plan C1) is live on the CDN.** It moves the "Powered by" logo and the
   notification sound to `cdn.vivollo.com`; an older bundle loads them from origins this
   configuration does not declare.

### Before using the development app

| File | Key | Value |
| --- | --- | --- |
| `shopify.app.toml` | `client_id` | The development app's client id |
| `shopify.app.toml` | `REPLACE-staging-*` hosts | Staging panel and API hosts |

Request protected customer data access (Level 2: email, phone) for the development app too, or
drop `read_orders` and the `orders/*` topics from its TOML.

The loader always talks to `https://api.vivollo.com`, whichever app it was deployed with, so
storefront testing happens on the production deploy against a dev store (plan §14.2). The
development app is for the admin panel, webhooks and the theme editor.

The webhook URIs have no `/api` prefix: core-api's marketplace module registers its routes at
the root (`modules/marketplace/routes/api.php`). Confirm with
`php artisan route:list --path=marketplace` after any routing change there.

`[network_access] allowed_sources` lists every origin the storefront widget loads from or
connects to. Shopify rejects deploys without it from 8 December 2026. Shopify's own domains
(such as `cdn.shopify.com`) may not be listed. A missing origin does not fail the deploy; it
breaks the widget on the storefront. Check the dev store's "Network access testing" preview
for CSP warnings, and update this list whenever the widget starts using a new origin.

## Commands

Requires Node 20.19+ or 22.12+.

```sh
npm install
npm test                  # loader tests (node --test)
npm run theme-check       # theme check, theme app extension rules
npm run build             # shopify app build (runs theme check, bundles the extension)
npm run dev               # shopify app dev on the development app
npm run deploy:prod       # shopify app deploy --config prod
```

Before submitting to the App Store, also run `npx shopify app security check --config prod`.

A deploy creates a new app version. To roll back, release the previous version from the Dev
Dashboard.
