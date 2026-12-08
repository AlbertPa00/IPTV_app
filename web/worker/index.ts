import { handleProxyRequest, type ProxyEnv } from '../functions/api/proxy';

interface Env extends ProxyEnv {
  ASSETS: Fetcher;
}

export default {
  fetch(request, env): Promise<Response> | Response {
    if (new URL(request.url).pathname.startsWith('/api/')) {
      return handleProxyRequest(request, env);
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
