import type { Ed } from "./dyn-t308-page";

// The phone moves these same actions inside a disclosure.
export async function historyButton(p: Ed, action: "undo" | "redo") {
  const selector = `[data-studio-topbar] [data-studio-act="${action}"]`;
  const button = p.locator(selector).filter({ visible: true });
  if (!(await button.count())) {
    await p.locator(`[data-studio-topbar] details:has([data-studio-act="${action}"]) > summary`).filter({ visible: true }).click();
  }
  if (!(await button.isEnabled())) throw Error(action + " disabled");
  await button.click();
}

// Short role lists can be rendered as buttons. Inspect and use only the visible face.
export const rolePicker = String.raw`const roles=()=>{
  const root=document.querySelector(".studio-cell-inspector");
  const visible=e=>e.checkVisibility({checkVisibilityCSS:true,checkOpacity:true})&&e.getBoundingClientRect().width>1&&e.getBoundingClientRect().height>1;
  const select=[...root.querySelectorAll("select[data-here-role]")].find(visible);
  if(select)return [...select.options].filter(o=>!o.disabled&&!o.hidden).map(o=>({
    name:o.label.trim(), selected:o.selected, choose(){
      if(select.disabled)throw Error("Different here disabled");
      select.value=o.value;select.dispatchEvent(new Event("change",{bubbles:true}));
    }
  }));
  return [...root.querySelectorAll("[data-here-role]+[data-choice-bar] button")].filter(visible).map(b=>({
    name:b.innerText.trim(), selected:b.getAttribute("aria-pressed")==="true", choose(){
      if(b.disabled)throw Error("Different here disabled");
      b.click();
    }
  }));
};`;
export async function roleNames(p: Pick<Ed,"evaluate">) {
  return await p.evaluate(`(()=>{${rolePicker}return roles().map(x=>x.name)})()`) as string[];
}
export async function chooseRole(p: Pick<Ed,"evaluate">, name: string) {
  await p.evaluate(`(()=>{${rolePicker}const match=roles().filter(x=>x.name===${JSON.stringify(name)});
    if(match.length!==1)throw Error("missing or ambiguous role "+${JSON.stringify(name)});
    if(!match[0].selected)match[0].choose()})()`);
}
