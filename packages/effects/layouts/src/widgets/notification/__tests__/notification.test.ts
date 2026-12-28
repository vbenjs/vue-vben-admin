import type { App } from 'vue';

import { createApp, h, nextTick } from 'vue';

import { afterEach, describe, expect, it } from 'vitest';

import Notification from '../notification.vue';

let activeApp: App | undefined;

afterEach(() => {
  activeApp?.unmount();
  activeApp = undefined;
  document.body.innerHTML = '';
});

function mountNotification(
  props: InstanceType<typeof Notification>['$props'] = {},
) {
  const host = document.createElement('div');
  document.body.append(host);

  activeApp = createApp({
    render: () => h(Notification, props),
  });
  activeApp.mount(host);

  return host;
}

describe('notification popup', () => {
  it('renders the notification status indicator as a circle', () => {
    const host = mountNotification({ dot: true });

    const indicator = host.querySelector<HTMLElement>('.bell-button > span');

    expect(indicator).not.toBeNull();
    expect(indicator?.classList).toContain('rounded-full');
    expect(indicator?.classList).not.toContain('rounded-sm');
  });

  it('reserves space for the action button when the notification content is long', async () => {
    const host = mountNotification({
      notifications: [
        {
          avatar: 'https://example.com/avatar.png',
          date: '刚刚',
          id: 1,
          isRead: false,
          message: '通知正文'.repeat(40),
          title: '通知标题'.repeat(20),
        },
      ],
    });

    host.querySelector<HTMLElement>('.bell-button')?.click();
    await nextTick();

    const title = [...document.querySelectorAll('p')].find((item) =>
      item.textContent?.includes('通知标题'),
    );
    const content = title?.parentElement;

    expect(content).toBeDefined();
    expect(content?.classList).toContain('min-w-0');
    expect(content?.classList).toContain('flex-1');
    expect(content?.classList).toContain('break-words');
    expect(content?.classList).toContain('pr-9');
  });
});
