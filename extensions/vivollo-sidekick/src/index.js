import {createTools} from './tools.js';

export default () => {
  const tools = createTools({idToken: () => shopify.auth.idToken()});

  for (const [name, run] of Object.entries(tools)) {
    shopify.tools.register(name, run);
  }
};
