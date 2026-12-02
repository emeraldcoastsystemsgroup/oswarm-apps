/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Let the owner file a held reply from either Today or the job board.
 */
(function (root) {
  'use strict';

  function mount(container, onSaved, buttonClass) {
    const rows = document.createElement('div');
    const feedback = document.createElement('p');
    feedback.setAttribute('role', 'status');
    feedback.hidden = true;
    container.replaceChildren(rows, feedback);
    let busy = false;

    function update(reviews) {
      const pending = Array.isArray(reviews) ? reviews : [];
      rows.replaceChildren(...pending.map(review => row(review, buttonClass)));
      rows.hidden = !pending.length;
    }

    container.addEventListener('click', async event => {
      const button = event.target.closest('button[data-mail-choice]');
      if (!button || busy) return;
      const { mailChoice, messageId } = button.dataset;
      busy = true;
      rows.setAttribute('aria-busy', 'true');
      for (const choice of rows.querySelectorAll('button')) choice.disabled = true;
      feedback.hidden = false;
      feedback.textContent = 'Filing reply…';
      try {
        const response = await root.fetch('/api/career-hunter/jobs/updates/resolve', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ messageId, postingId: Number(mailChoice) }),
        });
        const answer = await response.json();
        if (!response.ok) throw Error(answer.error || 'Could not file this reply.');
        const nextMessage = button.closest('fieldset').nextElementSibling?.dataset.messageId;
        update(answer.reviews);
        const next = Array.from(rows.children).find(group => group.dataset.messageId === nextMessage)
          ?.querySelector('button') || rows.querySelector('button');
        feedback.textContent = 'Reply filed.';
        if (next) next.focus();
        else { feedback.tabIndex = -1; feedback.focus(); }
        onSaved(answer);
      } catch (error) {
        feedback.textContent = error.message || 'Could not file this reply.';
      } finally {
        busy = false;
        rows.setAttribute('aria-busy', 'false');
        for (const choice of rows.querySelectorAll('button')) choice.disabled = false;
      }
    });

    return { update };
  }

  function row(review, buttonClass) {
    const group = document.createElement('fieldset');
    group.dataset.messageId = review.messageId;
    const legend = document.createElement('legend');
    legend.textContent = 'Which application is this reply about?';
    const subject = document.createElement('p');
    subject.textContent = review.subject || 'Email without a subject';
    group.append(legend, subject);
    if (!review.choices?.length) {
      const removed = document.createElement('p');
      removed.textContent = 'The applications for this reply are no longer available.';
      group.append(removed);
    }
    for (const job of review.choices || []) {
      const choice = document.createElement('button');
      choice.type = 'button';
      choice.className = buttonClass;
      choice.dataset.mailChoice = String(job.id);
      choice.dataset.messageId = review.messageId;
      const date = new Date(String(job.appliedAt).includes('T') ? job.appliedAt : String(job.appliedAt).replace(' ', 'T') + 'Z');
      const label = job.title + ' at ' + job.company;
      choice.textContent = Number.isFinite(date.getTime()) ? label + ' · ' + date.toLocaleDateString() : label;
      group.append(choice);
    }
    return group;
  }

  root.CareerMailReview = { mount };
})(window);
