import type {
  D1Database,
  RateLimit,
} from "@cloudflare/workers-types";

export type AppEnv = {
  Bindings: {
    jkm_mock_db: D1Database;
    API_KEY: string;
    ADMIN_API_KEY: string;
    ADMIN_USERNAME: string;
    ADMIN_PASSWORD: string;
    PUBLIC_API_RATE_LIMITER: RateLimit;
    JKM_ADMIN_LOGIN_RATE_LIMITER: RateLimit;
    JKM_DOCUMENT_ACCESS_RATE_LIMITER: RateLimit;
    BANTUANKU_WEBHOOK_URL: string;
    JKM_WEBHOOK_SECRET: string;
    DOCUMENT_ACCESS_URL: string;
    DOCUMENT_ACCESS_SECRET: string;
  };
  Variables: {
    clientId: string;
  };
};
