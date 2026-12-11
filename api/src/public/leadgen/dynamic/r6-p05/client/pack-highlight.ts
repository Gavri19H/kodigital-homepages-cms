import { highlightAppearanceCss } from "../highlight-look";

const id = "lg-r6-highlight";
if (!document.getElementById(id)) {
  const sheet = document.createElement("style");
  sheet.id = id;
  sheet.textContent = highlightAppearanceCss;
  document.head.appendChild(sheet);
}
