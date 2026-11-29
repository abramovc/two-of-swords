// Fixture clock: keeps relative dates and default date filters reproducible.
// Imported only by the standalone presentation bundle, never by the application.
const NativeDate = Date;
const instant = NativeDate.parse("2026-11-18T17:30:00Z");
// Preserve every Date constructor overload used by application presentation code.
globalThis.Date = new Proxy(NativeDate, {
  construct(target, args) {
    return Reflect.construct(target, args.length ? args : [instant]);
  },
  apply() {
    return new NativeDate(instant).toString();
  },
  get(target, key) {
    return key === "now" ? () => instant : Reflect.get(target, key);
  },
});
