function getDbConfig() {
  const url = process.env.SUPABASE_URL?.replace(/\/+$/, '');
  const apiKey = process.env.SUPABASE_PUBLISHABLE_KEY;
  const secret = process.env.KONGNE_DB_SECRET;

  if (!url || !apiKey || !secret) {
    throw new Error('SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY 또는 KONGNE_DB_SECRET 환경 변수가 설정되지 않았습니다.');
  }

  return { url, apiKey, secret };
}

export async function kongneRpc(op, payload = {}) {
  const { url, apiKey, secret } = getDbConfig();
  const response = await fetch(`${url}/rest/v1/rpc/kongne_rpc`, {
    method: 'POST',
    headers: {
      apikey: apiKey,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      p_secret: secret,
      p_op: op,
      p_payload: payload,
    }),
    cache: 'no-store',
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    if (text.includes('INSUFFICIENT_STOCK')) {
      throw Object.assign(new Error('상품 재고를 다시 확인해 주세요.'), { status: 409 });
    }
    throw new Error(`Supabase RPC 실패 (${response.status}): ${text || response.statusText}`);
  }

  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

export async function loadStore() {
  const data = await kongneRpc('load_all');
  return {
    products: Array.isArray(data?.products) ? data.products : [],
    users: Array.isArray(data?.users) ? data.users : [],
    orders: Array.isArray(data?.orders) ? data.orders : [],
    content: data?.content || {
      aboutIntro: '',
      banners: [],
      events: [],
      links: { school: '', instagram: '' },
      payment: { provider: 'demo', mode: 'test' },
    },
    auditLogs: Array.isArray(data?.auditLogs) ? data.auditLogs : [],
  };
}

export async function getSessionFromDb(id) {
  if (!id) return null;
  return await kongneRpc('get_session', { id });
}

export async function saveSessionToDb(session) {
  await kongneRpc('save_session', session);
}

export async function deleteSessionFromDb(id) {
  if (!id) return;
  await kongneRpc('delete_session', { id });
}

export async function upsertUserInDb(user) {
  await kongneRpc('upsert_user', user);
}

export async function upsertProductInDb(product) {
  await kongneRpc('upsert_product', product);
}

export async function createOrderInDb(order) {
  await kongneRpc('create_order', order);
}

export async function updateOrderStatusInDb(payload) {
  await kongneRpc('update_order_status', payload);
}

export async function updateOrderEmailInDb(payload) {
  await kongneRpc('update_order_email', payload);
}

export async function updateContentInDb(content) {
  await kongneRpc('update_content', content);
}

export async function addAuditToDb(entry) {
  await kongneRpc('add_audit', entry);
}
