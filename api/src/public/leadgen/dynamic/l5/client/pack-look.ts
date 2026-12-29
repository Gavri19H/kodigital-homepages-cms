// The look sheet writes a stored movement as --lg-look-play-<phase>-<value> (RQ-P04-31). The three players in live packs
// (l5 motion.ts, l7 popup.ts, l3 stick.ts) keep their bytes, so this pack gives them the values under the name they
// read. It loads only with a stored movement (registry.ts LOOK_PACKS).
// ponytail: ends when the look player of PLAN-P04 W29 reads the new names itself.
const entry = ["type", "distance", "duration_ms", "delay_ms", "curve", "direction", "stagger_ms"];
const read = { in: [...entry, "start"], out: entry, loop: ["effect", "duration_ms", "repeat"] };
const names = Object.entries(read).flatMap(([phase, values]) => values.map(value => `${phase}-${value}`));

const style = document.createElement("style");
// Registered like the sheet's own names: a part's movement never reaches the parts inside it.
style.textContent = names.map(name => `@property --lg-look-motion-${name}{syntax:"*";inherits:false}`).join("") +
  `:where(*){${names.map(name => `--lg-look-motion-${name}:var(--lg-look-play-${name})`).join(";")}}`;
document.head.appendChild(style);

export {};
