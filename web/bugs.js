// Seeded defects for bug-finding exercises. All are off unless the page URL has ?bugs=<id>[,<id>...].
// Each id is checked where the defect lives; the flag is read per call, so it needs no setup in Node.
//
// Answer key (what each flag does, and the ticket criterion it breaks):
//   bug1  a switch press on a luminaire/group/all button never turns it off again   (AC 3, 5)
//   bug2  successive holds always dim in the same direction                          (AC 4)
//   bug3  a 5 s Xpress hold leaves the last luminaire on                             (AC 7)
//   bug4  the "all luminaires" button skips RGB luminaires                           (AC 5)
//   bug5  an out-of-range switch still works                                         (AC 10)
//   bug6  adapter: an out-of-range luminaire is still shown as lit                   (AC 9)   [adapter URL]
//   bug7  adapter: tunable white colour temperature is ignored                       (AC 11)  [adapter URL]
//   bug8  adapter: updates arrive about 3 s late                                     (AC 12)  [adapter URL]
// bug1-bug5 live in the engine, so put the flag on the main app URL; bug6-bug8 on the adapter URL.
export function bug(id) {
  if (typeof location === 'undefined') return false;
  return (new URLSearchParams(location.search).get('bugs') || '').split(',').includes(id);
}
