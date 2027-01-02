import prisma from '../config/prisma.js';
import { Prisma } from '../generated/prisma/client.js';
import { lastDays } from '../utils/days.js';
import { currentMonth, currentPlan, PLANS, PlanId } from '../utils/plans.js';
import { RELEASED } from './wallet.service.js';

const SOON = 7 * 86_400_000;
const SOLD = ['PAID', 'SHIPPED'];
type DayRow = { day: string; count: number; amount: number };

/** Nombre de lignes et somme par jour de Douala (les dates sont enregistrées en UTC). */
const perDay = (table: string, date: string, amount: string, where: string, from: string) => {
  const day = `to_char(${date} + interval '1 hour', 'YYYY-MM-DD')`; // Douala : UTC+1 toute l'année
  return prisma.$queryRaw<DayRow[]>`
    SELECT ${Prisma.raw(day)} AS day, count(*)::int AS count, coalesce(sum(${Prisma.raw(amount)}), 0)::float8 AS amount
    FROM ${Prisma.raw(table)} WHERE ${Prisma.raw(where)} AND ${Prisma.raw(day)} >= ${from} GROUP BY 1`;
};

export const readStats = async (days: number, now = new Date()) => {
  const all = lastDays(days * 2, now);
  const range = all.slice(days);
  const from = all[0]!;
  const start = range[0]!;

  const [signups, revenue, orders, online, bookings, active, activeUsers, users, agents, contacts, credited, withdrawn, payoutsOpen, revenueTotal, steps] = await Promise.all([
    perDay('users', 'created_at', '0', 'true', from),
    perDay('payments', 'paid_at', 'amount', `status = 'SUCCESS'`, from),
    perDay('orders', 'created_at', 'total_amount', `status <> 'CANCELLED'`, from),
    perDay('orders', 'paid_online_at', 'total_amount', 'paid_online_at IS NOT NULL', from),
    perDay('booking', '"createdAt"', '0', `status <> 'CANCELLED'`, from),
    prisma.activeDay.groupBy({ by: ['day'], where: { day: { gte: start } }, _count: { _all: true } }),
    prisma.activeDay.groupBy({ by: ['userId'], where: { day: { gte: start } } }),
    prisma.user.findMany({ select: { plan: true, planUntil: true, suspendedAt: true } }),
    prisma.agent.groupBy({ by: ['status'], _count: { _all: true } }),
    prisma.monthlyContact.count({ where: { month: currentMonth(now) } }),
    prisma.order.aggregate({ where: { paidOnlineAt: { not: null } }, _sum: { netAmount: true } }),
    prisma.payout.aggregate({ where: { status: { notIn: RELEASED } }, _sum: { amount: true } }),
    prisma.payout.aggregate({ where: { status: { notIn: ['SUCCESS', ...RELEASED] } }, _sum: { amount: true }, _count: { _all: true } }),
    prisma.payment.aggregate({ where: { status: 'SUCCESS' }, _sum: { amount: true } }),
    Promise.all([
      prisma.user.count({ where: { agents: { some: {} } } }),
      prisma.user.count({ where: { monthlyContacts: { some: {} } } }),
      prisma.user.count({ where: { OR: [{ orders: { some: {} } }, { agents: { some: { bookableResources: { some: { bookings: { some: {} } } } } } }] } }),
      prisma.user.count({ where: { payments: { some: { status: 'SUCCESS' } } } }),
    ]),
  ]);

  /** Total de la période et de celle d'avant. */
  const compare = (rows: DayRow[], key: 'count' | 'amount') => {
    const sum = (list: DayRow[]) => list.reduce((total, r) => total + r[key], 0);
    return { value: sum(rows.filter((r) => r.day >= start)), previous: sum(rows.filter((r) => r.day < start)) };
  };
  const plans = Object.fromEntries(Object.keys(PLANS).map((id) => [id, 0])) as Record<PlanId, number>;
  for (const user of users) plans[currentPlan(user, now).id]++;
  const on = (rows: DayRow[], day: string) => rows.find((r) => r.day === day);
  const [withAgent, served, sold, paid] = steps;

  return {
    days,
    suspended: users.filter((u) => u.suspendedAt).length,
    expiring: users.filter((u) => u.planUntil && u.planUntil > now && u.planUntil.getTime() <= now.getTime() + SOON).length,
    users: { total: users.length, active: activeUsers.length, signups: compare(signups, 'count') },
    revenue: { ...compare(revenue, 'amount'), total: revenueTotal._sum.amount ?? 0 },
    orders: { ...compare(orders, 'count'), amount: compare(orders, 'amount').value },
    online: compare(online, 'amount'),
    bookings: compare(bookings, 'count'),
    agents: {
      total: agents.reduce((total, a) => total + a._count._all, 0),
      connected: agents.find((a) => a.status === 'CONNECTED')?._count._all ?? 0,
    },
    contactsThisMonth: contacts,
    owed: (credited._sum.netAmount ?? 0) - (withdrawn._sum.amount ?? 0),
    payoutsOpen: { count: payoutsOpen._count._all, amount: payoutsOpen._sum.amount ?? 0 },
    plans,
    steps: { signedUp: users.length, withAgent, served, sold, paid },
    series: range.map((day) => ({
      day,
      signups: on(signups, day)?.count ?? 0,
      active: active.find((a) => a.day === day)?._count._all ?? 0,
      orders: on(orders, day)?.count ?? 0,
      revenue: on(revenue, day)?.amount ?? 0,
    })),
  };
};

