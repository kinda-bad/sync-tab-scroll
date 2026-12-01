import * as http from 'node:http';
import type { ServerConfig } from './config.js';
import { SessionStore } from './session/session-store.js';
import { ConnectionRegistry } from './connections.js';
import { CatalogStore } from './song-catalog/catalog-store.js';
import { createCatalogRequestHandler } from './routes/catalog-static.js';
import { catalogFileAccess } from './song-catalog/file-links.js';
import { createClientStaticRequestHandler } from './routes/client-static.js';
import type { HandlerContext } from './context.js';
import { createAccountStore } from './accounts/factory.js';
import { createProviderRegistry } from './auth/providers.js';
import { createAuthRequestHandler } from './auth/auth-routes.js';
import { createSongUploadRequestHandler } from './routes/song-upload-route.js';
import { createRecordingUploadRequestHandler } from './routes/recording-upload-route.js';
import { createCatalogueAuthoringRequestHandler } from './routes/catalogue-authoring-routes.js';
import { attachWsGateway } from './ws-gateway.js';
import { startPlaybackTickLoop } from './playback-tick-loop.js';
import { createCatalogSync } from './song-catalog/catalog-sync-service.js';
import { createCatalogWebhookRequestHandler } from './routes/catalog-webhook-route.js';

export async function createServer(config: ServerConfig): Promise<http.Server> {
  // Optional account store: null/absent when no DATABASE_URL is configured, so
  // the whole account layer self-disables and the anonymous path is unchanged
  // (infrastructure.md User Accounts; design §2). Migrations run in the
  // background — a brief window before they finish fails soft to anonymous
  // (§13 S7), never crashing boot.
  const accountStore = createAccountStore(config.account.databaseUrl);
  void accountStore.init().catch((err) => console.error('[account-store] init (migrations) failed:', err instanceof Error ? err.message : err));

  const ctx: HandlerContext = {
    sessionStore: new SessionStore(config.hostReassignGraceMs, config.sessionEmptyTtlMs),
    connections: new ConnectionRegistry(),
    catalogStore: await CatalogStore.fromDisk(config.catalogRoot, config.requireSongConsent),
    accountStore,
    devUnlockAllCatalogues: config.devUnlockAllCatalogues,
  };

  // WS upgrade, the catalog's static-file serving, and (in production) the
  // built client SPA share one http.Server (infrastructure.md "Song
  // Catalog Delivery" / "Deployment (Railway + Terraform)") instead of
  // running as separate listeners/services. Auth routes mount FIRST (ahead of
  // catalog/static/404 — infrastructure.md OAuth flow); when accounts are
  // disabled the auth handler makes /auth/* inert and /me anonymous. Then the
  // catalog handler, then client-static as the fallback, then 404.
  const authHandler = createAuthRequestHandler({
    store: accountStore,
    config: config.account,
    providers: createProviderRegistry(config.account),
    songUploadEnabled: config.songUploadEnabled,
    recordingUploadEnabled: config.recordingUploadEnabled,
  });
  // In-app authoring's upload trust surface (T008/T009/T010; infrastructure.md
  // "Upload trust surface") — mounted after auth (it resolves the session
  // cookie itself via the same seam) and before the catalog/static/404 chain.
  const songUploadHandler = createSongUploadRequestHandler({
    ctx,
    catalogRoot: config.catalogRoot,
    songUploadEnabled: config.songUploadEnabled,
  });
  // Recording upload and the recordings list (plan-recording-uploads), same
  // auth seam and position as the song upload.
  const recordingUploadHandler = createRecordingUploadRequestHandler({
    ctx,
    catalogRoot: config.catalogRoot,
    recordingUploadEnabled: config.recordingUploadEnabled,
  });
  // T012/T016/T017 — create-catalogue + invite generate/redeem. Mounted
  // alongside the upload trust surface, same auth seam and position in the chain.
  const catalogueAuthoringHandler = createCatalogueAuthoringRequestHandler({
    ctx,
    catalogRoot: config.catalogRoot,
    sessionCookieSecret: config.account.sessionCookieSecret,
  });
  // Catalog sync from GitHub (feature catalog-sync-from-github): off unless
  // configured. The webhook only queues a sync; the startup sync runs after
  // listen, in the background, so a slow GitHub never delays boot.
  const catalogSync = config.catalogSync ? createCatalogSync(ctx, config.catalogRoot, config.catalogSync) : null;
  const catalogWebhookHandler = config.catalogSync
    ? createCatalogWebhookRequestHandler({
        secret: config.catalogSync.webhookSecret,
        repo: config.catalogSync.repo,
        branch: config.catalogSync.branch,
        onPush: () => catalogSync?.request(),
      })
    : () => false;
  // A private catalogue's files need a link signed with the store's secret,
  // which `visibleCatalog` mints (plan-private-catalogue-file-access).
  const catalogHandler = createCatalogRequestHandler(
    config.catalogRoot,
    catalogFileAccess(() => ctx.catalogStore.get(), ctx.catalogStore.fileLinks),
  );
  const clientStaticHandler = createClientStaticRequestHandler(config.clientRoot);
  const httpServer = http.createServer((req, res) => {
    if (authHandler(req, res)) return;
    if (songUploadHandler(req, res)) return;
    if (recordingUploadHandler(req, res)) return;
    if (catalogueAuthoringHandler(req, res)) return;
    if (catalogWebhookHandler(req, res)) return;
    if (catalogHandler(req, res)) return;
    if (clientStaticHandler(req, res)) return;
    res.writeHead(404).end();
  });
  httpServer.listen(config.port);
  if (catalogSync) {
    catalogSync.request();
    httpServer.on('close', () => catalogSync.dispose());
  }

  attachWsGateway(httpServer, ctx, config.account.publicBaseUrl);

  const stopPlaybackTickLoop = startPlaybackTickLoop(ctx);
  httpServer.on('close', stopPlaybackTickLoop);

  return httpServer;
}
