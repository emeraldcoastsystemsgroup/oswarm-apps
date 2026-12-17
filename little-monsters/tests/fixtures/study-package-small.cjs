'use strict';
module.exports = {
  "version": 1,
  "source": {
    "app": "study-fixture",
    "ref": "test:study-package"
  },
  "class": {
    "title": "Study package test class",
    "subtitle": "Fixture: two topics",
    "dueAt": "2027-01-15T19:00:00Z",
    "audience": "adult",
    "timeZone": "America/Chicago"
  },
  "topics": [
    {
      "id": "js-basics",
      "title": "JavaScript basics",
      "notes": "# Functions\n\nA function returns a value.\n\n- Arrow functions keep `this`.\n- Default parameters fill missing arguments.",
      "sources": [
        {
          "title": "MDN: Functions",
          "url": "https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Functions"
        }
      ],
      "flashcards": [
        {
          "front": "What does an arrow function keep?",
          "back": "The surrounding this."
        },
        {
          "front": "What fills a missing argument?",
          "back": "A default parameter."
        }
      ],
      "quiz": [
        {
          "question": "Which keyword declares a block-scoped constant?",
          "choices": [
            "var",
            "let",
            "const",
            "static"
          ],
          "answer": 2,
          "explain": "const declares a block-scoped binding that cannot be reassigned."
        },
        {
          "question": "What does [1,2,3].map(x => x * 2) return?",
          "choices": [
            "[2,4,6]",
            "6",
            "[1,2,3]"
          ],
          "answer": 0,
          "explain": "map returns a new array."
        }
      ],
      "drills": [
        {
          "id": "js-double",
          "language": "javascript",
          "task": "Write a function double(n) that returns n times two.",
          "starter": "function double(n) {\n  // TODO\n}",
          "answer": "function double(n) {\n  return n * 2;\n}",
          "check": {
            "kind": "js-tests",
            "code": "assert.strictEqual(double(2), 4);\nassert.strictEqual(double(-3), -6);"
          }
        }
      ]
    },
    {
      "id": "sql-basics",
      "title": "SQL basics",
      "notes": "SELECT reads rows; WHERE filters them.",
      "sources": [],
      "flashcards": [
        {
          "front": "Which clause filters rows?",
          "back": "WHERE"
        }
      ],
      "quiz": [],
      "drills": [
        {
          "id": "sql-count",
          "language": "sql",
          "task": "Count the rows in orders.",
          "starter": "SELECT ",
          "answer": "SELECT COUNT(*) FROM orders;",
          "check": null
        }
      ]
    }
  ],
  "downloads": [
    {
      "name": "cheat-sheet.txt",
      "mediaType": "text/plain",
      "contentBase64": "ZG91YmxlKG4pIHJldHVybnMgbiAqIDIK"
    }
  ],
  "schedule": [
    {
      "startsAt": "2027-01-14T15:00:00Z",
      "minutes": 45,
      "title": "Study package test: JavaScript basics"
    }
  ]
};
