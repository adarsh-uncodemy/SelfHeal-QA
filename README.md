# SelfHeal QA – Self-Healing Automation Framework
Zero dependencies. Needs only Node.js 16+.

    cd selfheal-qa
    node server.js        # open http://localhost:3000

- backend: `server.js` (REST API + self-healing engine + in-memory data)
- frontend: `public/` (HTML, CSS, JS)

API: GET /api/dashboard, /api/runs, /api/selectors, /api/activity; POST /api/runs (run a test), POST /api/settings {autoRecover}

How healing works: each recorded step stores a fingerprint (id, attributes, text, classes). When the primary selector no
longer matches, the engine tries fallbacks (attribute -> text -> class). If one matches, it is applied and logged;
otherwise the test fails. Turn the sidebar switch OFF to see tests fail without healing.

## Using your own data (new)
Test Runs page -> "New Test": give a name, a page URL (or paste the page HTML) and one selector per line
(`#id`, `.class`, `text=Login`, `input[name="email"]`). The backend loads the page, records a fingerprint of each element,
and saves the test (data.json). "Run" re-loads the page; if a selector is broken it heals using the fingerprint.
For pasted-HTML tests use "Edit HTML" to change ids/classes and watch healing happen. "View Demo" does this automatically.
Note: pages are read as static HTML (no JavaScript rendering), so JS-only pages need the HTML pasted from DevTools.
