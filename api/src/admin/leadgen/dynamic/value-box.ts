export const VALUE_BOX_GRID = `      var box = document.createElement('label');
      box.style.cssText = 'display:grid;grid-template-columns:minmax(0,1fr);min-width:0;width:100%';
      field.parentNode.insertBefore(box, field);
      box.appendChild(field);
      field.style.gridArea = '1 / 1';
      field.style.minWidth = '0';
      cover.style.cssText = 'grid-area:1 / 1;pointer-events:none;box-sizing:border-box;min-width:0;height:auto;white-space:pre-wrap;overflow-wrap:anywhere';
      cover.l1Box = box;`;
