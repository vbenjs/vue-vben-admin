import { onScopeDispose, ref } from 'vue';

function readDirection(): 'ltr' | 'rtl' {
  return document.documentElement.dir === 'rtl' ? 'rtl' : 'ltr';
}

/**
 * Follows `<html dir>` so reka-ui components (which default to `ltr`) mirror
 * together with the document when the locale is right-to-left.
 */
export function useDocumentDirection() {
  const direction = ref<'ltr' | 'rtl'>(
    typeof document === 'undefined' ? 'ltr' : readDirection(),
  );
  if (
    typeof MutationObserver !== 'undefined' &&
    typeof document !== 'undefined'
  ) {
    const observer = new MutationObserver(() => {
      direction.value = readDirection();
    });
    observer.observe(document.documentElement, {
      attributeFilter: ['dir'],
      attributes: true,
    });
    onScopeDispose(() => observer.disconnect());
  }
  return direction;
}
