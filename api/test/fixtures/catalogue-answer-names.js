// T452.4-22. Only the answer-name controls, in catalogue source format.
for (const [id, tab, value] of [
  ["part-choice", "Action", "main_goal"],
  ["part-picture-answers", "Action", "age_group"],
  ["part-multi-select", "Action", "goals"],
  ["part-yes-no", "Action", "has_smartwatch"],
  ["part-dropdown", "Action", "state"],
  ["part-number", "Action", "weight_kg"],
  ["part-slider", "Action", "funding_amount"],
  ["part-date", "Action", "event_date"],
  ["part-email", "Action", "email"],
  ["part-phone", "Action", "phone"],
  ["part-name", "Action", "first_name / last_name"],
  ["part-address", "Action", "property_address"],
  ["part-zip", "Action", "zip"],
  ["part-free-text", "Action", "password"],
  ["part-amount", "Action", "annual_revenue"],
  ["part-car", "Action", "car_make"],
  ["part-tick-box", "Action", "terms_ok"],
  ["part-question-group", "Action", "(each question has its own)"],
  ["part-popup", "Content", "hard_to_stick"],
]) {
  CAT.add({ id, tabs: { [tab]: [{ t: "text", label: "Save the answer as", value }] } });
}
