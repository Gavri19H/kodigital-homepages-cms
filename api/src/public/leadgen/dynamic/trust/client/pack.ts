const sheetId = "lg-dyn-trust-style";
if (!document.getElementById(sheetId)) {
  const sheet = document.createElement("style");
  sheet.setAttribute("id", sheetId);
  sheet.textContent = '.lg-logo-strip[data-lg-trust-logo-colour="greyed_out"] .lg-logo-strip-img{filter:grayscale(1)}';
  document.head.appendChild(sheet);
}
