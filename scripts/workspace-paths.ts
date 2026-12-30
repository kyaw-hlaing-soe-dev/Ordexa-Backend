import {
  salesQuery,
  reportSchema,
} from '../src/modules/orders/services/sales-report.js';
import { workflow } from '../src/modules/orders/dto/workflow.js';
import { workSchema } from '../src/modules/inventory/dto/session.dto.js';
import { z } from 'zod';
import * as catalog from '../src/modules/inventory/dto/catalog.dto.js';
import * as inventory from '../src/modules/inventory/dto/inventory.dto.js';
import * as customers from '../src/modules/customers/dto/customer.dto.js';
import { manual } from '../src/modules/orders/dto/manual.dto.js';
import * as profile from '../src/modules/business-profile/profile.dto.js';
import {
  memberInvitation,
  memberUpdate,
} from '../src/modules/memberships/member.dto.js';
import { reason, grant, revoke } from '../src/modules/admin/dto/access.dto.js';
import { platformSettingsSchema } from '../src/modules/admin/dto/admin.dto.js';
import { idempotencyKeySchema } from '../src/common/pipes/idempotency-key.js';

function schema(input: z.ZodType) {
  const { $schema: _, ...result } = z.toJSONSchema(input, {
    target: 'openapi-3.0',
    io: 'input',
  });
  return result;
}
import { historySchema } from '../src/modules/customers/repositories/customer-history.js';
const buyer = z.object({
  id: z.uuid(),
  name: z.string(),
  phone: z.string().nullable(),
  address: z.string().nullable(),
  createdAt: z.string(),
  version: z.int(),
  addresses: customers.addressBook,
});
const responseModels: Record<string, z.ZodType> = {
  draftImage: z.string(),
  orderImage: z.string(),
  telegramInbox: z.object({
    enabled: z.boolean(),
    paired: z.boolean(),
    drafts: z.array(
      z.object({
        id: z.uuid(),
        images: z.array(z.object({ id: z.uuid() })).optional(),
        messages: z.array(z.string()),
        createdAt: z.iso.datetime(),
      }),
    ),
  }),
  pairTelegram: z.object({ code: z.string(), expires: z.iso.datetime() }),
  disconnectTelegram: z.object({ disconnected: z.boolean() }),
  discardTelegramDraft: z.object({ count: z.int() }),
  lookupOrderContact: customers.contactResult,
  createCustomer: buyer,
  updateCustomer: buyer,
  getCustomer: buyer.extend({
    history: historySchema,
    audit: z.array(
      z.object({
        action: z.string(),
        reason: z.string().nullable(),
        actorId: z.uuid(),
        createdAt: z.string(),
        actor: z.object({
          user: z.object({ displayName: z.string().nullable() }),
        }),
      }),
    ),
  }),
  previewCorrection: z.object({
    preview: z.string(),
    count: z.int(),
    net: z.string(),
    paid: z.string(),
    combinedCount: z.int(),
    combinedNet: z.string(),
    combinedPaid: z.string(),
  }),
  correctCustomer: z.object({ id: z.uuid() }),
  listInvitations: z.array(
    z.object({
      id: z.string(),
      email: z.email(),
      role: z.enum(['MANAGER', 'STAFF']),
      status: z.enum(['pending']),
      createdAt: z.iso.datetime(),
      expiresAt: z.iso.datetime(),
    }),
  ),
  inviteMember: z.object({
    id: z.string(),
    email: z.email(),
    role: z.enum(['MANAGER', 'STAFF']),
    status: z.enum(['pending']),
    createdAt: z.iso.datetime(),
    expiresAt: z.iso.datetime(),
  }),
  revokeInvitation: z.object({ id: z.string(), status: z.enum(['revoked']) }),
};
const paths: Record<string, Record<string, object>> = {};
const action = z.enum(['confirm', 'pack', 'deliver', 'cancel']);
function route(
  method: 'get' | 'post' | 'patch' | 'delete',
  path: string,
  id: string,
  body?: z.ZodType,
  status = method === 'post' ? 201 : 200,
) {
  const admin = path.startsWith('admin/');
  const url = '/api/v1/' + (admin ? '' : 'businesses/{businessId}/') + path;
  const parameters: object[] = Array.from(
    url.matchAll(/\{(\w+)\}/g),
    ([, name]) => ({
      in: 'path',
      name,
      required: true,
      schema: schema(
        name === 'action'
          ? action
          : name === 'invitationId'
            ? z.string().min(1).max(128)
            : z.uuid(),
      ),
    }),
  );
  if (
    !admin &&
    path !== 'telegram/pair' &&
    path !== 'orders/contact' &&
    !path.endsWith('/preview') &&
    (method === 'patch' || method === 'post') &&
    !/^(profile|members|invitations)/.test(path)
  )
    parameters.push({
      in: 'header',
      name: 'Idempotency-Key',
      required: true,
      schema: schema(
        path === 'orders' || path.endsWith('/workflow')
          ? z.uuid()
          : idempotencyKeySchema,
      ),
    });
  const query = path.startsWith('sales-overview')
    ? salesQuery
    : path === 'customers/{customerId}' && method === 'get'
      ? z.object({ page: z.int().positive().optional() })
      : path === 'customers'
        ? customers.customerListQuerySchema
        : path.startsWith('inventory')
          ? inventory.inventoryFilterSchema
          : null;
  if (method === 'get' && query)
    for (const [name, field] of Object.entries(query.shape))
      parameters.push({
        in: 'query',
        name,
        ...(path.startsWith('sales-overview')
          ? { required: ['from', 'to'].includes(name) }
          : {}),
        schema: schema(field),
      });
  const success = path.endsWith('.csv')
    ? {
        description: 'Customer export',
        content: { 'text/csv': { schema: { type: 'string' } } },
      }
    : {
        description: 'Successful response',
        content: {
          'application/json': {
            schema: responseModels[id]
              ? schema(z.object({ data: responseModels[id] }))
              : path.startsWith('sales-overview')
                ? schema(z.object({ data: reportSchema }))
                : { type: 'object', additionalProperties: true },
          },
        },
      };
  const operations = (paths[url] ??= {});
  operations[method] = {
    operationId: id,
    security: [{ bearer: [] }],
    parameters,
    ...(body
      ? {
          requestBody: {
            required: true,
            content: { 'application/json': { schema: schema(body) } },
          },
        }
      : {}),
    responses: {
      [status]: success,
      400: { description: 'Invalid request' },
      401: { description: 'Invalid session' },
      403: {
        description: admin
          ? 'Administrator and recent MFA required'
          : 'Insufficient shop access',
      },
      404: { description: 'Resource unavailable' },
      409: { description: 'Conflicting change' },
      429: { description: 'Rate limited' },
    },
  };
}
route('post', 'products/batch', 'createProductBatch', catalog.batchSchema);
route('post', 'inventory/work', 'inventoryWork', workSchema, 200);
route('post', 'inventory/receipt', 'checkReceipt', undefined, 200);
route('get', 'products', 'listProducts');
route('post', 'products', 'createProduct', catalog.createProductSchema);
route('get', 'products/categories', 'listCategories');
route(
  'post',
  'products/categories',
  'createCategory',
  catalog.createCategorySchema,
);
route(
  'patch',
  'products/{productId}',
  'updateProduct',
  catalog.updateProductSchema,
);
route(
  'post',
  'products/{productId}/variants',
  'createVariant',
  catalog.createVariantSchema,
);
route(
  'patch',
  'products/{productId}/variants/{variantId}',
  'updateVariant',
  catalog.updateVariantSchema,
);
route(
  'post',
  'products/{variantId}/adjustments',
  'adjustVariant',
  catalog.adjustVariantStockSchema,
  200,
);
route('get', 'inventory', 'listInventory');
route('get', 'inventory/movements', 'listMovements');
route(
  'post',
  'inventory/adjustments',
  'adjustInventory',
  inventory.adjustInventorySchema,
  200,
);
route('get', 'warehouses', 'listWarehouses');
route('post', 'warehouses', 'createWarehouse', inventory.createWarehouseSchema);
route(
  'post',
  'customers/{customerId}/preview',
  'previewCorrection',
  customers.changeSchema,
);
route(
  'post',
  'customers/{customerId}/correct',
  'correctCustomer',
  customers.confirmSchema,
);
route('get', 'customers', 'listCustomers');
route('get', 'customers/export.csv', 'exportCustomers');
route('get', 'customers/{customerId}', 'getCustomer');
route('post', 'customers', 'createCustomer', customers.createCustomerSchema);
route(
  'patch',
  'customers/{customerId}',
  'updateCustomer',
  customers.updateCustomerSchema,
);
route('delete', 'customers/{customerId}', 'deleteCustomer');
route('get', 'sales-overview', 'salesOverview');
route('get', 'sales-overview/export', 'salesOverviewExport');
route('get', 'telegram/drafts/{id}/images/{imageId}', 'draftImage');
route('get', 'orders/{orderId}/images/{imageId}', 'orderImage');
route('get', 'telegram', 'telegramInbox');
route('post', 'telegram/pair', 'pairTelegram');
route('delete', 'telegram/pair', 'disconnectTelegram');
route('delete', 'telegram/drafts/{id}', 'discardTelegramDraft');
route('get', 'orders', 'listOrders');
route('post', 'orders', 'createOrder', manual);
route(
  'post',
  'orders/contact',
  'lookupOrderContact',
  customers.contactQuery,
  200,
);
route('get', 'orders/mine', 'myOrders');
route('get', 'orders/{orderId}/evidence/{eventId}', 'orderEvidence');
route('post', 'orders/{orderId}/workflow', 'orderWorkflow', workflow, 200);
route('get', 'orders/{orderId}', 'getOrder');
route('post', 'orders/{orderId}/{action}', 'transitionOrder', undefined, 200);
route('get', 'profile', 'getProfile');
route('patch', 'profile', 'updateProfile', profile.profileSchema);
route('get', 'profile/settings', 'getBusinessSettings');
route(
  'patch',
  'profile/settings',
  'updateBusinessSettings',
  profile.shopSettingsSchema,
);
route('get', 'members', 'listMembers');
route('patch', 'members/{memberId}', 'updateMember', memberUpdate);
route('get', 'invitations', 'listInvitations');
route('post', 'invitations', 'inviteMember', memberInvitation);
route('delete', 'invitations/{invitationId}', 'revokeInvitation');
for (const [path, id] of Object.entries({
  me: 'Identity',
  dashboard: 'Dashboard',
  users: 'Users',
  'users/{id}': 'User',
  businesses: 'Businesses',
  'businesses/{id}': 'Business',
  memberships: 'Memberships',
  administrators: 'Administrators',
  'audit-logs': 'AuditLogs',
  settings: 'Settings',
}))
  route('get', 'admin/' + path, 'getAdmin' + id);
for (const [path, id] of Object.entries({
  users: 'User',
  businesses: 'Business',
})) {
  route('post', 'admin/' + path + '/{id}/suspend', 'suspend' + id, reason);
  route('post', 'admin/' + path + '/{id}/activate', 'activate' + id);
}
route('post', 'admin/administrators', 'grantAdministrator', grant);
route('patch', 'admin/administrators/{id}', 'revokeAdministrator', revoke);
route('patch', 'admin/settings', 'updateAdminSettings', platformSettingsSchema);
export default paths;
