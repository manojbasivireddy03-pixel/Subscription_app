import { routes } from '@fsm/contract';
import type { FastifyInstance } from 'fastify';
import { registerRoute } from '../../core/route';
import { createSale, getSale, listCustomers, listSales, updatePayment } from './service';

export function registerSalesRoutes(app: FastifyInstance): void {
  registerRoute(app, routes.customers.list, ({ query }, ctx) => listCustomers(ctx, query));

  registerRoute(app, routes.sales.list, ({ query }, ctx) => listSales(ctx, query));

  registerRoute(app, routes.sales.get, ({ params }, ctx) => getSale(ctx, params.id));

  registerRoute(app, routes.sales.create, ({ body, actor }, ctx) => createSale(ctx, actor, body));

  registerRoute(app, routes.sales.updatePayment, ({ params, body }, ctx) =>
    updatePayment(ctx, params.id, body),
  );
}
