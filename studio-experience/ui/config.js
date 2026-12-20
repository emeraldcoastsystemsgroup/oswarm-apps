window.OSHAL_EXPERIENCE_CONFIG = {
  "labels": {
    "studio": "Studio"
  },
  "audiences": {
    "studio": "company"
  },
  "catalog": "current-caller",
  "headings": { "studio": { "workday": "Recent Work", "evening": "Evening Work" } }
};

(function initStudioA11y() {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  let lastTrigger = null;

  function focusMainLandmark() {
    const target = document.querySelector('main') || document.getElementById('app');
    if (!target) return;
    if (!target.id) target.id = 'main-content';
    if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
    target.focus();
  }

  function restoreTriggerFocus() {
    if (lastTrigger && document.contains(lastTrigger) && typeof lastTrigger.focus === 'function') {
      lastTrigger.focus();
      return;
    }
    focusMainLandmark();
  }

  document.addEventListener('focusin', (event) => {
    const el = event.target;
    if (el && el.nodeType === 1 && !el.closest('dialog, .drawer, .dialog-backdrop')) {
      lastTrigger = el;
    }
  });

  document.addEventListener('click', (event) => {
    const skip = event.target && event.target.closest ? event.target.closest('.skip-link') : null;
    if (!skip) return;
    event.preventDefault();
    focusMainLandmark();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const openDialog = document.querySelector('dialog[open]');
    if (!openDialog) return;
    if (typeof openDialog.close === 'function') openDialog.close();
    restoreTriggerFocus();
  });

  document.addEventListener('close', (event) => {
    if (event.target && event.target.tagName === 'DIALOG') restoreTriggerFocus();
  }, true);
})();
