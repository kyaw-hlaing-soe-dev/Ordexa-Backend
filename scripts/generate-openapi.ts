import workspacePaths from './workspace-paths.js';
import { writeFileSync } from 'node:fs';
import { format } from 'prettier';

const text = { type: 'string' };
const count = { type: 'integer', minimum: 0 };
const money = { ...text, nullable: true, pattern: '^(0|[1-9][0-9]*)$' };
const uuid = { ...text, format: 'uuid' };
const period = { ...text, enum: ['today', 'week', 'month'], default: 'today' };
const performancePeriod = {
  ...text,
  enum: ['today', 'week', 'days30', 'month'],
  default: 'week',
};
function object(properties: Record<string, unknown>, optional: string[] = []) {
  return {
    type: 'object',
    required: Object.keys(properties).filter((key) => !optional.includes(key)),
    properties,
  };
}
const dashboard = object({
  period,
  timezone: { ...text, enum: ['Asia/Yangon'] },
  currency: { ...text, enum: ['MMK'] },
  generatedAt: { ...text, format: 'date-time' },
  summary: object({
    sales: money,
    orders: count,
    customers: { ...count, nullable: true },
  }),
  tasks: {
    type: 'array',
    items: object({
      key: { ...text, enum: ['confirm', 'ship', 'payment'] },
      count,
    }),
  },
  stock: {
    type: 'array',
    maxItems: 5,
    items: object({ product: text, variant: text, remaining: count }, [
      'variant',
    ]),
  },
  orders: {
    type: 'array',
    maxItems: 5,
    items: object({
      id: text,
      customer: { ...text, nullable: true },
      amount: money,
      status: { ...text, enum: ['new', 'confirmed', 'packed', 'delivered'] },
    }),
  },
});
const evidence = object(
  {
    source: { ...text, enum: ['USER_SUBMITTED'] },
    sourceId: text,
    sourceUrl: { ...text, format: 'uri', pattern: '^https://' },
    title: text,
    observedAt: { ...text, format: 'date-time' },
    confidence: { type: 'number', minimum: 0, maximum: 1 },
    metrics: { type: 'object', additionalProperties: true },
  },
  ['sourceId', 'sourceUrl', 'title', 'observedAt', 'confidence', 'metrics'],
);
const plan = object({
  id: uuid,
  businessId: uuid,
  title: text,
  status: { ...text, enum: ['DRAFT', 'APPROVED', 'ARCHIVED'] },
  payload: { type: 'object', additionalProperties: true },
  evidence: { type: 'array', items: evidence, nullable: true },
  createdAt: { ...text, format: 'date-time' },
  updatedAt: { ...text, format: 'date-time' },
});
const planInput = object(
  {
    title: { ...text, minLength: 1, maxLength: 180 },
    payload: { type: 'object', additionalProperties: true },
    evidence: { type: 'array', maxItems: 100, items: evidence },
  },
  ['evidence'],
);
const performanceCounts = object({
  views: { ...count, nullable: true },
  likes: { ...count, nullable: true },
  comments: { ...count, nullable: true },
  shares: { ...count, nullable: true },
});
const performanceEvidence = object(
  {
    source: text,
    url: { ...text, format: 'uri', pattern: '^https://' },
    observedAt: { ...text, format: 'date-time' },
    note: { ...text, maxLength: 500 },
  },
  ['url', 'observedAt', 'note'],
);
const performance = object(
  {
    businessId: uuid,
    provider: { ...text, enum: ['tiktok'] },
    period: performancePeriod,
    status: { ...text, enum: ['unavailable', 'available_unverified'] },
    account: { ...text, nullable: true },
    observedAt: { ...text, format: 'date-time', nullable: true },
    report: {
      ...object(
        {
          totals: performanceCounts,
          previous: { ...performanceCounts, nullable: true },
          daily: {
            type: 'array',
            items: object({
              date: { ...text, format: 'date' },
              views: { ...count, nullable: true },
              likes: { ...count, nullable: true },
              comments: { ...count, nullable: true },
              shares: { ...count, nullable: true },
            }),
          },
          videos: {
            type: 'array',
            items: { type: 'object', additionalProperties: true },
          },
        },
        ['previous'],
      ),
      nullable: true,
    },
    evidence: { type: 'array', items: performanceEvidence },
    verification: { ...text, enum: ['not_verified'] },
    message: text,
    source: text,
  },
  ['message', 'source'],
);
const telegramConfiguration = object({
  businessId: uuid,
  enabled: { type: 'boolean' },
  botUsername: { ...text, nullable: true },
  deepLink: { ...text, nullable: true },
  health: object({
    mode: { ...text, enum: ['webhook', 'polling'] },
    state: {
      ...text,
      enum: [
        'unavailable',
        'verified',
        'failed',
        'webhook_conflict',
        'no_webhook',
        'delivery_error',
        'polling_starting',
        'polling_error',
      ],
    },
    pendingUpdates: { type: 'integer', nullable: true },
  }),
  credentialsConfigured: { type: 'boolean' },
  acceptsToken: { type: 'boolean' },
  polling: { type: 'boolean' },
  status: {
    ...text,
    enum: ['unavailable', 'configured_unverified', 'disabled'],
  },
  providerVerified: { type: 'boolean', enum: [false] },
  updatedAt: { ...text, format: 'date-time', nullable: true },
});
function json(description: string, schema: object) {
  return { description, content: { 'application/json': { schema } } };
}
const error = object({
  error: object({ code: text, message: text, requestId: uuid }),
});
const reference = (name: string) => ({ $ref: '#/components/schemas/' + name });
const shopList = { type: 'array', items: reference('BusinessSummary') };
const sessionOperation = (
  operationId: string,
  status: number,
  schema: object = reference('SessionEnvelope'),
) => ({
  operationId,
  security: [{ bearer: [] }],
  responses: {
    [status]: json('Authenticated workspace', schema),
    '401': { description: 'Missing or invalid session' },
    '403': { description: 'Workspace access denied' },
  },
});
const contract = {
  openapi: '3.0.3',
  info: { title: 'Ordexa', version: '0.1.0' },
  components: {
    securitySchemes: {
      bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    },
    schemas: {
      HealthResponse: object({ status: { ...text, enum: ['ok'] } }),
      ApiErrorDetail: object(
        {
          code: text,
          message: text,
          details: { type: 'object', additionalProperties: true },
          requestId: text,
        },
        ['details', 'requestId'],
      ),
      ApiErrorEnvelope: object({ error: reference('ApiErrorDetail') }),
      PaginationMeta: object({
        page: { type: 'integer', minimum: 1 },
        pageSize: { type: 'integer', minimum: 1, maximum: 100 },
        total: { type: 'integer', minimum: 0 },
      }),
      LoginRequest: object({
        email: { ...text, format: 'email' },
        password: { ...text, minLength: 8 },
      }),
      RegisterRequest: object({
        name: { ...text, minLength: 1 },
        email: { ...text, format: 'email' },
        password: { ...text, minLength: 8 },
      }),
      BusinessRole: { ...text, enum: ['OWNER', 'MANAGER', 'STAFF'] },
      BusinessSummary: object(
        {
          id: uuid,
          name: text,
          slug: text,
          organizationId: text,
          currency: { ...text, enum: ['MMK'] },
          timezone: { ...text, enum: ['Asia/Yangon'] },
          language: { ...text, enum: ['my', 'en'] },
          role: reference('BusinessRole'),
          trialEndsAt: { ...text, format: 'date-time', nullable: true },
        },
        ['organizationId'],
      ),
      UserProfile: object(
        {
          id: uuid,
          email: { ...text, format: 'email' },
          displayName: text,
          phone: { ...text, nullable: true },
        },
        ['phone'],
      ),
      SessionData: object({
        user: reference('UserProfile'),
        businesses: shopList,
        capabilities: {
          type: 'object',
          additionalProperties: { type: 'array', items: text },
        },
      }),
      SessionEnvelope: object({ data: reference('SessionData') }),
      ShopDashboard: dashboard,
      PerformanceResponse: performance,
      SavedMarketingPlan: plan,
      SavedMarketingPlanInput: planInput,
      TelegramConfiguration: telegramConfiguration,
    },
  },
  paths: {
    ...workspacePaths,
    '/health/live': {
      get: { responses: { '200': json('Live', object({ status: text })) } },
    },
    '/health/ready': {
      get: {
        responses: {
          '200': json(
            'Ready',
            object({ status: text, checks: object({ database: text }) }),
          ),
          '503': { description: 'Unavailable' },
        },
      },
    },
    '/api/v1/auth/me': { get: sessionOperation('getSession', 200) },
    '/api/v1/auth/sync': { post: sessionOperation('syncSession', 201) },
    '/api/v1/businesses': {
      get: sessionOperation('listBusinesses', 200, object({ data: shopList })),
      post: sessionOperation(
        'registerBusiness',
        201,
        object({ data: reference('BusinessSummary') }),
      ),
    },
    '/': {
      get: {
        responses: {
          '200': {
            description: 'Starter greeting',
            content: { 'text/html': { schema: text } },
          },
        },
      },
    },
    '/api/v1/businesses/{businessId}/dashboard': {
      get: {
        operationId: 'getShopDashboard',
        description:
          'The period limits summary only. Staff receive null for sales, customer count, order customers and amounts. Whole MMK amounts are decimal strings.',
        security: [{ bearer: [] }],
        parameters: [
          { in: 'path', name: 'businessId', required: true, schema: uuid },
          { in: 'query', name: 'period', schema: period },
        ],
        responses: {
          '200': json(
            'Current shop snapshot',
            object({
              data: { $ref: '#/components/schemas/ShopDashboard' },
              requestId: uuid,
            }),
          ),
          '400': json('Invalid query or business ID', error),
          '401': json('Missing or invalid session', error),
          '403': json('Shop access denied', error),
          '503': json('Dashboard unavailable', error),
        },
      },
    },
    '/api/v1/businesses/{businessId}/performance': {
      get: {
        operationId: 'getBusinessPerformance',
        description:
          'Reads tenant-scoped imported metrics. Missing or malformed snapshots return unavailable. Imported values are never represented as live-verified provider data.',
        security: [{ bearer: [] }],
        parameters: [
          { in: 'path', name: 'businessId', required: true, schema: uuid },
          { in: 'query', name: 'period', schema: performancePeriod },
        ],
        responses: {
          '200': json(
            'Authenticated performance snapshot or explicit unavailable status',
            object({
              data: { $ref: '#/components/schemas/PerformanceResponse' },
            }),
          ),
          '400': json('Invalid period or business ID', error),
          '401': json('Missing or invalid session', error),
          '403': json('Shop access denied', error),
        },
      },
    },
    '/api/v1/businesses/{businessId}/marketing-planner/plans': {
      get: {
        operationId: 'listSavedMarketingPlans',
        security: [{ bearer: [] }],
        parameters: [
          { in: 'path', name: 'businessId', required: true, schema: uuid },
        ],
        responses: {
          '200': json(
            'Business-scoped saved marketing plans',
            object({
              data: {
                type: 'array',
                items: { $ref: '#/components/schemas/SavedMarketingPlan' },
              },
            }),
          ),
          '401': json('Missing or invalid session', error),
          '403': json('Shop access denied', error),
        },
      },
      post: {
        operationId: 'saveMarketingPlan',
        description:
          'Saves a draft only. User-submitted evidence cannot claim provider verification.',
        security: [{ bearer: [] }],
        parameters: [
          { in: 'path', name: 'businessId', required: true, schema: uuid },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/SavedMarketingPlanInput' },
            },
          },
        },
        responses: {
          '201': json(
            'Saved draft plan',
            object({
              data: { $ref: '#/components/schemas/SavedMarketingPlan' },
            }),
          ),
          '400': json('Invalid plan data', error),
          '401': json('Missing or invalid session', error),
          '403': json('Only owners and managers can save plans', error),
        },
      },
    },
    '/api/v1/businesses/{businessId}/marketing-planner/plans/{planId}': {
      patch: {
        operationId: 'updateSavedMarketingPlan',
        security: [{ bearer: [] }],
        parameters: [
          { in: 'path', name: 'businessId', required: true, schema: uuid },
          { in: 'path', name: 'planId', required: true, schema: uuid },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/SavedMarketingPlanInput' },
            },
          },
        },
        responses: {
          '200': json(
            'Updated saved draft plan',
            object({
              data: { $ref: '#/components/schemas/SavedMarketingPlan' },
            }),
          ),
          '400': json('Invalid plan data', error),
          '401': json('Missing or invalid session', error),
          '403': json('Only owners and managers can update plans', error),
          '404': json('Plan not found', error),
          '409': json('Only draft plans can be updated', error),
        },
      },
      delete: {
        operationId: 'deleteSavedMarketingPlan',
        security: [{ bearer: [] }],
        parameters: [
          { in: 'path', name: 'businessId', required: true, schema: uuid },
          { in: 'path', name: 'planId', required: true, schema: uuid },
        ],
        responses: {
          '204': { description: 'Draft plan deleted' },
          '401': json('Missing or invalid session', error),
          '403': json('Only owners and managers can delete plans', error),
          '404': json('Plan not found', error),
          '409': json('Only draft plans can be deleted', error),
        },
      },
    },
    '/api/v1/businesses/{businessId}/sales-assistant/configuration/check': {
      post: {
        operationId: 'checkTelegramBot',
        security: [{ bearer: [] }],
        parameters: [
          { in: 'path', name: 'businessId', required: true, schema: uuid },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: { token: { type: 'string', writeOnly: true } },
              },
            },
          },
        },
        responses: {
          '200': json(
            'Bot identity and delivery configuration check',
            object({
              data: object(
                {
                  state: {
                    type: 'string',
                    enum: [
                      'verified',
                      'failed',
                      'webhook_conflict',
                      'no_webhook',
                      'delivery_error',
                      'polling_starting',
                      'polling_error',
                    ],
                  },
                  username: text,
                  pendingUpdates: { type: 'integer' },
                },
                ['username', 'pendingUpdates'],
              ),
            }),
          ),
          '400': json('Invalid input', error),
          '403': json('Owner access required', error),
          '409': json('Check server settings', error),
        },
      },
    },
    '/api/v1/businesses/{businessId}/sales-assistant/configuration': {
      get: {
        operationId: 'getTelegramConfiguration',
        security: [{ bearer: [] }],
        parameters: [
          { in: 'path', name: 'businessId', required: true, schema: uuid },
        ],
        responses: {
          '200': json(
            'Telegram configuration without secrets or provider verification',
            object({
              data: { $ref: '#/components/schemas/TelegramConfiguration' },
            }),
          ),
          '401': json('Missing or invalid session', error),
          '403': json('Shop access denied', error),
        },
      },
      patch: {
        operationId: 'updateTelegramConfiguration',
        security: [{ bearer: [] }],
        parameters: [
          { in: 'path', name: 'businessId', required: true, schema: uuid },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: object({ enabled: { type: 'boolean' } }),
            },
          },
        },
        responses: {
          '200': json(
            'Updated Telegram settings without secrets',
            object({
              data: { $ref: '#/components/schemas/TelegramConfiguration' },
            }),
          ),
          '400': json('Invalid configuration', error),
          '401': json('Missing or invalid session', error),
          '403': json('Only the shop owner can update settings', error),
          '409': json('Telegram credentials are not configured', error),
        },
      },
    },
    '/api/v1/sales-assistant/webhook': {
      post: {
        operationId: 'receiveTelegramWebhook',
        description:
          'Requires the X-Telegram-Bot-Api-Secret-Token header. Runs paired private-chat order intake with inline confirmation; creates confirmed orders through the Orders intake port.',
        parameters: [
          {
            in: 'header',
            name: 'X-Telegram-Bot-Api-Secret-Token',
            required: true,
            schema: text,
          },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: object({ update_id: { type: 'integer', minimum: 0 } }),
            },
          },
        },
        responses: {
          '202': json(
            'Update accepted without automatic order confirmation',
            object({
              data: object({
                received: { type: 'boolean', enum: [true] },
                duplicate: { type: 'boolean' },
                processed: { type: 'boolean' },
              }),
            }),
          ),
          '400': json('Invalid update', error),
          '401': json('Invalid webhook secret', error),
          '503': json('Webhook unavailable or disabled', error),
        },
      },
    },
  },
};
writeFileSync(
  new URL('../contracts/openapi.json', import.meta.url),
  await format(JSON.stringify(contract), {
    parser: 'json',
    printWidth: 100,
    semi: false,
    singleQuote: true,
    trailingComma: 'all',
  }),
);
