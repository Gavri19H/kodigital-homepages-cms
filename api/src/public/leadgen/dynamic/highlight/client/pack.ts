import { highlightCss } from "./css";

const sheetId = "lg-dyn-highlight-looks";
if (!document.getElementById(sheetId)) {
  const sheet = document.createElement("style");
  sheet.setAttribute("id", sheetId);
  sheet.textContent = highlightCss();
  document.head.appendChild(sheet);
}
