import config from '../config.mjs';

// Display names and technical slugs are a closed renderer grammar, never HTML supplied by a model.
export const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${config.displayName}</title><script src="/api/ui/theme-bootstrap.js"></script>
<style>body{font:16px system-ui,sans-serif;margin:0;padding:16px;color:var(--vscode-foreground,#182536);background:var(--vscode-editor-background,#f5f9ff)}main{max-width:850px;margin:auto}h1{font-size:1.5rem}form{display:flex;gap:10px;flex-wrap:wrap}input,button{font:inherit;padding:10px;min-height:44px}input[name=name]{flex:1;min-width:140px}input[name=intervalDays]{width:5em}ul{padding:0;list-style:none}li{padding:16px 0;border-bottom:1px solid #8193a680}p{line-height:1.5}.due{font-weight:bold}button{cursor:pointer}#notice{min-height:1.5em}</style></head>
<body><main><h1>${config.displayName}</h1><form id="add"><label>Plant <input name="name" required maxlength="80"></label><label>Days between watering <input name="intervalDays" type="number" min="1" max="365" value="${config.defaultIntervalDays}" required></label><button>Add plant</button></form>
<p id="notice" role="status" aria-live="polite"></p><p>Dates use UTC. A plant with no watering recorded is due. Add and Watered today save to your private list.</p><ul id="plants"></ul></main>
<script type="module">
const base = '/api/${config.packageName}';
const list = document.querySelector('#plants');
const notice = document.querySelector('#notice');
const form = document.querySelector('#add');
let busy = false;
async function call(route, body) {
  const response = await fetch(base + route, { credentials: 'same-origin', cache: 'no-store',
    ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) });
  if (!response.ok) throw new Error('Unable to save or read your private plants. Try again.');
  return response.json();
}
async function refresh() {
  const state = await call('/plants');
  list.replaceChildren();
  for (const plant of state.plants) {
    const row = document.createElement('li');
    const title = document.createElement('strong'); title.textContent = plant.name;
    const dates = document.createElement('p');
    dates.textContent = (plant.due ? 'Due for watering' : 'Next due: ' + plant.dueOn) +
      ' · Last watered: ' + (plant.lastWateredOn || 'not recorded') +
      ' · Every ' + plant.intervalDays + ' days';
    if (plant.due) dates.className = 'due';
    const history = document.createElement('p'); history.textContent = 'Watering log: ' + (plant.wateredOn.join(', ') || 'none yet');
    const water = document.createElement('button'); water.textContent = plant.lastWateredOn === state.today ? 'Watered today ✓' : 'Watered today';
    water.disabled = plant.lastWateredOn === state.today;
    water.addEventListener('click', () => change(() => call('/water', { plantId: plant.id })));
    row.append(title, dates, water, history); list.append(row);
  }
  if (!state.plants.length) notice.textContent = 'Add your first plant.';
}
async function change(operation) {
  if (busy) return;
  busy = true; form.querySelector('button').disabled = true; notice.textContent = 'Saving…';
  try { await operation(); await refresh(); notice.textContent = 'Saved.'; }
  catch (error) { notice.textContent = error.message; }
  finally { busy = false; form.querySelector('button').disabled = false; }
}
form.addEventListener('submit', event => {
  event.preventDefault();
  const data = new FormData(form);
  change(async () => { await call('/plants', { name: data.get('name'), intervalDays: Number(data.get('intervalDays')) }); form.elements.name.value = ''; });
});
refresh().catch(error => { notice.textContent = error.message; });
</script></body></html>`;
