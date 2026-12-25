# Changelog

## 2.0.0 (unreleased)

The app is now configuration and a theme app extension only: Vivollo's own services run the
app (the embedded panel is served by the Vivollo panel, webhooks and privacy notices by the
Vivollo API).

### Removed

- The React Router app, its Prisma session store, Dockerfile, and every app dependency.
- The webhook handlers, including the privacy (GDPR) handlers that posted request bodies to
  Slack. Privacy notices now go to the Vivollo API, which verifies them and keeps no body.
- The 705 KB bundled widget (`assets/vivollo-chat-widget.js`) and the `chat_widget` block
  that read `shop.metafields.vivollo.config`.

### Added

- App embed `chat` (`blocks/chat.liquid`), off until the merchant switches it on in the theme
  editor. It prints the page context the widget's Shopify driver reads
  (`<script type="application/json" id="vivollo-storefront">`) and loads `assets/loader.js`.
- `assets/loader.js` (ES5, about 5 KB): after the page loads, asks the Vivollo API once whether
  this storefront shows a widget and adds the bundle from `cdn.vivollo.com/widget/` with tracking held
  until consent.
- Theme editor copy in English and Turkish (`locales/*.schema.json`).
- `vivollo-sidekick`: two read-only Sidekick tools, the chat report and the questions the
  assistant could not answer, read from the Vivollo API with Shopify's token.
- `shopify.app.prod.toml` for the public app: scopes, webhook subscriptions (privacy topics,
  app lifecycle, products, orders, shop, subscriptions), `[network_access]`, `[pos]`.
- The loader marks theme editor and theme preview pages with `preview=1`.
- Loader tests (`npm test`), CI on pull requests (tests and theme check), Dependabot for
  `@shopify/cli`.

### Changed

- Three new scopes, `unauthenticated_read_product_listings`, `unauthenticated_read_checkouts`
  and `unauthenticated_write_checkouts`, in both configurations. The Vivollo API uses them to
  create the store's public Storefront access token, so the widget's Add to cart works on
  password-locked stores (every development store). Installed stores keep working without a
  token until their owner approves the scopes.
- Webhook and extension API version 2026-10.
- `shopify.app.toml` is now the development app's configuration, pointed at staging.
