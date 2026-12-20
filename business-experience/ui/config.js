window.HOMEBASE_PRESETS = {
  "company": {
    "id": "company",
    "skin": "company",
    "name": "Business",
    "short": "workspace",
    "mark": "w",
    "eyebrow": "BUSINESS",
    "title": "Today",
    "subtitle": "Schedule, projects and recent work.",
    "nav": [
      [
        "home",
        "Overview"
      ],
      [
        "projects",
        "Projects"
      ],
      [
        "calendar",
        "Team calendar"
      ],
      [
        "people",
        "People & specialists"
      ],
      [
        "personal",
        "My workspace"
      ]
    ],
    "suites": [
      "ai-productivity",
      "ai-engineering",
      "ai-finance",
      "ai-knowledge"
    ],
    "featured": [
      "presentations",
      "cad-studio",
      "marketing-engine",
      "finance"
    ],
    "peopleKicker": "TEAM",
    "appsHeading": "Applications",
    "updatesHeading": "Team updates",
    "calendarHeading": "Team Schedule",
    "assistantPrompt": "Ask about your schedule, projects or documents.",
    "assistantLabel": "Work assistant",
    "sidebarNote": [
      "Access and sharing",
      "Team work stays shared. Personal conversations and restricted applications stay scoped to you."
    ],
    "hosts": [
      {
        "app": "presentations",
        "kicker": "PRESENTATIONS",
        "surfaces": [
          "presentations-studio"
        ]
      },
      {
        "app": "email-summarizer",
        "kicker": "OFFICE · EMAIL",
        "surfaces": [
          "email-myday"
        ]
      },
      {
        "app": "calendar",
        "kicker": "OFFICE · CALENDAR",
        "surfaces": [
          "calendar-review"
        ]
      },
      {
        "app": "world",
        "kicker": "OFFICE · WORLD BRIEFING",
        "surfaces": [
          "world-dashboard"
        ]
      },
      {
        "app": "finance",
        "kicker": "FINANCE",
        "surfaces": [
          "finance-home"
        ]
      },
      {
        "app": "switchboard",
        "kicker": "COMMUNICATIONS",
        "surfaces": [
          "switchboard-today",
          "switchboard-inbox",
          "switchboard-threads",
          "switchboard-calendar",
          "switchboard-compose",
          "switchboard-stage",
          "switchboard-streams",
          "switchboard-feeds",
          "switchboard-workspaces"
        ]
      },
      {
        "app": "social",
        "kicker": "COMMUNICATIONS · SOCIAL",
        "surfaces": [
          "social-workspace"
        ]
      },
      {
        "app": "calling-assistant",
        "kicker": "COMMUNICATIONS · CALLS",
        "surfaces": [
          "calling-settings"
        ]
      },
      {
        "app": "marketing-engine",
        "kicker": "GROWTH · MARKETING",
        "surfaces": [
          "marketing-engine"
        ]
      },
      {
        "app": "venture-plan",
        "kicker": "GROWTH · VENTURES",
        "surfaces": [
          "venture-home"
        ]
      },
      {
        "app": "payroll",
        "kicker": "PAYROLL",
        "surfaces": [
          "payroll-home"
        ]
      },
      {
        "app": "payments",
        "kicker": "PAYMENTS",
        "surfaces": [
          "payments-home"
        ]
      },
      {
        "app": "identity",
        "kicker": "IDENTITY",
        "surfaces": [
          "identity-home"
        ]
      },
      {
        "app": "cad-studio",
        "kicker": "ENGINEERING",
        "surfaces": [
          "cad-studio"
        ]
      }
    ],
    "audience": "company",
    "shoppingHeading": "Your lists",
    "modules": {
      "main": [
        {
          "card": "email-summarizer",
          "title": "Today",
          "kicker": "OFFICE · EMAIL",
          "action": {
            "label": "Open My Day",
            "tool": "tool-email-myday"
          }
        },
        {
          "card": "calendar",
          "title": "Office calendar",
          "kicker": "OFFICE · CALENDAR",
          "action": {
            "label": "Open Calendar",
            "tool": "tool-calendar-review"
          }
        },
        {
          "card": "presentations",
          "title": "Recent documents",
          "kicker": "OFFICE · DOCUMENTS",
          "action": {
            "label": "Open AI Office",
            "tool": "tool-presentations-studio"
          }
        },
        "projects",
        "apps"
      ],
      "aside": [
        {
          "card": "payroll",
          "title": "Payroll",
          "kicker": "PAYROLL",
          "action": {
            "label": "Open Payroll",
            "tool": "tool-payroll-home"
          }
        },
        {
          "card": "calling-assistant",
          "title": "Calls",
          "kicker": "COMMUNICATIONS · CALLS",
          "action": {
            "label": "Open Calling",
            "tool": "tool-calling-settings"
          }
        },
        "shopping",
        "personal",
        "updates"
      ]
    }
  }
};

(function initBusinessA11y() {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  let lastTrigger = null;

  function focusMainLandmark() {
    const target = document.querySelector('main') || document.getElementById('homebase-root');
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
    if (el && el.nodeType === 1 && !el.closest('dialog, .config-dialog, .dialog-backdrop')) {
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
