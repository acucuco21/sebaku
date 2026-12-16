import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { isCalendarDay, isTestOrder, koreaDay, salesReport, transactionStates } from '../accounting.js';
import { WORKSHOPS } from '../catalog.js';
import { createOrderMailer } from '../order-mail.js';
import {
  addAuditToDb,
  createOrderInDb,
  deleteSessionFromDb,
  getPublicContent,
  getPublicProducts,
  getSessionFromDb,
  getSessionWithUserFromDb,
  getUserByUsernameFromDb,
  loadStore,
  saveSessionToDb,
  updateContentInDb,
  updateOrderEmailInDb,
  updateOrderStatusInDb,
  upsertProductInDb,
  upsertUserInDb,
} from '../lib/db.js';

const IS_PROD = process.env.NODE_ENV === 'production';
const COOKIE_NAME = 'kongne_session';
const SESSION_TTL = 8 * 60 * 60 * 1000;
const loginAttempts = new Map();
const sendingOrders = new Set();

let mailerPromise;
async function getOrderMailer() {
  if (!mailerPromise) {
    mailerPromise = createOrderMailer().catch(() => null);
  }
  return await mailerPromise;
}

function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  return { salt, hash: scryptSync(password, salt, 64).toString('hex') };
}

function passwordMatches(password, user) {
  const candidate = Buffer.from(hashPassword(password, user.salt).hash, 'hex');
  const expected = Buffer.from(user.passwordHash, 'hex');
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

function createUser(username, password, role, mustChangePassword = false) {
  const { salt, hash } = hashPassword(password);
  return {
    id: randomBytes(12).toString('hex'),
    username,
    role,
    salt,
    passwordHash: hash,
    mustChangePassword,
    createdAt: new Date().toISOString(),
  };
}

function makeAudit(action, actor, target, before, after) {
  return {
    id: randomBytes(12).toString('hex'),
    action,
    actor: actor?.username || 'system',
    target,
    before: before ?? null,
    after: after ?? null,
    at: new Date().toISOString(),
  };
}

async function ensureBootstrapAdmin(store) {
  if (store.users.some((user) => user.role === 'admin')) return;
  const username = process.env.BOOTSTRAP_ADMIN_ID || '';
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD || '';
  if (!username || !password) return;
  if (!/^[A-Za-z0-9_]{4,24}$/.test(username) || (IS_PROD && password.length < 12)) return;

  const admin = createUser(username, password, 'admin', true);
  await upsertUserInDb(admin);
  store.users.push(admin);
}

function send(res, status, payload, headers = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...headers,
  });
  res.end(body);
}

