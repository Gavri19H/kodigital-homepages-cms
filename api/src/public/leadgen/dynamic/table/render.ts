import { escapeHtml } from "../../../../editor/sanitize";
import { ownColourHex, type FunnelColour } from "../../designs/colour";
import type { TableProps } from "./model";

function role(name: FunnelColour): string {
  return ownColourHex(name) ?? `var(--lg-dyn-role-${name},var(--lg-role-${name}))`;
}

// The sheet travels with the Table so its full layout also works without the pack.
const styles = `<style>
[data-lg-dyn="Table"]{min-width:0;max-width:100%}
.lg-dyn-table{box-sizing:border-box;width:100%;max-width:100%;table-layout:fixed;border-collapse:separate;border-spacing:0;font:inherit;text-align:left;color:${role("text_primary")}}
.lg-dyn-table th,.lg-dyn-table td{box-sizing:border-box;padding:var(--lg-space-sm) min(var(--lg-space-sm),3%);text-align:inherit;white-space:pre-wrap;overflow-wrap:anywhere}
.lg-dyn-table thead{font-size:.875em;color:${role("text_muted")}}
.lg-dyn-table th{font-weight:inherit}
.lg-dyn-table--card{background:${role("card_background")};border:1px solid ${role("border")};border-radius:var(--lg-radius-md)}
.lg-dyn-table--lines tr>*{border-bottom:1px solid ${role("border")}}
.lg-dyn-table--card thead+tbody tr:first-child>*,.lg-dyn-table--card tbody tr+tr>*{border-top:1px solid ${role("border")}}
.lg-dyn-table--striped tbody tr:nth-child(even){background:${role("surface_wash")}}
.lg-dyn-table--small{font-size:.875em}
.lg-dyn-table--centre{text-align:center}
.lg-dyn-table--last-bold tr>:last-child{font-weight:700;color:var(--lg-dyn-table-last-colour,inherit)}
</style>`;

export function renderTable(props: TableProps): string {
  if (!props.columns || !props.rows) return "";
  const classes = ["lg-dyn-table", `lg-dyn-table--${props.look ?? "card"}`];
  if (props.text_size === "small") classes.push("lg-dyn-table--small");
  if (props.alignment === "centre") classes.push("lg-dyn-table--centre");
  if (props.last_column) classes.push("lg-dyn-table--last-bold");
  const colour = props.last_column && props.last_column !== "bold"
    ? ` style="--lg-dyn-table-last-colour:${role(props.last_column)}"` : "";
  const head = props.heading_row
    ? `<thead><tr>${props.columns.map(text => `<th scope="col">${escapeHtml(text)}</th>`).join("")}</tr></thead>` : "";
  const body = props.rows.map(row => {
    const cells = row.map((cell, index) => index === 0
      ? `<th scope="row">${escapeHtml(cell.text)}</th>`
      : `<td>${escapeHtml(cell.text)}</td>`);
    return `<tr>${cells.join("")}</tr>`;
  }).join("");
  return `${styles}<table class="${classes.join(" ")}"${colour}>${head}<tbody>${body}</tbody></table>`;
}