export const USER_FILTERS = ['ALL', 'PAYING', 'NO_AGENT', 'OFFLINE', 'INACTIVE', 'EXPIRING', 'SUSPENDED'] as const;
export type UserFilter = (typeof USER_FILTERS)[number];
const PAGE = 25;

const filterWhere = (filter: UserFilter, now: Date): Prisma.UserWhereInput => {
  switch (filter) {
    case 'PAYING': return { plan: { not: 'DECOUVERTE' }, OR: [{ planUntil: null }, { planUntil: { gt: now } }] };
    case 'EXPIRING': return { plan: { not: 'DECOUVERTE' }, planUntil: { gt: now, lte: new Date(now.getTime() + SOON) } };
    case 'SUSPENDED': return { suspendedAt: { not: null } };
    case 'NO_AGENT': return { agents: { none: {} } };
    case 'OFFLINE': return { agents: { some: {}, none: { status: 'CONNECTED' } } };
    case 'INACTIVE': {
      const limit = new Date(now.getTime() - 14 * 86_400_000);
      return { createdAt: { lt: limit }, OR: [{ lastSeenAt: null }, { lastSeenAt: { lt: limit } }] };
    }
    default: return {};
  }
};

export const findUsers = async (search: string, filter: UserFilter, page: number, now = new Date()) => {
  const contains = { contains: search, mode: 'insensitive' } as const;
  const where: Prisma.UserWhereInput = {
    AND: [filterWhere(filter, now), search ? { OR: [{ email: contains }, { name: contains }, { agents: { some: { businessName: contains } } }] } : {}],
  };
  const [total, users] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * PAGE, take: PAGE,
      select: {
        id: true, name: true, email: true, createdAt: true, lastSeenAt: true, suspendedAt: true, plan: true, planUntil: true,
        agents: { select: { status: true, businessName: true }, orderBy: { createdAt: 'asc' } },
        _count: { select: { orders: true, monthlyContacts: { where: { month: currentMonth(now) } } } },
      },
    }),
  ]);
  return {
    total, page, pages: Math.max(1, Math.ceil(total / PAGE)),
    users: users.map(({ agents, _count, plan, planUntil, ...user }) => ({
      ...user,
      plan: currentPlan({ plan, planUntil }, now).id,
      planUntil,
      business: agents[0]?.businessName ?? null,
      agents: agents.length,
      connected: agents.filter((a) => a.status === 'CONNECTED').length,
      contacts: _count.monthlyContacts,
      orders: _count.orders,
    })),
  };
};