async function cookieSession(req) {
  const cookie = req.headers.cookie || '';
  const match = cookie.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${COOKIE_NAME}=`));
  if (!match) return null;
  const sid = match.slice(COOKIE_NAME.length + 1);
  if (!sid) return null;
  const session = await getSessionFromDb(sid);
  if (!session || session.expiresAt < Date.now()) {
    if (session) await deleteSessionFromDb(sid);
    return null;
  }
  return session;
}

function currentUser(store, session) {
  return store.users.find((user) => user.id === session?.userId) || null;
}

function publicUser(user) {
  return user
    ? { id: user.id, username: user.username, role: user.role, mustChangePassword: Boolean(user.mustChangePassword) }
    : null;
}

async function createAndSetSession(res, user) {
  const id = randomBytes(32).toString('base64url');
  const session = {
    id,
    userId: user?.id || null,
    csrf: randomBytes(24).toString('base64url'),
    expiresAt: Date.now() + SESSION_TTL,
  };
  await saveSessionToDb(session);
  res.setHeader(
    'set-cookie',
    `${COOKIE_NAME}=${id}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_TTL / 1000}${IS_PROD ? '; Secure' : ''}`
  );
  return session;
}

function requireCsrf(req, res, session) {
  if (!session || req.headers['x-csrf-token'] !== session.csrf) {
    send(res, 403, { error: '요청을 확인할 수 없습니다. 새로고침 후 다시 시도해 주세요.' });
    return false;
  }
  return true;
}

function requireAdmin(req, res, store, session, { allowPasswordChange = false } = {}) {
  const user = currentUser(store, session);
  if (!user || user.role !== 'admin') {
    send(res, 403, { error: '관리자 권한이 필요합니다.' });
    return null;
  }
  if (user.mustChangePassword && !allowPasswordChange) {
    send(res, 403, { error: '관리자 비밀번호를 먼저 변경해 주세요.', code: 'PASSWORD_CHANGE_REQUIRED' });
    return null;
  }
  return user;
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
    return req.body;
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1_000_000) throw Object.assign(new Error('요청이 너무 큽니다.'), { status: 413 });
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body;
  } catch {
    throw Object.assign(new Error('JSON 요청을 읽을 수 없습니다.'), { status: 400 });
  }
}

function rateLimited(key, limit = 10) {
  const now = Date.now();
  const entry = loginAttempts.get(key) || { count: 0, until: now + 10 * 60 * 1000 };
  if (entry.until < now) {
    entry.count = 0;
    entry.until = now + 10 * 60 * 1000;
  }
  entry.count += 1;
  loginAttempts.set(key, entry);
  return entry.count > limit;
}

function validText(value, max, label, required = false) {
  const result = String(value ?? '').trim();
  if ((required && !result) || result.length > max) {
    throw Object.assign(new Error(`${label} 입력을 확인해 주세요.`), { status: 400 });
  }
  return result;
}

function optionalInteger(value, label) {
  const input = typeof value === 'string' ? value.trim() : value;
  if (input == null || input === '') return null;
  const amount = typeof input === 'string' && /^\d+$/.test(input) ? Number(input) : input;
  if (!Number.isSafeInteger(amount) || amount < 0) {
    throw Object.assign(new Error(`${label}은 0 이상의 정수로 입력해 주세요.`), { status: 400 });
  }
  return amount;
}

function addressLine(value, max, label, required = false) {
  if ((value != null && typeof value !== 'string') || /[\u0000-\u001f\u007f]/.test(value ?? '')) {
    throw Object.assign(new Error(`${label} 입력을 확인해 주세요.`), { status: 400 });
  }
  return validText(value, max, label, required);
}

function isVisible(product) {
  return product.active !== false && !product.archivedAt;
}

function publicProduct({ costPrice, archivedAt, ...product }) {
  return product;
}

function buyerOrder(order) {
  const { id, createdAt, source, status, total, lines, paymentStatus, emailStatus } = order;
  return {
    id,
    createdAt,
    source,
    status,
    total,
    paymentStatus,
    emailStatus,
    ...transactionStates(order),
    demo: isTestOrder(order),
    lines: lines.map(({ productId, name, category, qty, unitPrice }) => ({
      productId,
      name,
      category,
      qty,
      unitPrice,
    })),
  };
}

function transactionOrder(order, username) {
  const name = typeof order.buyerName === 'string' ? order.buyerName.trim() : '';
  return { ...buyerOrder(order), buyerName: name || username || '비회원' };
}

function ordersByDate(a, b) {
  return Date.parse(b.createdAt) - Date.parse(a.createdAt);
}

function sendOrderResult(res, status, order) {
  return send(res, status, {
    order: buyerOrder(order),
    payment: { mode: isTestOrder(order) ? 'demo' : 'unconfigured' },
  });
}

function validOrderKey(key) {
  return typeof key === 'string' && /^[a-f0-9]{32}$/.test(key);
}

function guestOrderKey(key) {
  return createHash('sha256').update('guest-order:').update(key).digest();
}

function isSameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  return origin === `http://${req.headers.host}` || origin === `https://${req.headers.host}`;
}

async function deliverOrderEmail(order, actor, orderMailer) {
  if (order.emailStatus === 'sent' || sendingOrders.has(order.id)) return;
  sendingOrders.add(order.id);
  const previous = order.emailStatus;
  try {
    try {
      await orderMailer(order);
      order.emailStatus = 'sent';
      order.emailSentAt = new Date().toISOString();
    } catch (error) {
      order.emailStatus = 'failed';
      console.error(`주문 메일 발송 실패 (${order.id}):`, error.code || 'SMTP_ERROR');
    }
    await updateOrderEmailInDb({
      id: order.id,
      emailStatus: order.emailStatus,
      emailSentAt: order.emailSentAt || null,
    });
    await addAuditToDb(
      makeAudit('order-email-attempted', actor, order.id, { emailStatus: previous }, { emailStatus: order.emailStatus })
    );
  } finally {
    sendingOrders.delete(order.id);
  }
}

