/* Learns, on this phone only, which exercises helped this person at this time of day and
 * after this kind of check-in. Reads what is already stored; stores nothing.
 *
 * It can only move an exercise up or down a list the caller has already made safe.
 * It never adds one, and its pull is capped below a need the person has just told us.
 */
(function () {
  'use strict';
  var HOUR = 3600000, CAP = 3, ENOUGH = 2;
  var PARTS = [
    { from: 5, to: 12, many: 'mornings' }, { from: 12, to: 17, many: 'afternoons' },
    { from: 17, to: 22, many: 'evenings' }, { from: 22, to: 29, many: 'nights' }
  ];
  function part(hour) {
    var h = hour < 5 ? hour + 24 : hour;
    return PARTS.filter(function (p) { return h >= p.from && h < p.to; })[0];
  }
  /* What the person said about a run: helped 1, did not help -1, no answer 0. */
  function verdict(run) { return run.helpful === true ? 1 : run.helpful === false ? -1 : 0; }
  function tally(runs) {
    var t = { yes: 0, no: 0 };
    runs.forEach(function (r) { var v = verdict(r); if (v > 0) t.yes++; if (v < 0) t.no++; });
    t.said = t.yes + t.no;
    /* One good night is not a pattern: lean towards "unsure" until there is more. */
    t.lean = (t.yes - t.no) / (t.said + 2);
    return t;
  }
  function checkinBefore(checkins, t) {
    var best = null;
    checkins.forEach(function (c) { if (c.t <= t && t - c.t <= 6 * HOUR && (!best || c.t > best.t)) best = c; });
    return best;
  }

  /* given: { id, runs, checkins, now: Date, feeling: 'Wired' | null } */
  function weigh(given) {
    var now = given.now || new Date(), here = part(now.getHours()), at = now.getTime();
    var mine = (given.runs || []).filter(function (r) { return r.id === given.id && r.t <= at; });
    var why = [], score = 0;

    var sameTime = tally(mine.filter(function (r) { return part(new Date(r.t).getHours()) === here; }));
    if (sameTime.said >= ENOUGH) {
      score += sameTime.lean * 2.4;
      if (sameTime.yes > sameTime.no) why.push('it helped on ' + sameTime.yes + ' of ' + sameTime.said + ' ' + here.many);
    }
    if (given.feeling) {
      var sameFeeling = tally(mine.filter(function (r) {
        var c = checkinBefore(given.checkins || [], r.t);
        return c && c.state === given.feeling;
      }));
      if (sameFeeling.said >= ENOUGH) {
        score += sameFeeling.lean * 2.4;
        if (sameFeeling.yes > sameFeeling.no && given.feeling !== 'Not sure') {
          why.push('it helped before when you felt ' + given.feeling.toLowerCase());
        }
      }
    }
    var all = tally(mine);
    if (all.said >= ENOUGH && all.no > all.yes) score -= 1.5;
    return { score: Math.max(-CAP, Math.min(CAP, score)), why: why, unhelpful: all.said >= ENOUGH && all.no > all.yes };
  }

  window.SoulSuggest = { weigh: weigh };
})();
