// Embeds a server-side function's source into a served admin script.
//
// Wrangler bundles the Worker with esbuild keep-names on (dev and deploy), so any named inner function or
// class in the embedded source comes out of fn.toString() with a `__name(inner, "inner")` call in it. The
// browser has no __name, so the embedded code would throw `ReferenceError: __name is not defined` the first
// time it runs. Every embedding goes through here: the source is wrapped with a local identity __name, so
// those calls are harmless wherever the script runs. Vitest does not add __name, which is why only the
// bundled Worker showed the failure.
export const NAME_GUARD = 'var __name=typeof __name==="function"?__name:function(f){return f};';

export function embedFn(fn: (...args: any[]) => unknown): string {
  return `(function(){${NAME_GUARD}return (${fn.toString()});})()`;
}
