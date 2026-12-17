/* Selected research context is advisory. Only the explicit Research button fetches a new stock.
 *
 */
import {receiveHandoff} from '/cockpit/js/app-handoff.js';
import {mountConnectedActions} from '/cockpit/js/app-workflows.js';
(async () => {
  const handoff = await import('/shared/ui/js/document-handoff.js').catch(() => null);
  if (handoff && typeof handoff.registerDocumentSession === 'function') handoff.registerDocumentSession({
    app: 'intelligent-trades',
    async prepare() {
      const view = typeof VIEW === 'string' ? VIEW : 'accounts';
      const sub = typeof SUB === 'string' && SUB ? SUB : '';
      const book = typeof BOOK === 'string' ? BOOK : 'paper';
      const mode = typeof MODE === 'string' ? MODE : 'paper';
      const label = typeof bookLabel === 'function' ? bookLabel(book) : book;
      const symbol = (typeof CURRENT === 'string' && CURRENT) || (typeof RS_SYM === 'string' && RS_SYM) || '';
      const accountCount = Array.isArray(ACCOUNTS) ? ACCOUNTS.length : 0;
      return {
        app: 'intelligent-trades',
        screen: 'surface',
        surface: 'intelligent-trades-home',
        recordId: symbol || book,
        title: symbol ? `${label} · ${symbol}` : `Intelligent Trades · ${view}${sub ? ' / ' + sub : ''}`,
        fields: {
          view,
          subTab: sub || 'default',
          selectedBook: book,
          bookMode: mode,
          bookLabel: label,
          focusedSymbol: symbol,
          connectedAccountCount: String(accountCount),
        },
      };
    },
    async refresh() {
      if (typeof render === 'function') await render();
    },
  });
  const panel = document.getElementById('researchDraftPanel'), draft = document.getElementById('researchDraft');
  receiveHandoff({app:'intelligent-trades',action:'review-research',contextType:'research-brief',version:1,fields:['title','notes','sourceUrl']}, context => {
    draft.value = [context.title,context.notes,context.sourceUrl ? 'Source: '+context.sourceUrl : ''].filter(Boolean).join('\n\n');
    panel.hidden = false;draft.focus();
    document.getElementById('researchDraftStatus').textContent = 'Draft ready. Enter a stock ticker to research; no order is prepared.';
  });
  document.getElementById('researchDraftGo').onclick = () => {
    const ticker = document.getElementById('researchTicker').value.trim().toUpperCase();
    if(!/^[A-Z.\-]{1,10}$/.test(ticker)){document.getElementById('researchDraftStatus').textContent='Enter a valid stock ticker.';return;}
    researchSymbol(ticker);
  };
  const element=document.querySelector('.connected-app-actions');
  const nothing='Nothing on this screen to hand on yet. Write the research to continue under “Continue your research” above (or research a stock first), then choose the action again.';
  await mountConnectedActions({app:'intelligent-trades',element,contextForOffer:()=>{
    if(!panel.hidden&&draft.value.trim())return {title:'Review my market research',notes:draft.value.trim().slice(0,2000)};
    // Only the currently displayed, successfully loaded research result supplies evidence.
    const result=document.getElementById('rsBody');
    const loaded=VIEW==='research'&&(SUB||'stock')==='stock'&&RS_SYM&&result&&!result.querySelector('.spin,.err');
    // The report's own summary, never the screen text (that carried Buy, + Watchlist and the chart controls).
    const notes=loaded&&RS_REPORT&&RS_REPORT.symbol===RS_SYM?researchSummaryText(RS_REPORT):'';
    if(notes)return {title:'Research for '+RS_SYM,notes:notes.slice(0,2000)};
    // Nothing to hand on: open the draft panel so the work can be written here, and say so.
    panel.hidden=false;draft.focus();
    throw new Error(nothing);
  }});
  element.querySelectorAll('button').forEach(button=>button.classList.add('btn'));
})();