const orderTransitions = {
  requested: ['preparing', 'cancelled'],
  preparing: ['completed', 'cancelled'],
};

export default async function handler(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const path = url.pathname;
  const method = req.method || 'GET';

  try {
    const orderMailer = await getOrderMailer();

    if (method === 'GET' && path === '/api/health') {
      return send(res, 200, {
        service: 'kongne-shop',
        orderEmailEnabled: Boolean(orderMailer),
        storage: 'supabase',
      });
    }

    if (path.startsWith('/api/') && method !== 'GET' && !isSameOrigin(req)) {
      return send(res, 403, { error: '허용되지 않은 출처입니다.' });
    }

    if (method === 'GET' && path === '/api/products') {
      const products = await getPublicProducts();
      return send(res, 200, { products });
    }

    if (method === 'GET' && path === '/api/content') {
      const content = await getPublicContent();
      return send(res, 200, { ...content, orderEmailEnabled: Boolean(orderMailer) });
    }

    if (method === 'GET' && path === '/api/session') {
      const cookie = req.headers.cookie || '';
      const match = cookie.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${COOKIE_NAME}=`));
      const sid = match ? match.slice(COOKIE_NAME.length + 1) : '';
      const sessionData = sid ? await getSessionWithUserFromDb(sid) : null;
      if (sessionData?.session) {
        return send(res, 200, {
          user: publicUser(sessionData.user),
          csrfToken: sessionData.session.csrf,
          accountingDemo: false,
        });
      }
      const created = await createAndSetSession(res, null);
      return send(res, 200, {
        user: null,
        csrfToken: created.csrf,
        accountingDemo: false,
      });
    }

    if (method === 'POST' && path === '/api/auth/login') {
      const body = await readBody(req);
      const username = validText(body.username, 100, '아이디', true);
      const key = `${req.socket?.remoteAddress || 'unknown'}:${username.toLowerCase()}`;
      if (rateLimited(key)) {
        return send(res, 429, { error: '로그인 시도가 많습니다. 잠시 후 다시 시도해 주세요.' });
      }
      const found = await getUserByUsernameFromDb(username);
      if (!found || found.demoOnly || !passwordMatches(String(body.password || ''), found)) {
        return send(res, 401, { error: '아이디 또는 비밀번호를 확인해 주세요.' });
      }
      loginAttempts.delete(key);
      const nextSession = await createAndSetSession(res, found);
      return send(res, 200, { user: publicUser(found), csrfToken: nextSession.csrf });
    }

    if (method === 'POST' && path === '/api/auth/logout') {
      const session = await cookieSession(req);
      if (!requireCsrf(req, res, session)) return;
      if (session?.id) await deleteSessionFromDb(session.id);
      return send(
        res,
        200,
        { ok: true },
        { 'set-cookie': `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${IS_PROD ? '; Secure' : ''}` }
      );
    }

    const store = await loadStore();
    await ensureBootstrapAdmin(store);

    const session = await cookieSession(req);
    const user = currentUser(store, session);

    if (method === 'POST' && path === '/api/auth/signup') {
      const body = await readBody(req);
      if (rateLimited(`signup:${req.socket?.remoteAddress || 'unknown'}`, 5)) {
        return send(res, 429, { error: '회원가입 요청이 많습니다. 잠시 후 다시 시도해 주세요.' });
      }
      const username = validText(body.username, 24, '아이디', true);
      const password = String(body.password || '');
      if (!/^[A-Za-z0-9_]{4,24}$/.test(username)) {
        return send(res, 400, { error: '아이디는 영문·숫자·밑줄 4~24자로 입력해 주세요.' });
      }
      if (password.length < 12 || password.length > 128) {
        return send(res, 400, { error: '비밀번호는 12자 이상 128자 이하로 설정해 주세요.' });
      }
      if (store.users.some((entry) => entry.username.toLowerCase() === username.toLowerCase())) {
        return send(res, 409, { error: '이미 사용 중인 아이디입니다.' });
      }
      const created = createUser(username, password, 'customer');
      await upsertUserInDb(created);
      const nextSession = await createAndSetSession(res, created);
      return send(res, 201, { user: publicUser(created), csrfToken: nextSession.csrf });
    }

    if (method === 'POST' && path === '/api/auth/change-password') {
      if (!requireCsrf(req, res, session)) return;
      const admin = requireAdmin(req, res, store, session, { allowPasswordChange: true });
      if (!admin) return;
      const body = await readBody(req);
      const current = String(body.currentPassword || '');
      const next = String(body.newPassword || '');
      if (!passwordMatches(current, admin)) {
        return send(res, 401, { error: '현재 비밀번호를 확인해 주세요.' });
      }
      if (next.length < 12 || next.length > 128 || next === current) {
        return send(res, 400, { error: '새 비밀번호는 현재 비밀번호와 다르게 12자 이상 입력해 주세요.' });
      }
      const before = { mustChangePassword: admin.mustChangePassword };
      const credentials = hashPassword(next);
      Object.assign(admin, { salt: credentials.salt, passwordHash: credentials.hash, mustChangePassword: false });
      await upsertUserInDb(admin);
      await addAuditToDb(makeAudit('admin-password-changed', admin, admin.id, before, { mustChangePassword: false }));
      return send(res, 200, { user: publicUser(admin) });
    }

    if (method === 'GET' && path === '/api/orders/mine') {
      if (!user) return send(res, 401, { error: '내 주문을 확인하려면 로그인해 주세요.' });
      return send(res, 200, {
        orders: store.orders
          .filter((order) => order.buyerUserId === user.id)
          .sort(ordersByDate)
          .map((order) => transactionOrder(order, user.username)),
      });
    }

    if (method === 'POST' && path === '/api/orders/lookup') {
      if (!requireCsrf(req, res, session)) return;
      const { id, key } = await readBody(req);
      const order = typeof id === 'string' && store.orders.find((entry) => entry.id === id);
      const isOwner = order && user && order.buyerUserId === user.id;
      const hasGuestKey =
        order &&
        !order.buyerUserId &&
        validOrderKey(key) &&
        order.guestKeyHash &&
        timingSafeEqual(guestOrderKey(key), Buffer.from(order.guestKeyHash, 'hex'));
      if (!isOwner && !hasGuestKey) {
        return send(res, 404, { error: '주문을 찾을 수 없습니다. 저장한 조회 링크나 주문한 계정을 확인해 주세요.' });
      }
      return sendOrderResult(res, 200, order);
    }

    if (method === 'POST' && path === '/api/orders') {
      if (!requireCsrf(req, res, session)) return;
      const body = await readBody(req);
      if (!Array.isArray(body?.items) || body.items.length < 1 || body.items.length > 30) {
        return send(res, 400, { error: '주문 상품을 확인해 주세요.' });
      }
      if (body.mode != null && !['demo', 'email'].includes(body.mode)) {
        return send(res, 400, { error: '주문 방식을 확인해 주세요.' });
      }
      const emailOrder = body.mode === 'email';
      let requestKey;
      let shipping;
      if ((emailOrder || body.requestId != null) && !validOrderKey(body.requestId)) {
        return send(res, 400, { error: '주문서를 새로 열고 다시 시도해 주세요.' });
      }
      if (body.requestId) {
        requestKey = createHash('sha256').update(session.csrf).update(body.requestId).digest('hex');
        const saved = store.orders.find((order) => order.requestKey === requestKey);
        if (saved) return sendOrderResult(res, 200, saved);
      }
      if (emailOrder) {
        if (!orderMailer) {
          return send(res, 503, { error: '현재 주문 메일을 설정 중입니다. 잠시 후 다시 시도해 주세요.' });
        }
        shipping = {
          address: addressLine(body.address, 180, '배송 주소', true),
          detail: addressLine(body.addressDetail, 100, '상세 주소'),
        };
      }

      const lines = [];
      const productIds = new Set();
      for (const item of body.items) {
        const product = store.products.find((entry) => entry.id === item?.id && isVisible(entry));
        if (!product) {
          return send(res, 409, { error: '판매 목록에서 내려간 상품이 있습니다. 장바구니를 확인해 주세요.' });
        }
        if (productIds.has(product.id)) {
          return send(res, 400, { error: '장바구니에 중복 상품이 있습니다.' });
        }
        if (!Number.isSafeInteger(product.price) || product.price < 0) {
          return send(res, 409, { error: '가격이 정해지지 않은 상품은 주문할 수 없습니다.' });
        }
        if (emailOrder && !Number.isSafeInteger(item.unitPrice)) {
          return send(res, 400, { error: '주문가를 확인할 수 없습니다. 페이지를 새로고침해 주세요.' });
        }
        if (item.unitPrice != null && item.unitPrice !== product.price) {
          return send(res, 409, { error: '상품 가격이 변경됐습니다. 바뀐 금액을 확인한 뒤 다시 요청해 주세요.' });
        }
        const quantity = Number(item.qty);
        if (!Number.isSafeInteger(product.stock) || !Number.isInteger(quantity) || quantity < 1 || quantity > 999 || quantity > product.stock) {
          return send(res, 409, { error: '상품 재고를 다시 확인해 주세요.' });
        }
        productIds.add(product.id);
        lines.push({
          productId: product.id,
          name: product.name,
          category: product.category,
          qty: quantity,
          unitPrice: product.price,
          unitCostSnapshot: product.costPrice == null ? null : Number(product.costPrice),
        });
      }

      const total = lines.reduce((sum, line) => sum + line.qty * line.unitPrice, 0);
      if (!Number.isSafeInteger(total)) {
        return send(res, 400, { error: '주문 금액이 유효한 범위를 벗어났습니다.' });
      }
      if (emailOrder && rateLimited(`order-email:${req.socket?.remoteAddress || 'unknown'}`, 30)) {
        return send(res, 429, { error: '주문 요청이 많습니다. 잠시 후 다시 시도해 주세요.' });
      }

      const prefix = emailOrder ? 'ORDER' : 'DEMO';
      const order = {
        id: `${prefix}-${Date.now().toString(36).toUpperCase()}-${randomBytes(3).toString('hex').toUpperCase()}`,
        createdAt: new Date().toISOString(),
        lines,
        total,
        paymentMethod: emailOrder ? 'unconfigured' : 'virtual-account',
        paymentStatus: emailOrder ? 'unpaid' : 'demo-awaiting-provider',
        source: emailOrder ? 'email-order' : 'demo',
        buyerUserId: user?.id || null,
        status: emailOrder ? 'requested' : 'demo-requested',
      };
      if (requestKey) order.requestKey = requestKey;
      if (!user && body.requestId) order.guestKeyHash = guestOrderKey(body.requestId).toString('hex');
      if (emailOrder) Object.assign(order, { shipping, emailStatus: 'pending', stockReserved: true });

      await createOrderInDb(order);
      await addAuditToDb(
        makeAudit(order.source === 'demo' ? 'demo-order-created' : 'order-requested', user, order.id, null, {
          total: order.total,
          status: order.status,
        })
      );
      if (emailOrder) await deliverOrderEmail(order, user, orderMailer);
      return sendOrderResult(res, 201, order);
    }

    if (path.startsWith('/api/admin/')) {
      if (!requireCsrf(req, res, session)) return;
      const admin = requireAdmin(req, res, store, session);
      if (!admin) return;

      if (method === 'GET' && path === '/api/admin/products') {
        return send(res, 200, { products: store.products });
      }

      if (method === 'GET' && path === '/api/admin/orders') {
        const orders = store.orders.map(({ requestKey, guestKeyHash, ...order }) => ({
          ...order,
          ...transactionStates(order),
        }));
        return send(res, 200, { orders });
      }

      if (method === 'GET' && path === '/api/admin/transactions') {
        const from = url.searchParams.get('from') || '';
        const to = url.searchParams.get('to') || '';
        const status = url.searchParams.get('status') || '';
        if ((from && !isCalendarDay(from)) || (to && !isCalendarDay(to)) || (from && to && from > to)) {
          return send(res, 400, { error: '시작일과 종료일을 확인해 주세요.' });
        }
        const users = new Map(store.users.map((entry) => [entry.id, entry.username]));
        const orders = store.orders
          .filter((order) => {
            if (!from && !to) return true;
            if (!Number.isFinite(Date.parse(order.createdAt))) return false;
            const day = koreaDay(order.createdAt);
            return (!from || day >= from) && (!to || day <= to);
          })
          .sort(ordersByDate)
          .map((order) => transactionOrder(order, users.get(order.buyerUserId)))
          .filter((order) => !status || status === `payment:${order.paymentState}` || status === `order:${order.fulfillmentState}`);
        return send(res, 200, { orders });
      }

      const statusChange = method === 'PATCH' && path.match(/^\/api\/admin\/orders\/([^/]+)\/status$/);
      if (statusChange) {
        const { status } = await readBody(req);
        const order = store.orders.find((entry) => entry.id === statusChange[1] && entry.source === 'email-order');
        if (!order) return send(res, 404, { error: '주문 요청을 찾을 수 없습니다.' });
        if (order.status === status) return sendOrderResult(res, 200, order);
        if (!Object.hasOwn(orderTransitions, order.status) || !orderTransitions[order.status].includes(status)) {
          return send(res, 409, { error: '현재 상태에서는 요청한 상태로 변경할 수 없습니다.' });
        }
        if (sendingOrders.has(order.id)) {
          return send(res, 409, { error: '메일 발송이 끝난 뒤 상태를 변경해 주세요.' });
        }
        const before = { status: order.status, stockReserved: order.stockReserved };
        const restoreStock = status === 'cancelled' && Boolean(order.stockReserved);
        order.status = status;
        if (restoreStock) order.stockReserved = false;

        await updateOrderStatusInDb({
          id: order.id,
          status: order.status,
          stockReserved: order.stockReserved,
          restoreStock,
          lines: order.lines,
        });
        await addAuditToDb(
          makeAudit('order-status-updated', admin, order.id, before, {
            status: order.status,
            stockReserved: order.stockReserved,
          })
        );
        return sendOrderResult(res, 200, order);
      }

      const resend = method === 'POST' && path.match(/^\/api\/admin\/orders\/([^/]+)\/email$/);
      if (resend) {
        if (!orderMailer) return send(res, 503, { error: '서버의 주문 메일 발신 설정을 확인해 주세요.' });
        const order = store.orders.find((entry) => entry.id === resend[1] && entry.source === 'email-order');
        if (!order) return send(res, 404, { error: '주문 요청을 찾을 수 없습니다.' });
        if (order.status === 'cancelled') return send(res, 409, { error: '취소한 주문의 메일은 다시 보낼 수 없습니다.' });
        if (sendingOrders.has(order.id)) return send(res, 409, { error: '이미 메일을 보내고 있습니다.' });
        await deliverOrderEmail(order, admin, orderMailer);
        return send(res, 200, { emailStatus: order.emailStatus });
      }

      if (method === 'GET' && path === '/api/admin/sales') {
        return send(res, 200, salesReport(store.orders, { demo: false }));
      }

      if (method === 'GET' && path === '/api/admin/audit') {
        return send(res, 200, { entries: [...store.auditLogs].reverse().slice(0, 500) });
      }

      if (method === 'GET' && path === '/api/admin/content') {
        return send(res, 200, { content: store.content });
      }

      if (method === 'PUT' && path === '/api/admin/content') {
        const body = await readBody(req);
        const before = JSON.parse(JSON.stringify(store.content));
        const aboutIntro = validText(body.aboutIntro, 2000, '소개글', true);
        if (!Array.isArray(body.banners) || body.banners.length !== 5) {
          return send(res, 400, { error: '배너는 5개가 필요합니다.' });
        }
        const banners = body.banners
          .map((banner, index) => ({
            label: validText(banner.label, 80, '배너 분류', true),
            title: validText(banner.title, 160, '배너 제목', true),
            copy: validText(banner.copy, 300, '배너 설명', true),
            cta: validText(banner.cta, 40, '버튼 문구', true),
            href: validText(banner.href, 300, '이동 경로'),
            external: ['school', 'instagram'].includes(banner.external) ? banner.external : '',
            active: banner.active !== false,
            order: Number.isInteger(Number(banner.order)) ? Math.max(0, Math.min(4, Number(banner.order))) : index,
          }))
          .sort((a, b) => a.order - b.order);

        if (banners.some((banner) => banner.href && !/^#[A-Za-z0-9_/?=&%-]+$/.test(banner.href))) {
          return send(res, 400, { error: '배너 내부 이동 경로는 사이트 내부 해시 링크만 허용합니다.' });
        }
        if (!banners.some((banner) => banner.active)) {
          return send(res, 400, { error: '배너를 하나 이상 표시해야 합니다.' });
        }
        const events = Array.isArray(body.events)
          ? body.events.slice(0, 20).map((item) => ({
              title: validText(item.title, 80, '행사 제목', true),
              label: validText(item.label, 80, '행사 분류'),
              description: validText(item.description, 600, '행사 설명'),
            }))
          : store.content.events;
        const links = { school: '', instagram: '' };
        for (const key of Object.keys(links)) {
          const candidate = String(body.links?.[key] || '').trim();
          if (candidate && !/^https:\/\//i.test(candidate)) {
            return send(res, 400, { error: '외부 링크는 https:// 주소만 사용할 수 있습니다.' });
          }
          links[key] = candidate.slice(0, 500);
        }
        const nextContent = { ...store.content, aboutIntro, banners, events, links };
        await updateContentInDb(nextContent);
        await addAuditToDb(makeAudit('site-content-updated', admin, 'site-content', before, nextContent));
        return send(res, 200, { content: nextContent });
      }

      if (method === 'POST' && path === '/api/admin/products') {
        const body = await readBody(req);
        if (typeof body?.category !== 'string' || !Object.hasOwn(WORKSHOPS, body.category)) {
          return send(res, 400, { error: '작업장을 선택해 주세요.' });
        }
        const workshop = WORKSHOPS[body.category];
        const id = body.id ? String(body.id) : `product-${randomBytes(8).toString('hex')}`;
        const existing = store.products.find((product) => product.id === id);
        if (body.id && !existing) return send(res, 404, { error: '상품을 찾을 수 없습니다.' });
        if (existing?.archivedAt) {
          return send(res, 409, { error: '제거한 상품은 복구한 뒤 수정할 수 있습니다.' });
        }
        if (existing && Object.hasOwn(body, 'previousStock') && optionalInteger(body.previousStock, '이전 재고') !== (existing.stock ?? null)) {
          return send(res, 409, { error: '상품 재고가 변경됐습니다. 상품 편집 화면을 새로 열어 확인해 주세요.', code: 'STOCK_UPDATED' });
        }
        const item = {
          ...existing,
          id,
          name: validText(body.name, 60, '상품명', true),
          category: body.category,
          categoryLabel: workshop.name,
          short: validText(body.short, 100, '구성 또는 짧은 설명'),
          description: validText(body.description, 500, '상품 설명'),
          story: validText(body.story, 300, '제작 이야기'),
          price: optionalInteger(body.price, '판매가'),
          costPrice: optionalInteger(body.costPrice, '원가'),
          stock: optionalInteger(body.stock, '재고'),
          art: existing?.category === body.category ? existing.art || workshop.art : workshop.art,
          active: typeof body.active === 'boolean' ? body.active : existing?.active !== false,
          sample: false,
          archivedAt: existing?.archivedAt || null,
        };
        await upsertProductInDb(item);
        await addAuditToDb(makeAudit(existing ? 'product-updated' : 'product-created', admin, item.id, existing ?? null, item));
        return send(res, existing ? 200 : 201, { product: item });
      }

      const removal = method === 'DELETE' && path.match(/^\/api\/admin\/products\/([^/]+)$/);
      const restoration = method === 'POST' && path.match(/^\/api\/admin\/products\/([^/]+)\/restore$/);
      if (removal || restoration) {
        const id = decodeURIComponent((removal || restoration)[1]);
        const existing = store.products.find((product) => product.id === id);
        if (!existing) return send(res, 404, { error: '상품을 찾을 수 없습니다.' });
        if (Boolean(existing.archivedAt) === Boolean(removal)) return send(res, 200, { product: existing });
        const product = { ...existing, archivedAt: removal ? new Date().toISOString() : null };
        await upsertProductInDb(product);
        await addAuditToDb(
          makeAudit(removal ? 'product-archived' : 'product-restored', admin, product.id, existing, product)
        );
        return send(res, 200, { product });
      }

      return send(res, 404, { error: '관리자 API를 찾을 수 없습니다.' });
    }

    return send(res, 404, { error: '요청 경로를 찾을 수 없습니다.' });
  } catch (error) {
    console.error('Request failed:', error.message);
    return send(res, error.status || 500, {
      error: error.status ? error.message : '서버에서 요청을 처리하지 못했습니다.',
    });
  }
}
