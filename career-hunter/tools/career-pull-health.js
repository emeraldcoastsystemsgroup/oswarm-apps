(function (root) {
  'use strict';

  var HOUR = 3600000;
  /** A night's pull takes about six hours; a publication older than this means last night brought nothing. */
  var STALE_MS = 26 * HOUR;
  /** The kernel's closed cause codes, in a job seeker's words. Anything else names no cause. */
  var CAUSE = {
    page_reader_deadline: 'one employer page ran over its time',
    no_readable_sources: 'no employer job list could be read',
    ran_past_ceiling: 'the pull ran past its time limit',
    interrupted: 'the pull was stopped before it finished',
    engine_failed: 'the job reader stopped with an error',
  };

  function count(value) { return Number.isSafeInteger(value) && value > 0 ? value : 0; }
  function day(at) { return new Date(at).toLocaleDateString([], { month: 'short', day: 'numeric' }); }

  /**
   * @description The words for how often the pull failed.
   * @param {number} failed Failed runs since the last publication.
   * @param {boolean} whole Whether the count reaches back to that publication.
   * @returns {string} For example "failed 67 times".
   */
  function times(failed, whole) {
    if (failed === 1 && whole) return 'failed once';
    return 'failed ' + failed.toLocaleString() + (whole ? '' : ' or more') + ' times';
  }

  /**
   * @description What a Career administrator or anyone else should know beside the line.
   * @param {number} nights Failed nights since the last publication.
   * @param {boolean} admin Whether the reader is a Career administrator.
   * @returns {string} One sentence.
   */
  function detail(nights, admin) {
    if (admin && nights >= 2) {
      return nights + ' nights in a row brought no new jobs. As a Career administrator, open the Jobs screen and look at "Career jobs corpus ingest".';
    }
    return 'Career tries again by itself. Your saved jobs and applications are not affected.';
  }

  /**
   * @description The one line Home and Job market show when no new jobs came in, or null when the pull is fine.
   * @param {object|null} observed GET /run/refresh on the native kernel.
   * @param {number} now Milliseconds.
   * @returns {{text:string, detail:string, alert:boolean, failed:number, nights:number}|null} The line.
   */
  function line(observed, now) {
    var o = observed || {};
    if (o.observationAvailable !== true || o.source !== 'native-scheduler') return null;
    var f = o.failures && typeof o.failures === 'object' ? o.failures : null;
    var failed = count(f && f.sincePublication), nights = count(f && f.nights);
    var published = Date.parse((o.lastPublication && o.lastPublication.publishedAt) || o.lastPublishedAt);
    var known = Number.isFinite(published);
    if (known && now - published <= STALE_MS) return null;
    if (!failed && o.status !== 'failed') return null;
    var whole = !f || f.complete !== false;
    var text = (known ? 'No new jobs since ' + day(published) : 'No new jobs yet')
      + (failed ? ': the nightly pull ' + times(failed, whole) : ': the nightly pull has not finished since then')
      + (f && CAUSE[f.lastCause] ? '; last cause: ' + CAUSE[f.lastCause] : '') + '.';
    if (o.running === true) text += ' A pull is running now.';
    var admin = o.careerAdministrator === true;
    return { text: text, detail: detail(nights, admin), alert: admin && nights >= 2, failed: failed, nights: nights };
  }

  var exported = { line: line, CAUSE: CAUSE, STALE_MS: STALE_MS };
  if (root) root.CareerPullHealth = exported;
  if (typeof module !== 'undefined' && module.exports) module.exports = exported;
})(typeof window !== 'undefined' ? window : null);
