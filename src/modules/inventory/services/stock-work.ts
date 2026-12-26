import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { withIdempotency } from '../../../common/idempotency.js';
import type {
  BusinessMember,
  Prisma,
} from '../../../generated/prisma/client.js';
import type { SessionRequest } from '../../auth/index.js';
import { ShopService } from '../../memberships/index.js';
import { move } from '../balances.js';
import { optionLabel, combination, optionsSchema } from '../dto/catalog.dto.js';
import type { ImportLine, Work } from '../dto/session.dto.js';
import { CatalogService } from './catalog.service.js';
import { readSheet } from './spreadsheet.js';

type Tx = Prisma.TransactionClient;
type Preview = ImportLine & {
  warehouseId: string;
  variantId: string | null;
  productId: string | null;
  current: number;
  revision: number;
  currentPrice: string | null;
  currentName: string | null;
};
type CountRow = {
  variantId: string;
  name: string;
  sku: string;
  revision: number;
  current: number;
  quantity: number | null;
  changed: boolean;
};
type Count = { warehouseId: string; rows: CountRow[] };
const conflict = () => {
  throw new ConflictException('Review the latest quantities');
};
const payload = (value: unknown): Prisma.InputJsonValue =>
  JSON.parse(JSON.stringify(value));
@Injectable()
export class StockWork {
  constructor(
    @Inject(ShopService) private shop: ShopService,
    @Inject(CatalogService) private catalog: CatalogService,
  ) {}
  run(req: SessionRequest, businessId: string, key: string, input: Work) {
    return this.shop.run(
      req,
      businessId,
      'manage',
      async (tx, member) => {
        const memberId = member.id;
        const owner = { businessId, memberId };
        await tx.stockSession.deleteMany({
          where: { businessId, expiresAt: { lte: new Date() } },
        });
        if (input.action === 'preview') {
          const { lines, errors } = readSheet(input.format, input.file);
          if (errors.length) return { errors };
          const { rows, invalid } = await this.preview(tx, businessId, lines);
          if (invalid.length) return { errors: invalid };
          const draft = await tx.stockSession.create({
            data: {
              ...owner,
              kind: 'import',
              payload: payload(rows),
              expiresAt: new Date(Date.now() + 900000),
            },
          });
          return { id: draft.id, rows };
        }
        if (input.action === 'start') {
          const { warehouseId } = input;
          await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${memberId + warehouseId},0))::text`;
          const previous = await tx.stockSession.findFirst({
            where: {
              ...owner,
              kind: 'count',
              payload: { path: ['warehouseId'], equals: warehouseId },
            },
          });
          if (previous)
            return {
              id: previous.id,
              version: previous.version,
              ...(previous.payload as Count),
            };
          const balances = await tx.inventory.findMany({
            where: { businessId, warehouseId },
            include: { variant: { include: { product: true } } },
            orderBy: { variantId: 'asc' },
          });
          if (!balances.length) throw new NotFoundException();
          const rows = balances.map((b) => ({
            variantId: b.variantId,
            name: b.variant.product.name,
            sku: b.variant.sku,
            revision: b.revision,
            current: b.available,
            quantity: null,
            changed: false,
          }));
          const draft = await tx.stockSession.create({
            data: {
              ...owner,
              kind: 'count',
              payload: { warehouseId, rows },
              expiresAt: new Date(Date.now() + 7 * 86400000),
            },
          });
          return { id: draft.id, version: 0, warehouseId, rows };
        }
        const execute = async () => {
          const kind = input.action === 'apply' ? 'import' : 'count';
          const draft = await tx.stockSession.findFirst({
            where: {
              ...owner,
              id: input.id,
              kind,
              expiresAt: { gt: new Date() },
            },
          });
          if (!draft) throw new NotFoundException('Expired session');
          const where = { ...owner, id: draft.id, version: draft.version };
          if (input.action === 'apply') {
            const rows = draft.payload as Preview[];
            if (rows.length !== input.choices.length)
              throw new BadRequestException();
            await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${businessId},0))::text`;
            const parents = rows.flatMap((r) =>
              r.productId ? [r.productId] : [],
            );
            if (parents.length)
              await tx.$queryRaw`SELECT id FROM products WHERE business_id=${businessId}::uuid AND id=ANY(${parents}::uuid[]) ORDER BY id FOR UPDATE`;
            const ids = rows.flatMap((r) => (r.variantId ? [r.variantId] : []));
            if (ids.length) {
              await tx.$queryRaw`SELECT id FROM product_variants WHERE business_id=${businessId}::uuid AND id=ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE`;
              await tx.$queryRaw`SELECT variant_id FROM inventory WHERE business_id=${businessId}::uuid AND variant_id=ANY(${ids}::uuid[]) ORDER BY variant_id,warehouse_id FOR UPDATE`;
            }
            const fresh = await this.preview(tx, businessId, rows);
            if (
              fresh.invalid.length ||
              fresh.rows.some(
                (r, i) =>
                  input.choices[i] !== 'skip' &&
                  (r.variantId !== rows[i].variantId ||
                    r.revision !== rows[i].revision ||
                    r.currentPrice !== rows[i].currentPrice ||
                    r.currentName !== rows[i].currentName ||
                    r.warehouseId !== rows[i].warehouseId),
              )
            )
              conflict();
            await this.apply(tx, member, rows, input);
          } else {
            if (input.version !== draft.version) conflict();
            const { warehouseId, rows } = draft.payload as Count;
            await tx.$queryRaw`SELECT variant_id FROM inventory WHERE business_id=${businessId}::uuid AND warehouse_id=${warehouseId}::uuid ORDER BY variant_id FOR UPDATE`;
            const available = await tx.inventory.findMany({
              where: { businessId, warehouseId },
            });
            const latest = new Map(available.map((b) => [b.variantId, b]));
            for (const row of rows) {
              const b = latest.get(row.variantId) ?? conflict();
              const amount = input.quantities[row.variantId];
              if (amount !== undefined) {
                row.quantity = amount;
                if (amount !== null) row.changed = false;
              }
              if (row.revision !== b.revision) {
                row.changed = row.changed || row.quantity !== null;
                row.quantity = null;
                row.current = b.available;
                row.revision = b.revision;
              }
            }
            if (!input.confirm || rows.some((r) => r.changed)) {
              const result = await tx.stockSession.updateMany({
                where,
                data: {
                  version: { increment: 1 },
                  payload: payload({ warehouseId, rows }),
                },
              });
              if (result.count !== 1) conflict();
              return {
                id: draft.id,
                version: draft.version + 1,
                warehouseId,
                rows,
              };
            }
            if (!rows.some((r) => r.quantity !== null))
              throw new BadRequestException();
            for (const row of rows)
              if (row.quantity !== null && row.quantity !== row.current)
                await move(
                  tx,
                  businessId,
                  memberId,
                  row.variantId,
                  row.quantity - row.current,
                  'Stock count ' + input.id,
                  undefined,
                  warehouseId,
                );
          }
          if ((await tx.stockSession.deleteMany({ where })).count !== 1)
            conflict();
          return { done: true, id: draft.id };
        };
        return input.action === 'review' && !input.confirm
          ? execute()
          : withIdempotency(
              tx,
              member,
              'stock.' + input.action,
              key,
              input,
              execute,
            );
      },
      30000,
    );
  }
  private async preview(tx: Tx, businessId: string, lines: ImportLine[]) {
    const locations = await tx.warehouse.findMany({ where: { businessId } });
    const variants = await tx.productVariant.findMany({
      where: {
        businessId,
        sku: { in: lines.map((r) => r.sku), mode: 'insensitive' },
      },
      include: { product: true, inventory: true },
    });
    const rows: Preview[] = [],
      invalid: number[] = [];
    const seen = new Set<string>(),
      groups = new Map<string, string>();
    for (const line of lines) {
      const location = locations.find((l) =>
        line.warehouse
          ? l.code.toUpperCase() === line.warehouse.toUpperCase()
          : l.isDefault,
      );
      const matches = variants.filter(
        (v) => v.sku.toLowerCase() === line.sku.toLowerCase(),
      );
      const v = matches[0],
        b = v?.inventory.find((i) => i.warehouseId === location?.id);
      const pair = JSON.stringify([line.sku.toLowerCase(), location?.id]);
      if (
        !location ||
        seen.has(pair) ||
        matches.length > 1 ||
        (v &&
          (!b ||
            v.sku !== line.sku ||
            combination(optionsSchema.parse(v.options)) !==
              combination(line.options)))
      ) {
        invalid.push(line.line);
        continue;
      }
      seen.add(pair);
      if (v && groups.has(line.group) && groups.get(line.group) !== v.productId)
        invalid.push(line.line);
      if (v) groups.set(line.group, v.productId);
      rows.push({
        ...line,
        warehouseId: location.id,
        warehouse: location.code,
        variantId: v?.id ?? null,
        productId: v?.productId ?? null,
        current: b?.available ?? 0,
        revision: b?.revision ?? 0,
        currentPrice: v?.price.toString() ?? null,
        currentName: v?.product.name ?? null,
      });
    }
    return { rows, invalid };
  }
  private async apply(
    tx: Tx,
    m: BusinessMember,
    rows: Preview[],
    input: Extract<Work, { action: 'apply' }>,
  ) {
    const { businessId } = m;
    const products = new Map(
      rows.flatMap((r) =>
        r.productId ? [[r.group, r.productId] as const] : [],
      ),
    );
    const created = new Map<string, string>();
    for (const [i, row] of rows.entries()) {
      const action = input.choices[i];
      if (action === 'skip') continue;
      let variantId = row.variantId;
      if (!variantId) {
        if (action !== 'new') throw new BadRequestException();
        variantId = created.get(row.sku) ?? null;
        if (!variantId) {
          let productId = products.get(row.group);
          if (!productId) {
            productId = (
              await tx.product.create({ data: { businessId, name: row.name } })
            ).id;
            products.set(row.group, productId);
          } else {
            const siblings = await tx.productVariant.findMany({
              where: { businessId, productId },
            });
            if (
              siblings.some(
                (s) =>
                  combination(optionsSchema.parse(s.options)) ===
                  combination(row.options),
              )
            )
              conflict();
          }
          const v = await this.catalog.createVariantWithInventory(
            tx,
            businessId,
            m.id,
            productId,
            {
              sku: row.sku,
              price: row.price,
              stock: 0,
              reorder: 5,
              warehouseId: row.warehouseId,
              label: optionLabel(row.options) || undefined,
            },
            row.options,
          );
          variantId = v.id;
          created.set(row.sku, v.id);
        }
      } else if (action === 'details') {
        await tx.productVariant.update({
          where: { businessId_id: { businessId, id: variantId } },
          data: { price: BigInt(row.price) },
        });
        if (row.name !== row.currentName && row.productId)
          await tx.product.update({
            where: { businessId_id: { businessId, id: row.productId } },
            data: { name: row.name },
          });
        continue;
      } else if (action !== 'replace') throw new BadRequestException();
      if (row.quantity !== row.current)
        await move(
          tx,
          businessId,
          m.id,
          variantId,
          row.quantity - row.current,
          'Import ' + input.id,
          undefined,
          row.warehouseId,
        );
    }
  }
}