/** Fiche d'un commerçant, avec ses dernières commandes et réservations. */
export const readUser = async (id: string, now = new Date()) => {
  const user = await prisma.user.findUnique({
    where: { id },
    select: {
      id: true, name: true, email: true, modules: true, createdAt: true, lastSeenAt: true, plan: true, planUntil: true, onlinePayments: true,
      isAdmin: true, suspendedAt: true, suspendedReason: true, adminNote: true,
      adminActions: { orderBy: { createdAt: 'desc' }, take: 20, select: { id: true, admin: true, title: true, detail: true, createdAt: true } },
      agents: { orderBy: { createdAt: 'desc' }, select: { id: true, name: true, businessName: true, domain: true, status: true, replyMode: true, createdAt: true } },
      payments: { orderBy: { createdAt: 'desc' }, take: 20, select: { id: true, plan: true, months: true, amount: true, phone: true, status: true, failure: true, createdAt: true } },
      payouts: { orderBy: { createdAt: 'desc' }, take: 20, select: { id: true, amount: true, operator: true, status: true, failure: true, createdAt: true } },
      orders: { orderBy: { createdAt: 'desc' }, take: 20, select: { id: true, customer_name: true, customerPhone: true, location: true, totalAmount: true, status: true, paidOnlineAt: true, createdAt: true } },
      _count: { select: { products: true, activeDays: { where: { day: { gte: lastDays(30, now)[0]! } } } } },
    },
  });
  if (!user) return null;
  const ofUser = { resource: { agent: { userId: id } } };
  const [orders, sold, paid, bookings, recentBookings, months] = await Promise.all([
    prisma.order.count({ where: { userId: id } }),
    prisma.order.aggregate({ where: { userId: id, status: { in: SOLD } }, _sum: { totalAmount: true } }),
    prisma.payment.aggregate({ where: { userId: id, status: 'SUCCESS' }, _sum: { amount: true } }),
    prisma.booking.count({ where: ofUser }),
    prisma.booking.findMany({ where: ofUser, orderBy: { createdAt: 'desc' }, take: 20, select: { id: true, customerName: true, customerPhone: true, startDate: true, status: true, createdAt: true, resource: { select: { title: true } } } }),
    prisma.monthlyContact.groupBy({ by: ['month'], where: { userId: id }, _count: { _all: true }, orderBy: { month: 'desc' }, take: 6 }),
  ]);
  const { _count, plan, planUntil, ...rest } = user;
  const current = currentPlan({ plan, planUntil }, now);
  const month = currentMonth(now);
  return {
    ...rest,
    plan: current.id,
    planUntil: current.id === plan ? planUntil : null,
    limits: { agents: current.agents, contacts: current.contacts },
    contacts: months.find((m) => m.month === month)?._count._all ?? 0,
    months: months.map((m) => ({ month: m.month, contacts: m._count._all })),
    activeDays: _count.activeDays,
    products: _count.products,
    totals: { orders, sold: sold._sum.totalAmount ?? 0, bookings, paid: paid._sum.amount ?? 0 },
    bookings: recentBookings.map(({ resource, ...b }) => ({ ...b, title: resource.title })),
  };
};

type Customer = {
  phone: string | null; name: string | null; location: string | null;
  orders: number; spent: number; bookings: number; lastAt: Date | null; lastMonth: string | null; total: number;
};

/** Clients d'un commerçant : commandes, réservations et personnes servies par l'agent, regroupées par numéro. */
export const findCustomers = async (userId: string, search: string, page: number) => {
  const like = `%${search.replace(/[\\%_]/g, '\\$&')}%`;
  const digits = search.replace(/\D/g, '');
  const rows = await prisma.$queryRaw<Customer[]>`
    WITH found AS (
      SELECT customer_phone AS raw, customer_name AS name, location, 1 AS orders, 0 AS bookings,
        CASE WHEN status IN ('PAID', 'SHIPPED') THEN total_amount ELSE 0 END AS spent, created_at AS at, NULL AS month
      FROM orders WHERE "userId" = ${userId}
      UNION ALL
      SELECT b."customerPhone", b."customerName", NULL, 0, 1, 0, b."createdAt", NULL
      FROM booking b JOIN "Bookable_resource" r ON r.id = b."bookableResourceId" JOIN agents a ON a.id = r."agentId" WHERE a.user_id = ${userId}
      UNION ALL
      SELECT phone, NULL, NULL, 0, 0, 0, NULL, month FROM monthly_contacts WHERE user_id = ${userId}
    ), cleaned AS (
      SELECT *, regexp_replace(split_part(coalesce(raw, ''), '@', 1), '\\D', '', 'g') AS number FROM found
    ), keyed AS (
      SELECT *, CASE WHEN number ~ '^[26][0-9]{8}$' THEN '237' || number ELSE nullif(number, '') END AS phone FROM cleaned
    ), grouped AS (
      SELECT max(phone) AS phone,
        (array_agg(name ORDER BY at DESC NULLS LAST) FILTER (WHERE name <> ''))[1] AS name,
        (array_agg(location ORDER BY at DESC NULLS LAST) FILTER (WHERE location <> ''))[1] AS location,
        sum(orders)::int AS orders, sum(spent)::float8 AS spent, sum(bookings)::int AS bookings, max(at) AS "lastAt", max(month) AS "lastMonth"
      FROM keyed GROUP BY coalesce(phone, 'nom:' || lower(coalesce(name, '')))
    )
    SELECT *, count(*) OVER ()::int AS total FROM grouped
    WHERE ${search} = '' OR name ILIKE ${like} OR (${digits} <> '' AND phone LIKE '%' || ${digits} || '%')
    ORDER BY greatest("lastAt", to_timestamp("lastMonth", 'YYYY-MM')::timestamp) DESC NULLS LAST, phone
    LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`;
  const total = rows[0]?.total ?? 0;
  return { total, page, pages: Math.max(1, Math.ceil(total / PAGE)), customers: rows.map(({ total: _total, ...c }) => c) };
};
