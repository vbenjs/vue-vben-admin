import { beforeEach, describe, expect, it, vi } from 'vitest';

import { authenticateRequestInterceptor } from '../preset-interceptors';
import { RequestClient } from '../request-client';
import { SSE } from './sse';

// 模拟 TextDecoder
const OriginalTextDecoder = globalThis.TextDecoder;

beforeEach(() => {
  vi.stubGlobal(
    'TextDecoder',
    class {
      private decoder = new OriginalTextDecoder();
      decode(value: Uint8Array, opts?: any) {
        return this.decoder.decode(value, opts);
      }
    },
  );
});

// 创建 fetch mock
const createFetchMock = (chunks: string[], ok = true) => {
  const encoder = new TextEncoder();
  let index = 0;
  return vi.fn().mockResolvedValue({
    ok,
    status: ok ? 200 : 500,
    body: {
      getReader: () => ({
        read: async () => {
          if (index < chunks.length) {
            return { done: false, value: encoder.encode(chunks[index++]) };
          }
          return { done: true, value: undefined };
        },
      }),
    },
  });
};

describe('sSE', () => {
  let client: RequestClient;
  let sse: SSE;

  beforeEach(() => {
    vi.restoreAllMocks();
    client = {
      getBaseUrl: () => 'http://localhost',
      instance: {
        interceptors: {
          request: {
            handlers: [],
          },
        },
      },
    } as unknown as RequestClient;
    sse = new SSE(client);
  });

  it('should call requestSSE when postSSE is used', async () => {
    const spy = vi.spyOn(sse, 'requestSSE').mockResolvedValue(undefined);
    await sse.postSSE('/test', { foo: 'bar' }, { headers: { a: '1' } });
    expect(spy).toHaveBeenCalledWith(
      '/test',
      { foo: 'bar' },
      {
        headers: { a: '1' },
        method: 'POST',
      },
    );
  });

  it('should throw error if fetch response not ok', async () => {
    vi.stubGlobal('fetch', createFetchMock([], false));
    await expect(sse.requestSSE('/bad')).rejects.toThrow(
      'HTTP error! status: 500',
    );
  });

  it('should trigger onMessage and onEnd callbacks', async () => {
    const messages: string[] = [];
    const onMessage = vi.fn((msg: string) => messages.push(msg));
    const onEnd = vi.fn();

    vi.stubGlobal('fetch', createFetchMock(['hello', ' world']));

    await sse.requestSSE('/sse', undefined, { onMessage, onEnd });

    expect(onMessage).toHaveBeenCalledTimes(2);
    expect(messages.join('')).toBe('hello world');
    // onEnd 不再带参数
    expect(onEnd).toHaveBeenCalled();
  });

  it('cancels the response stream when onMessage throws', async () => {
    const error = new Error('Cannot process message');
    const cancel = vi.fn();
    const stream = new ReadableStream({
      cancel,
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: hello'));
      },
    });
    const onEnd = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ body: stream, ok: true }),
    );

    await expect(
      sse.requestSSE('/sse', undefined, {
        onEnd,
        onMessage() {
          throw error;
        },
      }),
    ).rejects.toBe(error);

    expect(cancel).toHaveBeenCalledOnce();
    expect(stream.locked).toBe(false);
    expect(onEnd).not.toHaveBeenCalled();
  });

  it('releases the reader when reading the response fails', async () => {
    const error = new Error('Stream failed');
    const stream = new ReadableStream({
      start(controller) {
        controller.error(error);
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ body: stream, ok: true }),
    );

    await expect(sse.requestSSE('/sse')).rejects.toBe(error);

    expect(stream.locked).toBe(false);
  });

  it('releases the reader when onEnd throws', async () => {
    const error = new Error('Cannot finish message');
    const stream = new ReadableStream({
      start(controller) {
        controller.close();
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ body: stream, ok: true }),
    );

    await expect(
      sse.requestSSE('/sse', undefined, {
        onEnd() {
          throw error;
        },
      }),
    ).rejects.toBe(error);

    expect(stream.locked).toBe(false);
  });

  it('preserves the callback error when stream cancellation also fails', async () => {
    const error = new Error('Cannot process message');
    const stream = new ReadableStream({
      cancel() {
        throw new Error('Cannot cancel stream');
      },
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: hello'));
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ body: stream, ok: true }),
    );

    await expect(
      sse.requestSSE('/sse', undefined, {
        onMessage() {
          throw error;
        },
      }),
    ).rejects.toBe(error);

    expect(stream.locked).toBe(false);
  });

  it('releases a completed response stream and calls onEnd once', async () => {
    const stream = new ReadableStream({
      start(controller) {
        controller.close();
      },
    });
    const onEnd = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ body: stream, ok: true }),
    );

    await sse.requestSSE('/sse', undefined, { onEnd });

    expect(stream.locked).toBe(false);
    expect(onEnd).toHaveBeenCalledOnce();
  });

  it('should apply request interceptors', async () => {
    const interceptor = vi.fn(async (config) => {
      config.headers['x-test'] = 'intercepted';
      return config;
    });
    (client.instance.interceptors.request as any).handlers.push({
      fulfilled: interceptor,
    });

    // 创建 fetch mock，并挂到全局
    const fetchMock = createFetchMock(['data']);
    vi.stubGlobal('fetch', fetchMock);

    await sse.requestSSE('/sse', undefined, {});

    expect(interceptor).toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost/sse',
      expect.objectContaining({
        headers: expect.any(Headers),
      }),
    );

    const calls = fetchMock.mock?.calls;
    expect(calls).toBeDefined();
    expect(calls?.length).toBeGreaterThan(0);

    const init = calls?.[0]?.[1] as RequestInit;
    expect(init).toBeDefined();

    const headers = init?.headers as Headers;
    expect(headers?.get('x-test')).toBe('intercepted');
    expect(headers?.get('accept')).toBe('text/event-stream');
  });

  it('refreshes an expiring JWT once with the default check', async () => {
    const createJwt = (lifetime: number) =>
      `header.${btoa(JSON.stringify({ exp: Date.now() / 1000 + lifetime }))}.signature`;
    const newToken = createJwt(3600);
    let token = createJwt(30);
    const doRefreshToken = vi.fn(async () => {
      token = newToken;
      return token;
    });
    const requestClient = new RequestClient({ baseURL: 'http://localhost' });
    requestClient.addRequestInterceptor({
      fulfilled: (config) => {
        config.headers.Authorization = `Bearer ${token}`;
        return config;
      },
    });
    requestClient.addRequestInterceptor(
      authenticateRequestInterceptor({
        client: requestClient,
        doRefreshToken,
        enableRefreshToken: true,
        formatToken: (value) => `Bearer ${value}`,
        getToken: () => token,
      }),
    );
    const fetchMock = createFetchMock(['data']);
    vi.stubGlobal('fetch', fetchMock);

    await requestClient.requestSSE('/sse');
    await requestClient.requestSSE('/sse');

    expect(doRefreshToken).toHaveBeenCalledTimes(1);
    const headers = fetchMock.mock.calls[0]?.[1].headers as Headers;
    expect(headers.get('authorization')).toBe(`Bearer ${newToken}`);
  });

  it('should throw error when no reader', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        body: null,
      }),
    );
    await expect(sse.requestSSE('/sse')).rejects.toThrow('No reader');
  });

  it('keeps the baseURL path when joining the request url', async () => {
    client = {
      getBaseUrl: () => 'http://localhost/api',
      instance: {
        interceptors: {
          request: {
            handlers: [],
          },
        },
      },
    } as unknown as RequestClient;
    sse = new SSE(client);
    const fetchMock = createFetchMock(['data']);
    vi.stubGlobal('fetch', fetchMock);

    await sse.requestSSE('/chat/stream', undefined, {});
    await sse.requestSSE('chat/summary', undefined, {});

    // Same joining rule axios applies to `client.post('/chat/stream')`.
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'http://localhost/api/chat/stream',
    );
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      'http://localhost/api/chat/summary',
    );
  });

  it('keeps the baseURL untouched for an empty request url', async () => {
    client = {
      getBaseUrl: () => 'http://localhost/api',
      instance: {
        interceptors: {
          request: {
            handlers: [],
          },
        },
      },
    } as unknown as RequestClient;
    sse = new SSE(client);
    const fetchMock = createFetchMock(['data']);
    vi.stubGlobal('fetch', fetchMock);

    await sse.requestSSE('', undefined, {});
    await sse.requestSSE('/', undefined, {});

    // axios returns `baseURL` itself for an empty relative url, and appends a
    // single slash for '/'; both rules must keep matching after the join.
    expect(fetchMock.mock.calls[0]?.[0]).toBe('http://localhost/api');
    expect(fetchMock.mock.calls[1]?.[0]).toBe('http://localhost/api/');
  });

  it('keeps a protocol-relative request url untouched', async () => {
    client = {
      getBaseUrl: () => 'http://localhost/api',
      instance: {
        interceptors: {
          request: {
            handlers: [],
          },
        },
      },
    } as unknown as RequestClient;
    sse = new SSE(client);
    const fetchMock = createFetchMock(['data']);
    vi.stubGlobal('fetch', fetchMock);

    await sse.requestSSE('//other.example/stream', undefined, {});
    await sse.requestSSE('ftp://other.example/stream', undefined, {});

    // axios classifies `<scheme>://…` and `//…` as absolute, so neither may be
    // joined onto the base url.
    expect(fetchMock.mock.calls[0]?.[0]).toBe('//other.example/stream');
    expect(fetchMock.mock.calls[1]?.[0]).toBe('ftp://other.example/stream');
  });
});
