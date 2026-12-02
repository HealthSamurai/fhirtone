// HTML shell of the UI. Styles are in app.css, behaviour in app.js (plain browser JS, no build step).
export const PAGE = /* html */ `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>fhirtone</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="stylesheet" href="/app.css">
</head><body>
<header>
  <a class="brand" href="/results" data-go><i></i>fhirtone</a>
  <nav><a href="/results" data-go>Results</a><a href="/runs" data-go>Runs</a></nav>
  <span class="sp"></span>
  <span id="live"></span>
  <a class="btn dark" href="/new" data-go>+ New run</a>
</header>
<main></main>
<script src="/shared.js"></script><script src="/spec.js"></script><script src="/app.js"></script>
</body></html>`;
