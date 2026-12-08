import { routes } from '@fsm/contract';
import type { FastifyInstance } from 'fastify';
import { registerRoute } from '../../core/route';
import {
  createItemModel,
  deleteItemModel,
  listItemModels,
  listReceipts,
  moveStock,
  receiveStock,
  updateItemModel,
} from './service';

export function registerStockRoutes(app: FastifyInstance): void {
  registerRoute(app, routes.stock.models, ({ query }, ctx) => listItemModels(ctx, query));
  registerRoute(app, routes.stock.createModel, ({ body }, ctx) => createItemModel(ctx, body));
  registerRoute(app, routes.stock.updateModel, ({ params, body }, ctx) =>
    updateItemModel(ctx, params.id, body),
  );
  registerRoute(app, routes.stock.deleteModel, ({ params }, ctx) =>
    deleteItemModel(ctx, params.id),
  );
  registerRoute(app, routes.stock.receipts, ({ params }, ctx) => listReceipts(ctx, params.id));
  registerRoute(app, routes.stock.receive, ({ body, actor }, ctx) =>
    receiveStock(ctx, actor, body),
  );
  registerRoute(app, routes.stock.move, ({ params, body, actor }, ctx) =>
    moveStock(ctx, actor, params.id, body),
  );
}
