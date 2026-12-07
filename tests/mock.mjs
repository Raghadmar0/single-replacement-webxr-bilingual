// A do-anything object: constructible, callable, every property is another mock.
// Lets modules that import three.js load in Node for testing (no rendering).
function makeMock() {
  const bag = Object.create(null);
  const handler = {
    get(target, prop) {
      if (prop === 'then') return undefined;
      if (prop === Symbol.toPrimitive) return () => 0;
      if (prop === Symbol.iterator) return function* () {};
      if (prop in bag) return bag[prop];
      return makeMockCached(bag, prop);
    },
    set(target, prop, value) {
      bag[prop] = value;
      return true;
    },
    has: (t, p) => p in bag,
    apply: () => makeMock(),
    construct: () => makeMock(),
  };
  return new Proxy(function () {}, handler);
}
function makeMockCached(bag, prop) {
  const m = makeMock();
  bag[prop] = m; // stable identity per property (obj.a === obj.a)
  return m;
}
export const mock = makeMock();
