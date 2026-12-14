import { createApp, parseBooleanFlag } from './app';
import { createMemoryOfferStore, createMemoryPdfStore } from './storage/memory';
import { createWorkerD1OfferStore, createWorkerR2PdfStore, type WorkerEnv } from './storage/workerD1';

type Env = WorkerEnv & {
  PUBLISH_API_KEY?: string;
  PUBLIC_BASE_URL?: string;
  REQUIRE_PUBLISH_API_KEY?: string;
};

export default {
  fetch: (request: Request, env: Env, ctx: ExecutionContext) => {
    const store = env.DB ? createWorkerD1OfferStore(env.DB) : createMemoryOfferStore();
    const pdf = env.PDF_BUCKET ? createWorkerR2PdfStore(env.PDF_BUCKET) : createMemoryPdfStore();
    const app = createApp({
      store,
      pdf,
      config: {
        publishApiKey: env.PUBLISH_API_KEY,
        publicBaseUrl: env.PUBLIC_BASE_URL,
        // Fail closed by default: require an API key unless explicitly disabled.
        requirePublishApiKey: parseBooleanFlag(env.REQUIRE_PUBLISH_API_KEY, true),
        // Cloudflare sets CF-Connecting-IP itself.
        clientIpSource: 'cf-connecting-ip',
      },
    });
    return app.fetch(request, env, ctx);
  },
};
