// Each collection starts from the saved record. Keep the last complete edit on
// this view only. A reset is a choice too, even when its value is undefined.
export const rememberChoiceScript = `
  function rememberChoice(view, choice) {
    view.pending = !choice;
    if (choice) view.completeChoice = choice;
    return !view.pending;
  }
`;
