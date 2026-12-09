import { describe, expect, it } from "vitest";
import { miniDocument, type MiniParentNode } from "./helpers/mini-dom";

describe("MiniNode.replaceChild", () => {
  it("moves the replacement into the old child's position and returns the detached child", () => {
    const doc = miniDocument("<main>before<input>after</main><aside><select></select></aside>");
    const parent = doc.querySelector("main") as MiniParentNode;
    const source = doc.querySelector("aside")!;
    const oldChild = parent.querySelector("input")!;
    const replacement = source.querySelector("select")!;

    expect(parent.replaceChild(replacement, oldChild)).toBe(oldChild);
    expect(oldChild.parentNode).toBeNull();
    expect(replacement.parentNode).toBe(parent);
    expect(source.firstChild).toBeNull();
    expect(parent.innerHTML).toBe("before<select></select>after");
  });

  it("preserves order when moving an earlier sibling or replacing a child with itself", () => {
    const parent = miniDocument("<p><b>move</b>between<i>old</i>after</p>").querySelector("p") as MiniParentNode;
    const replacement = parent.firstChild!;
    const oldChild = parent.querySelector("i")!;

    expect(parent.replaceChild(replacement, oldChild)).toBe(oldChild);
    expect(parent.replaceChild(replacement, replacement)).toBe(replacement);
    expect(parent.innerHTML).toBe("between<b>move</b>after");
    expect(replacement.parentNode).toBe(parent);
  });

  it("inserts a document fragment's children in order and empties the fragment", () => {
    const doc = miniDocument("<p>[<i></i>]</p>");
    const parent = doc.querySelector("p") as MiniParentNode;
    const oldChild = parent.querySelector("i")!;
    const fragment = doc.createDocumentFragment();
    const text = fragment.appendChild(doc.createTextNode("one"));
    const bold = fragment.appendChild(doc.createElement("b"));

    expect(parent.replaceChild(fragment, oldChild)).toBe(oldChild);
    expect(parent.innerHTML).toBe("[one<b></b>]");
    expect(text.parentNode).toBe(parent);
    expect(bold.parentNode).toBe(parent);
    expect(fragment.firstChild).toBeNull();
    expect(parent.replaceChild(fragment, bold)).toBe(bold);
    expect(parent.innerHTML).toBe("[one]");
  });

  it("rejects a missing child or a cycle before moving either node", () => {
    const doc = miniDocument("<main><p><i></i></p></main>");
    const ancestor = doc.querySelector("main")!;
    const parent = doc.querySelector("p") as MiniParentNode;
    const child = doc.querySelector("i")!;

    expect(() => parent.replaceChild(child, ancestor)).toThrowError(expect.objectContaining({ name: "NotFoundError" }));
    expect(() => parent.replaceChild(ancestor, child)).toThrowError(expect.objectContaining({ name: "HierarchyRequestError" }));
    expect(child.parentNode).toBe(parent);
    expect(parent.parentNode).toBe(ancestor);
    expect(ancestor.parentNode).toBe(doc.root);
  });
});

describe("mini-dom attribute selectors", () => {
  it("matches the full inspector label in a compound selector and a descendant chain", () => {
    const doc = miniDocument(`
      <button data-insp-option="Top of the screen"></button>
      <section data-group="Short messages">
        <button class="option" data-insp-option="Top"></button>
        <button class="option" id="top" data-insp-option="Top of the screen"><span></span></button>
      </section>`);
    const top = doc.getElementById("top")!;
    const choice = 'button.option[data-insp-option="Top of the screen"]';

    expect(doc.querySelector("[data-group='Short messages'] " + choice)).toBe(top);
    expect(top.firstChild!.closest(choice)).toBe(top);
    expect(doc.querySelector('[data-insp-option="Top  of the screen"]')).toBeNull();
  });

  it("distinguishes a comma inside a quoted label from a selector list separator", () => {
    const doc = miniDocument(`
      <button id="other"></button>
      <button id="exact" data-insp-option="Top, left"></button>
      <button id="near" data-insp-option="Top"></button>`);

    const matches = doc.querySelectorAll("button[data-insp-option='Top, left'], #other");
    expect(matches.map(node => node.id)).toEqual(["other", "exact"]);
  });
});
