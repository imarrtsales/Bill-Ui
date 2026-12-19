import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AxiosInstance, AxiosRequestConfig, AxiosResponse } from 'axios';

/** A fake paginated endpoint holding `total` records; records every offset asked for. */
function fakeList(total: number) {
  const offsets: number[] = [];
  const client = {
    get: async (_url: string, config?: AxiosRequestConfig) => {
      const { limit, offset } = config?.params as { limit: number; offset: number };
      offsets.push(offset);
      await new Promise((resolve) => setTimeout(resolve, 1));
      const data = Array.from({ length: Math.max(0, Math.min(limit, total - offset)) }, (_, index) => ({ id: `r${offset + index}` }));
      return { data, status: 200, statusText: 'OK', headers: {}, config } as unknown as AxiosResponse;
    },
  } as unknown as Pick<AxiosInstance, 'get'>;
  return { client, offsets };
}

test('long lists load every record in order, two pages at a time, with at most one request past the end', async () => {
  const { collectAllPages } = await import('../src/lib/api');
  for (const total of [0, 1, 99, 100, 101, 199, 200, 201, 250, 300, 1000, 2001]) {
    const { client, offsets } = fakeList(total);
    const { data } = await collectAllPages<{ id: string }>(client, '/invoices');
    assert.equal(data.length, total, `records for ${total}`);
    assert.deepEqual(data.map(({ id }) => id), Array.from({ length: total }, (_, index) => `r${index}`), `order for ${total}`);
    const oneByOne = Math.floor(total / 100) + 1;
    assert.ok(offsets.length <= oneByOne + 1, `${total} records: ${offsets.length} requests, one-by-one needs ${oneByOne}`);
    if (total < 100) assert.deepEqual(offsets, [0], `a short list is still one request (${total})`);
  }
});

test('a server that ignores offset is still caught instead of looping', async () => {
  const { collectAllPages } = await import('../src/lib/api');
  const client = {
    get: async () => ({ data: Array.from({ length: 100 }, (_, index) => ({ id: `same${index}` })) }),
  } as unknown as Pick<AxiosInstance, 'get'>;
  await assert.rejects(collectAllPages(client, '/items'), /did not advance/);
});

test('screens asking for the same small list at once share one request; a save makes the next one fresh', async () => {
  const { api, getCached, clearApiCache } = await import('../src/lib/api');
  const original = api.get;
  let calls = 0;
  api.get = (async () => { calls++; await new Promise((resolve) => setTimeout(resolve, 5)); return { data: [{ id: 'g1' }] }; }) as typeof api.get;
  try {
    const [first, second] = await Promise.all([getCached('/party-groups'), getCached('/party-groups')]);
    assert.equal(calls, 1);
    assert.deepEqual(first.data, second.data);
    await getCached('/party-groups');
    assert.equal(calls, 1, 'served from the cache');
    clearApiCache();
    await getCached('/party-groups');
    assert.equal(calls, 2, 'fetched again after a save');
  } finally {
    api.get = original;
    clearApiCache();
  }
});
